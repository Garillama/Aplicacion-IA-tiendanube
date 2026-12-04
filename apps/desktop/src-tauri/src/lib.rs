use reqwest::Method;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{
    collections::HashMap,
    fs,
    io::{BufRead, BufReader, Read, Write},
    path::{Path, PathBuf},
    process::{Child, ChildStdin, Command, Stdio},
    sync::{
        atomic::{AtomicU64, Ordering},
        Arc, Mutex,
    },
    thread,
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
use tauri::{
    AppHandle, Manager, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent,
};

const MAX_REQUEST_BYTES: usize = 1_000_000;
const MAX_RESPONSE_BYTES: usize = 5_000_000;
const MAX_CLI_JSON_BYTES: usize = 2_000_000;
const PARTNER_PORTAL_URL: &str = "https://partners.tiendanube.com/";

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ApiRequest {
    method: String,
    path: String,
    body: Option<Value>,
}

#[derive(Debug, Serialize)]
struct ApiResponse {
    status: u16,
    body: Value,
}

#[derive(Debug)]
struct LocalConfig {
    port: u16,
    session_token: String,
    projects_host_root: PathBuf,
    tiendanube_cli_bin: PathBuf,
}

#[derive(Debug, Clone, Copy, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
enum TiendanubeCliAction {
    Login,
    Pull,
    Fork,
    Watch,
}

#[derive(Debug, Clone, Copy, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
enum LocalAgentKind {
    Codex,
    Claude,
    Antigravity,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct LocalAgentStatus {
    kind: LocalAgentKind,
    installed: bool,
    version: Option<String>,
    authenticated: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct LocalAgentSession {
    session_id: String,
    kind: LocalAgentKind,
    running: bool,
    exit_code: Option<i32>,
    lines: Vec<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct TiendanubeCliStartRequest {
    action: TiendanubeCliAction,
    workspace_path: String,
    theme_id: Option<String>,
    alias: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct TiendanubeCliStatus {
    installed: bool,
    version: Option<String>,
    multi_store: bool,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
struct TiendanubeStore {
    alias: String,
    store_id: Option<String>,
    store_url: Option<String>,
    host: Option<String>,
    has_api: bool,
    has_ftp: bool,
    is_default: bool,
    current_folder: bool,
    last_used_at: Option<String>,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
struct TiendanubeTheme {
    id: String,
    title: String,
    base_theme: Option<String>,
    variant: Option<String>,
    version: Option<String>,
    theme_type: Option<String>,
    productive: bool,
    forked: bool,
    archived: bool,
    sectionable: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PrepareThemeWorkspaceRequest {
    base_path: String,
    alias: String,
    theme_id: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct PreparedThemeWorkspace {
    path: String,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
struct WorkspaceFileEntry {
    path: String,
    is_directory: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct TiendanubeCliSession {
    session_id: String,
    action: TiendanubeCliAction,
    running: bool,
    exit_code: Option<i32>,
    lines: Vec<String>,
}

struct CliSessionEntry {
    action: TiendanubeCliAction,
    child: Child,
    stdin: Option<ChildStdin>,
    lines: Arc<Mutex<Vec<String>>>,
}

struct LocalAgentSessionEntry {
    kind: LocalAgentKind,
    child: Child,
    stdin: Option<ChildStdin>,
    lines: Arc<Mutex<Vec<String>>>,
}

#[derive(Default)]
struct TiendanubeCliState {
    sessions: Mutex<HashMap<String, CliSessionEntry>>,
}

#[derive(Default)]
struct LocalAgentState {
    sessions: Mutex<HashMap<String, LocalAgentSessionEntry>>,
}

impl Drop for TiendanubeCliState {
    fn drop(&mut self) {
        if let Ok(mut sessions) = self.sessions.lock() {
            for entry in sessions.values_mut() {
                if entry.child.try_wait().ok().flatten().is_none() {
                    let _ = entry.child.kill();
                    let _ = entry.child.wait();
                }
            }
        }
    }
}

impl Drop for LocalAgentState {
    fn drop(&mut self) {
        if let Ok(mut sessions) = self.sessions.lock() {
            for entry in sessions.values_mut() {
                if entry.child.try_wait().ok().flatten().is_none() {
                    let _ = entry.child.kill();
                    let _ = entry.child.wait();
                }
            }
        }
    }
}

static CLI_SESSION_COUNTER: AtomicU64 = AtomicU64::new(1);

fn validate_path(path: &str) -> Result<(), String> {
    if path.len() > 2_048
        || !path.starts_with("/v1/")
        || path.contains("://")
        || path.contains('\0')
        || path.contains('\r')
        || path.contains('\n')
        || path.contains('\\')
        || path.contains('#')
        || path.split(['/', '?', '&']).any(|part| part == "..")
    {
        return Err("invalid_api_path".into());
    }
    Ok(())
}

fn parse_method(method: &str) -> Result<Method, String> {
    match method {
        "GET" => Ok(Method::GET),
        "POST" => Ok(Method::POST),
        "PATCH" => Ok(Method::PATCH),
        "DELETE" => Ok(Method::DELETE),
        _ => Err("invalid_api_method".into()),
    }
}

fn env_candidates() -> Vec<PathBuf> {
    let mut candidates = Vec::new();
    if let Ok(explicit) = std::env::var("IA_TIENDANUBE_ENV_FILE") {
        candidates.push(PathBuf::from(explicit));
    }
    if let Ok(current) = std::env::current_dir() {
        candidates.push(current.join(".env.local"));
    }
    candidates.push(PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../../.env.local"));
    if let Ok(executable) = std::env::current_exe() {
        for parent in executable.ancestors().take(5) {
            candidates.push(parent.join(".env.local"));
        }
    }
    candidates
}

#[cfg(unix)]
fn validate_permissions(path: &std::path::Path) -> Result<(), String> {
    use std::os::unix::fs::PermissionsExt;
    let mode = fs::metadata(path)
        .map_err(|_| "local_config_unreadable")?
        .permissions()
        .mode();
    if mode & 0o077 != 0 {
        return Err("local_config_permissions_too_open".into());
    }
    Ok(())
}

#[cfg(not(unix))]
fn validate_permissions(_path: &std::path::Path) -> Result<(), String> {
    Ok(())
}

fn parse_env(contents: &str) -> HashMap<String, String> {
    contents
        .lines()
        .filter_map(|line| {
            let line = line.trim();
            if line.is_empty() || line.starts_with('#') {
                return None;
            }
            let (key, value) = line.split_once('=')?;
            let value = value.trim();
            let unquoted = if value.len() >= 2
                && ((value.starts_with('"') && value.ends_with('"'))
                    || (value.starts_with('\'') && value.ends_with('\'')))
            {
                &value[1..value.len() - 1]
            } else {
                value
            };
            Some((key.trim().to_owned(), unquoted.to_owned()))
        })
        .collect()
}

fn load_local_config() -> Result<LocalConfig, String> {
    let path = env_candidates()
        .into_iter()
        .find(|candidate| candidate.is_file())
        .ok_or("local_config_not_found")?;
    validate_permissions(&path)?;
    let contents = fs::read_to_string(path).map_err(|_| "local_config_unreadable")?;
    let values = parse_env(&contents);
    let port = values
        .get("API_PORT")
        .map(String::as_str)
        .unwrap_or("4310")
        .parse::<u16>()
        .map_err(|_| "local_api_port_invalid")?;
    let session_token = values
        .get("LOCAL_SESSION_TOKEN")
        .filter(|token| token.len() >= 32)
        .cloned()
        .ok_or("local_session_missing")?;
    let projects_host_root = values
        .get("PROJECTS_ROOT_HOST")
        .map(PathBuf::from)
        .ok_or("projects_root_missing")?;
    let tiendanube_cli_bin = values
        .get("TIENDANUBE_CLI_BIN")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("tiendanube"));
    Ok(LocalConfig {
        port,
        session_token,
        projects_host_root,
        tiendanube_cli_bin,
    })
}

fn validate_workspace(root: &Path, workspace: &str) -> Result<PathBuf, String> {
    if workspace.is_empty()
        || workspace
            .chars()
            .any(|character| matches!(character, '\0' | '\r' | '\n'))
    {
        return Err("invalid_workspace_path".into());
    }
    let canonical_root = fs::canonicalize(root).map_err(|_| "projects_root_unavailable")?;
    let canonical_workspace = fs::canonicalize(workspace).map_err(|_| "workspace_unavailable")?;
    if !canonical_workspace.is_dir() || !canonical_workspace.starts_with(&canonical_root) {
        return Err("workspace_outside_projects_root".into());
    }
    Ok(canonical_workspace)
}

fn validate_theme_id(theme_id: Option<&str>) -> Result<&str, String> {
    let value = theme_id.ok_or("theme_id_required")?;
    if value.is_empty() || value.len() > 32 || !value.bytes().all(|byte| byte.is_ascii_digit()) {
        return Err("invalid_theme_id".into());
    }
    Ok(value)
}

fn validate_alias(alias: Option<&str>) -> Result<Option<&str>, String> {
    let Some(value) = alias else {
        return Ok(None);
    };
    if value.is_empty()
        || value.len() > 64
        || !value
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_'))
    {
        return Err("invalid_store_alias".into());
    }
    Ok(Some(value))
}

fn cli_major_version(version: &str) -> Option<u32> {
    version
        .trim()
        .trim_start_matches('v')
        .split('.')
        .next()?
        .parse()
        .ok()
}

fn value_as_string(value: Option<&Value>) -> Option<String> {
    match value {
        Some(Value::String(value)) if !value.is_empty() => Some(value.clone()),
        Some(Value::Number(value)) => Some(value.to_string()),
        _ => None,
    }
}

fn parse_stores(value: &Value) -> Result<Vec<TiendanubeStore>, String> {
    let identities = value
        .get("identities")
        .and_then(Value::as_array)
        .ok_or("cli_stores_invalid_json")?;
    identities
        .iter()
        .map(|identity| {
            let alias = value_as_string(identity.get("alias")).ok_or("cli_store_missing_alias")?;
            let tokens = identity
                .get("tokens")
                .and_then(Value::as_array)
                .map(|items| items.iter().filter_map(Value::as_str).collect::<Vec<_>>())
                .unwrap_or_default();
            Ok(TiendanubeStore {
                alias,
                store_id: value_as_string(identity.get("storeId")),
                store_url: value_as_string(identity.get("storeUrl")),
                host: value_as_string(identity.get("host")),
                has_api: tokens.contains(&"api"),
                has_ftp: tokens.contains(&"ftp"),
                is_default: identity
                    .get("default")
                    .and_then(Value::as_bool)
                    .unwrap_or(false),
                current_folder: identity
                    .get("currentFolder")
                    .and_then(Value::as_bool)
                    .unwrap_or(false),
                last_used_at: value_as_string(identity.get("lastUsedAt")),
            })
        })
        .collect()
}

fn parse_themes(value: &Value) -> Result<Vec<TiendanubeTheme>, String> {
    let themes = value
        .get("themes")
        .and_then(Value::as_array)
        .ok_or("cli_themes_invalid_json")?;
    themes
        .iter()
        .map(|theme| {
            let id = value_as_string(theme.get("theme_id")).ok_or("cli_theme_missing_id")?;
            let theme_type = value_as_string(theme.get("base_theme_type"));
            let sectionable = theme
                .get("is_sectionable")
                .and_then(Value::as_bool)
                .unwrap_or_else(|| {
                    theme_type.as_deref().is_some_and(|kind| {
                        let kind = kind.to_ascii_lowercase();
                        kind.contains("section") || kind.contains("ipanema")
                    })
                });
            Ok(TiendanubeTheme {
                id,
                title: value_as_string(theme.get("title"))
                    .unwrap_or_else(|| "Tema sin titulo".into()),
                base_theme: value_as_string(theme.get("base_theme")),
                variant: value_as_string(theme.get("base_theme_variant")),
                version: value_as_string(theme.get("version"))
                    .or_else(|| value_as_string(theme.get("theme_version"))),
                theme_type,
                productive: theme
                    .get("is_productive")
                    .and_then(Value::as_bool)
                    .unwrap_or(false),
                forked: theme
                    .get("forked")
                    .and_then(Value::as_bool)
                    .unwrap_or(false),
                archived: theme
                    .get("archived")
                    .and_then(Value::as_bool)
                    .unwrap_or(false),
                sectionable,
            })
        })
        .collect()
}

fn cli_command(binary: &Path) -> Command {
    let mut command = Command::new(binary);
    if let Some(parent) = binary
        .parent()
        .filter(|parent| parent.join("node").is_file())
    {
        let current = std::env::var_os("PATH").unwrap_or_default();
        let mut paths = vec![parent.to_path_buf()];
        paths.extend(std::env::split_paths(&current));
        if let Ok(path) = std::env::join_paths(paths) {
            command.env("PATH", path);
        }
    }
    command
}

fn command_output_with_timeout(
    command: &mut Command,
    timeout: Duration,
) -> Result<(bool, Vec<u8>, Vec<u8>), String> {
    let mut child = command
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|_| "local_agent_command_unavailable")?;
    let mut stdout = child
        .stdout
        .take()
        .ok_or("local_agent_output_unavailable")?;
    let mut stderr = child
        .stderr
        .take()
        .ok_or("local_agent_output_unavailable")?;
    let stdout_reader = thread::spawn(move || {
        let mut bytes = Vec::new();
        let _ = stdout.read_to_end(&mut bytes);
        bytes
    });
    let stderr_reader = thread::spawn(move || {
        let mut bytes = Vec::new();
        let _ = stderr.read_to_end(&mut bytes);
        bytes
    });
    let started = Instant::now();
    let success = loop {
        if let Some(status) = child
            .try_wait()
            .map_err(|_| "local_agent_status_unavailable")?
        {
            break status.success();
        }
        if started.elapsed() >= timeout {
            let _ = child.kill();
            let _ = child.wait();
            break false;
        }
        thread::sleep(Duration::from_millis(25));
    };
    let stdout = stdout_reader.join().unwrap_or_default();
    let stderr = stderr_reader.join().unwrap_or_default();
    Ok((success, stdout, stderr))
}

fn local_agent_binary_name(kind: LocalAgentKind) -> &'static str {
    match kind {
        LocalAgentKind::Codex => "codex",
        LocalAgentKind::Claude => "claude",
        LocalAgentKind::Antigravity => "agy",
    }
}

fn resolve_local_agent_binary(kind: LocalAgentKind) -> Option<PathBuf> {
    let name = local_agent_binary_name(kind);
    let mut directories = std::env::var_os("PATH")
        .into_iter()
        .flat_map(|value| std::env::split_paths(&value).collect::<Vec<_>>())
        .collect::<Vec<_>>();
    if let Some(user_home) = std::env::var_os("HOME") {
        directories.push(PathBuf::from(user_home).join(".local/bin"));
    }
    directories
        .into_iter()
        .map(|directory| directory.join(name))
        .find(|candidate| candidate.is_file())
}

fn local_agent_auth_arguments(kind: LocalAgentKind) -> &'static [&'static str] {
    match kind {
        LocalAgentKind::Codex => &["login", "--device-auth"],
        LocalAgentKind::Claude => &["auth", "login"],
        LocalAgentKind::Antigravity => &["acp", "--login"],
    }
}

fn local_agent_status_arguments(kind: LocalAgentKind) -> &'static [&'static str] {
    match kind {
        LocalAgentKind::Codex => &["login", "status"],
        LocalAgentKind::Claude => &["auth", "status"],
        LocalAgentKind::Antigravity => &["models"],
    }
}

fn local_agent_status_blocking(kind: LocalAgentKind) -> LocalAgentStatus {
    let Some(binary) = resolve_local_agent_binary(kind) else {
        return LocalAgentStatus {
            kind,
            installed: false,
            version: None,
            authenticated: false,
        };
    };
    let version = command_output_with_timeout(
        Command::new(&binary).arg("--version").env("NO_COLOR", "1"),
        Duration::from_secs(3),
    )
    .ok()
    .filter(|output| output.0)
    .map(|output| {
        let text = if output.1.is_empty() {
            &output.2
        } else {
            &output.1
        };
        strip_ansi(&String::from_utf8_lossy(text)).trim().to_owned()
    })
    .filter(|value| !value.is_empty());
    let status = command_output_with_timeout(
        Command::new(&binary)
            .args(local_agent_status_arguments(kind))
            .env("NO_COLOR", "1"),
        Duration::from_secs(8),
    );
    let authenticated = match (kind, status) {
        (LocalAgentKind::Claude, Ok((true, stdout, _))) => serde_json::from_slice::<Value>(&stdout)
            .ok()
            .and_then(|value| value.get("loggedIn").and_then(Value::as_bool))
            .unwrap_or(false),
        (_, Ok((success, _, _))) => success,
        _ => false,
    };
    LocalAgentStatus {
        kind,
        installed: true,
        version,
        authenticated,
    }
}

#[tauri::command]
async fn local_agent_statuses() -> Vec<LocalAgentStatus> {
    tauri::async_runtime::spawn_blocking(|| {
        [
            LocalAgentKind::Codex,
            LocalAgentKind::Claude,
            LocalAgentKind::Antigravity,
        ]
        .into_iter()
        .map(local_agent_status_blocking)
        .collect()
    })
    .await
    .unwrap_or_default()
}

fn login_arguments(multi_store: bool) -> Vec<String> {
    if multi_store {
        vec!["auth".into(), "login".into(), "--no-link".into()]
    } else {
        vec!["theme".into(), "authorize".into()]
    }
}

fn theme_arguments(
    action: TiendanubeCliAction,
    theme_id: Option<&str>,
) -> Result<Vec<String>, String> {
    let command = match action {
        TiendanubeCliAction::Pull => "pull",
        TiendanubeCliAction::Fork => "fork",
        TiendanubeCliAction::Watch => "watch",
        TiendanubeCliAction::Login => return Err("theme_action_required".into()),
    };
    let mut arguments = Vec::new();
    arguments.push("--yes".into());
    arguments.extend([
        "theme".into(),
        command.into(),
        "--theme-id".into(),
        validate_theme_id(theme_id)?.into(),
    ]);
    Ok(arguments)
}

fn run_cli_json(binary: &Path, arguments: &[String], error_code: &str) -> Result<Value, String> {
    let output = cli_command(binary)
        .args(arguments)
        .env("NO_COLOR", "1")
        .output()
        .map_err(|_| "tiendanube_cli_unavailable")?;
    if !output.status.success() {
        return Err(error_code.into());
    }
    if output.stdout.len() > MAX_CLI_JSON_BYTES {
        return Err("cli_json_too_large".into());
    }
    serde_json::from_slice(&output.stdout).map_err(|_| error_code.into())
}

fn validate_cli_input(value: &str) -> Result<(), String> {
    if value.is_empty()
        || value.len() > 8_192
        || value
            .chars()
            .any(|character| matches!(character, '\0' | '\r' | '\n'))
    {
        return Err("invalid_cli_input".into());
    }
    Ok(())
}

fn cli_input_bytes(value: &str) -> Vec<u8> {
    format!("{value}\r").into_bytes()
}

fn strip_ansi(input: &str) -> String {
    let mut result = String::with_capacity(input.len());
    let mut chars = input.chars().peekable();
    while let Some(character) = chars.next() {
        if character == '\u{1b}' && chars.peek() == Some(&'[') {
            chars.next();
            for code in chars.by_ref() {
                if code.is_ascii_alphabetic() {
                    break;
                }
            }
        } else if !character.is_control() || character == '\t' {
            result.push(character);
        }
    }
    result
}

fn capture_stream<R: Read + Send + 'static>(stream: R, lines: Arc<Mutex<Vec<String>>>) {
    thread::spawn(move || {
        for line in BufReader::new(stream).lines().map_while(Result::ok) {
            if let Ok(mut current) = lines.lock() {
                current.push(strip_ansi(&line));
                if current.len() > 500 {
                    let excess = current.len() - 500;
                    current.drain(0..excess);
                }
            }
        }
    });
}

fn session_snapshot(
    session_id: &str,
    entry: &mut CliSessionEntry,
) -> Result<TiendanubeCliSession, String> {
    let status = entry
        .child
        .try_wait()
        .map_err(|_| "cli_status_unavailable")?;
    let lines = entry
        .lines
        .lock()
        .map_err(|_| "cli_output_unavailable")?
        .clone();
    Ok(TiendanubeCliSession {
        session_id: session_id.to_owned(),
        action: entry.action,
        running: status.is_none(),
        exit_code: status.and_then(|value| value.code()),
        lines,
    })
}

fn new_session_id() -> String {
    let millis = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis();
    let sequence = CLI_SESSION_COUNTER.fetch_add(1, Ordering::Relaxed);
    format!("tn-{millis}-{sequence}")
}

fn tiendanube_cli_status_blocking() -> TiendanubeCliStatus {
    let binary = load_local_config()
        .map(|config| config.tiendanube_cli_bin)
        .unwrap_or_else(|_| PathBuf::from("tiendanube"));
    match cli_command(&binary).arg("--version").output() {
        Ok(output) if output.status.success() => {
            let version = String::from_utf8_lossy(&output.stdout).trim().to_owned();
            TiendanubeCliStatus {
                installed: true,
                multi_store: cli_major_version(&version).is_some_and(|major| major >= 3),
                version: Some(version),
            }
        }
        _ => TiendanubeCliStatus {
            installed: false,
            version: None,
            multi_store: false,
        },
    }
}

#[tauri::command]
async fn tiendanube_cli_status() -> TiendanubeCliStatus {
    tauri::async_runtime::spawn_blocking(tiendanube_cli_status_blocking)
        .await
        .unwrap_or(TiendanubeCliStatus {
            installed: false,
            version: None,
            multi_store: false,
        })
}

fn tiendanube_cli_stores_blocking() -> Result<Vec<TiendanubeStore>, String> {
    let config = load_local_config()?;
    let value = run_cli_json(
        &config.tiendanube_cli_bin,
        &[
            "auth".into(),
            "list".into(),
            "--json".into(),
            "--no-verify".into(),
        ],
        "cli_stores_unavailable",
    )?;
    parse_stores(&value)
}

#[tauri::command]
async fn tiendanube_cli_stores() -> Result<Vec<TiendanubeStore>, String> {
    tauri::async_runtime::spawn_blocking(tiendanube_cli_stores_blocking)
        .await
        .map_err(|_| "cli_stores_unavailable".to_owned())?
}

fn tiendanube_cli_themes_blocking(alias: String) -> Result<Vec<TiendanubeTheme>, String> {
    validate_alias(Some(&alias))?;
    let config = load_local_config()?;
    let value = run_cli_json(
        &config.tiendanube_cli_bin,
        &[
            "theme".into(),
            "list".into(),
            "--json".into(),
            "--alias".into(),
            alias,
        ],
        "cli_themes_unavailable",
    )?;
    parse_themes(&value)
}

#[tauri::command]
async fn tiendanube_cli_themes(alias: String) -> Result<Vec<TiendanubeTheme>, String> {
    tauri::async_runtime::spawn_blocking(move || tiendanube_cli_themes_blocking(alias))
        .await
        .map_err(|_| "cli_themes_unavailable".to_owned())?
}

#[tauri::command]
fn tiendanube_open_partner_portal() -> Result<(), String> {
    #[cfg(target_os = "linux")]
    let mut command = Command::new("xdg-open");
    #[cfg(target_os = "macos")]
    let mut command = Command::new("open");
    #[cfg(target_os = "windows")]
    return Err("partner_portal_open_unsupported".into());

    #[cfg(not(target_os = "windows"))]
    command
        .arg(PARTNER_PORTAL_URL)
        .spawn()
        .map(|_| ())
        .map_err(|_| "partner_portal_open_failed".into())
}

#[tauri::command]
fn tiendanube_workspace_root() -> Result<String, String> {
    let config = load_local_config()?;
    if !config.projects_host_root.exists() {
        fs::create_dir_all(&config.projects_host_root)
            .map_err(|_| "projects_root_create_failed")?;
    }
    let root =
        fs::canonicalize(&config.projects_host_root).map_err(|_| "projects_root_unavailable")?;
    if !root.is_dir() {
        return Err("projects_root_unavailable".into());
    }
    Ok(root.to_string_lossy().into_owned())
}

#[tauri::command]
async fn tiendanube_open_workspace(app: AppHandle, current: WebviewWindow) -> Result<(), String> {
    if let Some(existing) = app.get_webview_window("tiendanube-cli") {
        existing.show().map_err(|_| "cli_window_show_failed")?;
        existing
            .set_focus()
            .map_err(|_| "cli_window_focus_failed")?;
        current.hide().map_err(|_| "main_window_hide_failed")?;
        return Ok(());
    }

    let terminal = WebviewWindowBuilder::new(
        &app,
        "tiendanube-cli",
        WebviewUrl::App("index.html?view=tiendanube".into()),
    )
    .title("TIENDANUBE CLI")
    .inner_size(1280.0, 820.0)
    .min_inner_size(760.0, 600.0)
    .center()
    .build()
    .map_err(|_| "cli_window_create_failed")?;

    let return_app = app.clone();
    terminal.on_window_event(move |event| {
        if matches!(event, WindowEvent::Destroyed) {
            if let Some(main) = return_app.get_webview_window("main") {
                let _ = main.show();
                let _ = main.set_focus();
            }
        }
    });
    current.hide().map_err(|_| "main_window_hide_failed")?;
    Ok(())
}

#[tauri::command]
fn tiendanube_close_workspace(app: AppHandle, current: WebviewWindow) -> Result<(), String> {
    if let Some(main) = app.get_webview_window("main") {
        main.show().map_err(|_| "main_window_show_failed")?;
        main.set_focus().map_err(|_| "main_window_focus_failed")?;
    }
    current
        .close()
        .map_err(|_| "cli_window_close_failed".to_owned())
}

#[tauri::command]
fn tiendanube_prepare_theme_workspace(
    request: PrepareThemeWorkspaceRequest,
) -> Result<PreparedThemeWorkspace, String> {
    let config = load_local_config()?;
    let base = validate_workspace(&config.projects_host_root, &request.base_path)?;
    let alias = validate_alias(Some(&request.alias))?.ok_or("invalid_store_alias")?;
    let theme_id = validate_theme_id(Some(&request.theme_id))?;
    let alias_path = base.join(alias);
    if !alias_path.exists() {
        fs::create_dir(&alias_path).map_err(|_| "workspace_create_failed")?;
    }
    let alias_path = fs::canonicalize(alias_path).map_err(|_| "workspace_create_failed")?;
    if !alias_path.starts_with(&base) || !alias_path.is_dir() {
        return Err("workspace_outside_projects_root".into());
    }
    let theme_path = alias_path.join(format!("theme-{theme_id}"));
    if !theme_path.exists() {
        fs::create_dir(&theme_path).map_err(|_| "workspace_create_failed")?;
    }
    let theme_path = fs::canonicalize(theme_path).map_err(|_| "workspace_create_failed")?;
    if !theme_path.starts_with(&alias_path) || !theme_path.is_dir() {
        return Err("workspace_outside_projects_root".into());
    }
    Ok(PreparedThemeWorkspace {
        path: theme_path.to_string_lossy().into_owned(),
    })
}

fn collect_workspace_files(
    root: &Path,
    directory: &Path,
    depth: usize,
    entries: &mut Vec<WorkspaceFileEntry>,
) -> Result<(), String> {
    if depth > 8 || entries.len() >= 600 {
        return Ok(());
    }
    let mut children = fs::read_dir(directory)
        .map_err(|_| "workspace_files_unavailable")?
        .filter_map(Result::ok)
        .collect::<Vec<_>>();
    children.sort_by_key(|entry| entry.file_name());
    for child in children {
        if entries.len() >= 600 {
            break;
        }
        let name = child.file_name();
        let name = name.to_string_lossy();
        if is_private_workspace_entry(&name) {
            continue;
        }
        let path = child.path();
        let metadata = fs::symlink_metadata(&path).map_err(|_| "workspace_files_unavailable")?;
        if metadata.file_type().is_symlink() {
            continue;
        }
        let relative = path
            .strip_prefix(root)
            .map_err(|_| "workspace_outside_projects_root")?
            .to_string_lossy()
            .replace('\\', "/");
        let is_directory = metadata.is_dir();
        entries.push(WorkspaceFileEntry {
            path: relative,
            is_directory,
        });
        if is_directory {
            collect_workspace_files(root, &path, depth + 1, entries)?;
        }
    }
    Ok(())
}

fn is_private_workspace_entry(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    name.starts_with('.')
        || lower == "node_modules"
        || lower.contains("credential")
        || lower.contains("secret")
        || lower.ends_with(".pem")
        || lower.ends_with(".key")
}

#[tauri::command]
fn tiendanube_workspace_files(workspace_path: String) -> Result<Vec<WorkspaceFileEntry>, String> {
    let config = load_local_config()?;
    let workspace = validate_workspace(&config.projects_host_root, &workspace_path)?;
    let mut entries = Vec::new();
    collect_workspace_files(&workspace, &workspace, 0, &mut entries)?;
    Ok(entries)
}

#[tauri::command]
fn tiendanube_cli_start(
    request: TiendanubeCliStartRequest,
    state: State<'_, TiendanubeCliState>,
) -> Result<TiendanubeCliSession, String> {
    let config = load_local_config()?;
    let workspace = validate_workspace(&config.projects_host_root, &request.workspace_path)?;
    let alias = validate_alias(request.alias.as_deref())?;
    let mut arguments = if request.action == TiendanubeCliAction::Login {
        login_arguments(tiendanube_cli_status_blocking().multi_store)
    } else {
        theme_arguments(request.action, request.theme_id.as_deref())?
    };
    if let Some(alias) = alias {
        if !tiendanube_cli_status_blocking().multi_store {
            return Err("cli_multi_store_upgrade_required".into());
        }
        arguments.extend(["--alias".into(), alias.into()]);
    }

    let mut sessions = state.sessions.lock().map_err(|_| "cli_state_unavailable")?;
    sessions.retain(|_, entry| entry.child.try_wait().ok().flatten().is_none());
    if sessions.len() >= 4 {
        return Err("cli_session_limit".into());
    }

    let mut child = cli_command(&config.tiendanube_cli_bin)
        .args(arguments)
        .current_dir(workspace)
        .env("NO_COLOR", "1")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|_| "tiendanube_cli_unavailable")?;
    let stdin = child.stdin.take();
    let lines = Arc::new(Mutex::new(Vec::new()));
    if let Some(stdout) = child.stdout.take() {
        capture_stream(stdout, Arc::clone(&lines));
    }
    if let Some(stderr) = child.stderr.take() {
        capture_stream(stderr, Arc::clone(&lines));
    }
    let session_id = new_session_id();
    sessions.insert(
        session_id.clone(),
        CliSessionEntry {
            action: request.action,
            child,
            stdin,
            lines,
        },
    );
    let entry = sessions.get_mut(&session_id).ok_or("cli_session_missing")?;
    session_snapshot(&session_id, entry)
}

#[tauri::command]
fn tiendanube_cli_poll(
    session_id: String,
    state: State<'_, TiendanubeCliState>,
) -> Result<TiendanubeCliSession, String> {
    let mut sessions = state.sessions.lock().map_err(|_| "cli_state_unavailable")?;
    let entry = sessions
        .get_mut(&session_id)
        .ok_or("cli_session_not_found")?;
    session_snapshot(&session_id, entry)
}

#[tauri::command]
fn tiendanube_cli_input(
    session_id: String,
    value: String,
    state: State<'_, TiendanubeCliState>,
) -> Result<(), String> {
    validate_cli_input(&value)?;
    let mut sessions = state.sessions.lock().map_err(|_| "cli_state_unavailable")?;
    let entry = sessions
        .get_mut(&session_id)
        .ok_or("cli_session_not_found")?;
    let stdin = entry.stdin.as_mut().ok_or("cli_input_unavailable")?;
    stdin
        .write_all(&cli_input_bytes(&value))
        .and_then(|_| stdin.flush())
        .map_err(|_| "cli_input_failed".into())
}

#[tauri::command]
fn tiendanube_cli_stop(
    session_id: String,
    state: State<'_, TiendanubeCliState>,
) -> Result<TiendanubeCliSession, String> {
    let mut sessions = state.sessions.lock().map_err(|_| "cli_state_unavailable")?;
    let entry = sessions
        .get_mut(&session_id)
        .ok_or("cli_session_not_found")?;
    if entry.action != TiendanubeCliAction::Watch {
        return Err("cli_stop_not_allowed".into());
    }
    if entry
        .child
        .try_wait()
        .map_err(|_| "cli_status_unavailable")?
        .is_none()
    {
        entry.child.kill().map_err(|_| "cli_stop_failed")?;
        entry.child.wait().map_err(|_| "cli_stop_failed")?;
    }
    session_snapshot(&session_id, entry)
}

fn local_agent_session_snapshot(
    session_id: &str,
    entry: &mut LocalAgentSessionEntry,
) -> Result<LocalAgentSession, String> {
    let status = entry
        .child
        .try_wait()
        .map_err(|_| "local_agent_status_unavailable")?;
    let lines = entry
        .lines
        .lock()
        .map_err(|_| "local_agent_output_unavailable")?
        .clone();
    Ok(LocalAgentSession {
        session_id: session_id.to_owned(),
        kind: entry.kind,
        running: status.is_none(),
        exit_code: status.and_then(|value| value.code()),
        lines,
    })
}

#[tauri::command]
fn local_agent_auth_start(
    kind: LocalAgentKind,
    state: State<'_, LocalAgentState>,
) -> Result<LocalAgentSession, String> {
    let binary = resolve_local_agent_binary(kind).ok_or("local_agent_not_installed")?;
    let config = load_local_config()?;
    if !config.projects_host_root.exists() {
        fs::create_dir_all(&config.projects_host_root)
            .map_err(|_| "projects_root_create_failed")?;
    }
    let mut sessions = state
        .sessions
        .lock()
        .map_err(|_| "local_agent_state_unavailable")?;
    sessions.retain(|_, entry| entry.child.try_wait().ok().flatten().is_none());
    if sessions.len() >= 3 {
        return Err("local_agent_session_limit".into());
    }
    let mut child = Command::new(binary)
        .args(local_agent_auth_arguments(kind))
        .current_dir(&config.projects_host_root)
        .env("NO_COLOR", "1")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|_| "local_agent_start_failed")?;
    let stdin = child.stdin.take();
    let lines = Arc::new(Mutex::new(Vec::new()));
    if let Some(stdout) = child.stdout.take() {
        capture_stream(stdout, Arc::clone(&lines));
    }
    if let Some(stderr) = child.stderr.take() {
        capture_stream(stderr, Arc::clone(&lines));
    }
    let session_id = format!("agent-{}", new_session_id());
    sessions.insert(
        session_id.clone(),
        LocalAgentSessionEntry {
            kind,
            child,
            stdin,
            lines,
        },
    );
    let entry = sessions
        .get_mut(&session_id)
        .ok_or("local_agent_session_missing")?;
    local_agent_session_snapshot(&session_id, entry)
}

#[tauri::command]
fn local_agent_auth_poll(
    session_id: String,
    state: State<'_, LocalAgentState>,
) -> Result<LocalAgentSession, String> {
    let mut sessions = state
        .sessions
        .lock()
        .map_err(|_| "local_agent_state_unavailable")?;
    let entry = sessions
        .get_mut(&session_id)
        .ok_or("local_agent_session_not_found")?;
    local_agent_session_snapshot(&session_id, entry)
}

#[tauri::command]
fn local_agent_auth_input(
    session_id: String,
    value: String,
    state: State<'_, LocalAgentState>,
) -> Result<(), String> {
    validate_cli_input(&value)?;
    let mut sessions = state
        .sessions
        .lock()
        .map_err(|_| "local_agent_state_unavailable")?;
    let entry = sessions
        .get_mut(&session_id)
        .ok_or("local_agent_session_not_found")?;
    let stdin = entry
        .stdin
        .as_mut()
        .ok_or("local_agent_input_unavailable")?;
    stdin
        .write_all(&cli_input_bytes(&value))
        .and_then(|_| stdin.flush())
        .map_err(|_| "local_agent_input_failed".into())
}

#[tauri::command]
fn local_agent_auth_stop(
    session_id: String,
    state: State<'_, LocalAgentState>,
) -> Result<LocalAgentSession, String> {
    let mut sessions = state
        .sessions
        .lock()
        .map_err(|_| "local_agent_state_unavailable")?;
    let entry = sessions
        .get_mut(&session_id)
        .ok_or("local_agent_session_not_found")?;
    if entry
        .child
        .try_wait()
        .map_err(|_| "local_agent_status_unavailable")?
        .is_none()
    {
        entry.child.kill().map_err(|_| "local_agent_stop_failed")?;
        entry.child.wait().map_err(|_| "local_agent_stop_failed")?;
    }
    local_agent_session_snapshot(&session_id, entry)
}

#[tauri::command]
async fn api_request(request: ApiRequest) -> Result<ApiResponse, String> {
    validate_path(&request.path)?;
    let method = parse_method(&request.method)?;
    let config = load_local_config()?;
    let body_size = request
        .body
        .as_ref()
        .map(serde_json::to_vec)
        .transpose()
        .map_err(|_| "invalid_json_body")?
        .map_or(0, |body| body.len());
    if body_size > MAX_REQUEST_BYTES {
        return Err("request_body_too_large".into());
    }

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(30))
        .build()
        .map_err(|_| "backend_client_unavailable")?;
    let url = format!("http://127.0.0.1:{}{}", config.port, request.path);
    let mut outbound = client
        .request(method, url)
        .header("x-local-session-token", config.session_token)
        .header("accept", "application/json");
    if let Some(body) = request.body {
        outbound = outbound.json(&body);
    }
    let mut response = outbound.send().await.map_err(|_| "backend_unavailable")?;
    let status = response.status().as_u16();
    if response
        .content_length()
        .is_some_and(|size| size > MAX_RESPONSE_BYTES as u64)
    {
        return Err("backend_response_too_large".into());
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|_| "backend_response_unreadable")?
    {
        if bytes.len() + chunk.len() > MAX_RESPONSE_BYTES {
            return Err("backend_response_too_large".into());
        }
        bytes.extend_from_slice(&chunk);
    }
    let body = if bytes.is_empty() {
        Value::Null
    } else {
        serde_json::from_slice(&bytes).map_err(|_| "backend_response_not_json")?
    };
    Ok(ApiResponse { status, body })
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(TiendanubeCliState::default())
        .manage(LocalAgentState::default())
        .invoke_handler(tauri::generate_handler![
            api_request,
            local_agent_statuses,
            local_agent_auth_start,
            local_agent_auth_poll,
            local_agent_auth_input,
            local_agent_auth_stop,
            tiendanube_cli_status,
            tiendanube_cli_stores,
            tiendanube_cli_themes,
            tiendanube_open_partner_portal,
            tiendanube_workspace_root,
            tiendanube_open_workspace,
            tiendanube_close_workspace,
            tiendanube_prepare_theme_workspace,
            tiendanube_workspace_files,
            tiendanube_cli_start,
            tiendanube_cli_poll,
            tiendanube_cli_input,
            tiendanube_cli_stop
        ])
        .run(tauri::generate_context!())
        .expect("error al iniciar la interfaz local");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_only_local_api_paths() {
        assert!(validate_path("/v1/projects?limit=10").is_ok());
        for path in [
            "/health",
            "https://example.com/v1/projects",
            "/v1/../health",
            "/v1/projects#x",
            "/v1/a\\b",
        ] {
            assert!(validate_path(path).is_err(), "{path} no debe aceptarse");
        }
    }

    #[test]
    fn accepts_only_known_methods() {
        for method in ["GET", "POST", "PATCH", "DELETE"] {
            assert!(parse_method(method).is_ok());
        }
        assert!(parse_method("PUT").is_err());
        assert!(parse_method("get").is_err());
    }

    #[test]
    fn parses_env_without_interpreting_values() {
        let values = parse_env("# local\nAPI_PORT=4310\nLOCAL_SESSION_TOKEN=\"abc=123\"\n");
        assert_eq!(values.get("API_PORT").map(String::as_str), Some("4310"));
        assert_eq!(
            values.get("LOCAL_SESSION_TOKEN").map(String::as_str),
            Some("abc=123")
        );
    }

    #[test]
    fn validates_numeric_theme_ids() {
        assert_eq!(validate_theme_id(Some("14828608")), Ok("14828608"));
        for value in [None, Some(""), Some("tema-1"), Some("12 34")] {
            assert!(validate_theme_id(value).is_err());
        }
        assert!(validate_theme_id(Some(&"1".repeat(33))).is_err());
    }

    #[test]
    fn detects_multi_store_cli_versions() {
        assert_eq!(cli_major_version("3.1.0"), Some(3));
        assert_eq!(cli_major_version("v24.22.1"), Some(24));
        assert_eq!(cli_major_version("invalid"), None);
    }

    #[test]
    fn uses_supported_login_arguments_for_cli_v3() {
        assert_eq!(login_arguments(true), vec!["auth", "login", "--no-link"]);
        assert!(!login_arguments(true)
            .iter()
            .any(|argument| argument == "--default-browser"));
        assert_eq!(login_arguments(false), vec!["theme", "authorize"]);
    }

    #[test]
    fn pins_every_theme_action_to_the_selected_theme() {
        for (action, expected) in [
            (
                TiendanubeCliAction::Pull,
                vec!["--yes", "theme", "pull", "--theme-id", "14828608"],
            ),
            (
                TiendanubeCliAction::Fork,
                vec!["--yes", "theme", "fork", "--theme-id", "14828608"],
            ),
            (
                TiendanubeCliAction::Watch,
                vec!["--yes", "theme", "watch", "--theme-id", "14828608"],
            ),
        ] {
            let expected = expected.into_iter().map(str::to_owned).collect();
            assert_eq!(theme_arguments(action, Some("14828608")), Ok(expected));
            assert!(theme_arguments(action, None).is_err());
        }
    }

    #[test]
    fn validates_safe_store_aliases() {
        for alias in ["mi-tienda", "store_2", "ABC123"] {
            assert_eq!(validate_alias(Some(alias)), Ok(Some(alias)));
        }
        for alias in ["", "../tienda", "tienda local", "tienda/otra"] {
            assert!(validate_alias(Some(alias)).is_err());
        }
    }

    #[test]
    fn sanitizes_stores_from_cli_json() {
        let value = serde_json::json!({
            "credentialsFile": "/private/credentials.json",
            "identities": [{
                "alias": "mi-tienda",
                "storeId": 123,
                "storeUrl": "https://mi-tienda.mitiendanube.com",
                "host": "mi-tienda.mitiendanube.com",
                "tokens": ["api"],
                "default": true,
                "currentFolder": false,
                "lastUsedAt": null
            }]
        });
        assert_eq!(
            parse_stores(&value),
            Ok(vec![TiendanubeStore {
                alias: "mi-tienda".into(),
                store_id: Some("123".into()),
                store_url: Some("https://mi-tienda.mitiendanube.com".into()),
                host: Some("mi-tienda.mitiendanube.com".into()),
                has_api: true,
                has_ftp: false,
                is_default: true,
                current_folder: false,
                last_used_at: None,
            }])
        );
    }

    #[test]
    fn parses_theme_inventory_from_cli_json() {
        let value = serde_json::json!({ "themes": [{
            "theme_id": 456,
            "title": "Rediseño",
            "base_theme": "ipanema",
            "base_theme_type": "sections",
            "version": "3.0.0",
            "is_productive": true,
            "forked": false,
            "archived": false
        }] });
        let themes = parse_themes(&value).expect("themes validos");
        assert_eq!(themes.len(), 1);
        assert_eq!(themes[0].id, "456");
        assert!(themes[0].productive);
        assert!(themes[0].sectionable);
    }

    #[test]
    fn strips_terminal_control_sequences() {
        assert_eq!(strip_ansi("\u{1b}[34mTIENDANUBE\u{1b}[0m"), "TIENDANUBE");
        assert_eq!(strip_ansi("linea\tsegura\r"), "linea\tsegura");
    }

    #[test]
    fn rejects_multiline_or_oversized_cli_input() {
        assert!(validate_cli_input("respuesta").is_ok());
        for value in ["", "dos\nlineas", "retorno\r", "nulo\0"] {
            assert!(validate_cli_input(value).is_err());
        }
        assert!(validate_cli_input(&"x".repeat(8_193)).is_err());
    }

    #[test]
    fn submits_cli_input_with_terminal_return() {
        assert_eq!(cli_input_bytes("token"), b"token\r");
        assert!(!cli_input_bytes("token").ends_with(b"\n"));
    }

    #[test]
    fn hides_private_workspace_entries_from_the_inspector() {
        for name in [
            ".git",
            ".nuvem",
            ".env.local",
            "node_modules",
            "credentials.json",
            "client-secret.json",
            "private.pem",
            "deploy.key",
        ] {
            assert!(is_private_workspace_entry(name), "{name} debe ocultarse");
        }
        for name in ["templates", "header.tpl", "config", "theme.json"] {
            assert!(!is_private_workspace_entry(name), "{name} debe mostrarse");
        }
    }

    #[test]
    fn uses_official_local_agent_auth_commands() {
        assert_eq!(
            local_agent_auth_arguments(LocalAgentKind::Codex),
            ["login", "--device-auth"]
        );
        assert_eq!(
            local_agent_auth_arguments(LocalAgentKind::Claude),
            ["auth", "login"]
        );
        assert_eq!(
            local_agent_auth_arguments(LocalAgentKind::Antigravity),
            ["acp", "--login"]
        );
    }
}
