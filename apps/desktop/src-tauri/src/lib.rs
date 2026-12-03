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
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tauri::State;

const MAX_REQUEST_BYTES: usize = 1_000_000;
const MAX_RESPONSE_BYTES: usize = 5_000_000;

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
}

#[derive(Debug, Clone, Copy, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
enum TiendanubeCliAction {
    Authorize,
    Pull,
    Fork,
    Watch,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct TiendanubeCliStartRequest {
    action: TiendanubeCliAction,
    workspace_path: String,
    theme_id: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct TiendanubeCliStatus {
    installed: bool,
    version: Option<String>,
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

#[derive(Default)]
struct TiendanubeCliState {
    sessions: Mutex<HashMap<String, CliSessionEntry>>,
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
    Ok(LocalConfig {
        port,
        session_token,
        projects_host_root,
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

#[tauri::command]
fn tiendanube_cli_status() -> TiendanubeCliStatus {
    match Command::new("tiendanube").arg("--version").output() {
        Ok(output) if output.status.success() => TiendanubeCliStatus {
            installed: true,
            version: Some(String::from_utf8_lossy(&output.stdout).trim().to_owned()),
        },
        _ => TiendanubeCliStatus {
            installed: false,
            version: None,
        },
    }
}

#[tauri::command]
fn tiendanube_cli_start(
    request: TiendanubeCliStartRequest,
    state: State<'_, TiendanubeCliState>,
) -> Result<TiendanubeCliSession, String> {
    let config = load_local_config()?;
    let workspace = validate_workspace(&config.projects_host_root, &request.workspace_path)?;
    let mut arguments = vec!["theme".to_owned()];
    match request.action {
        TiendanubeCliAction::Authorize => arguments.push("authorize".into()),
        TiendanubeCliAction::Pull => {
            arguments.extend([
                "pull".into(),
                "--theme-id".into(),
                validate_theme_id(request.theme_id.as_deref())?.into(),
            ]);
        }
        TiendanubeCliAction::Fork => arguments.push("fork".into()),
        TiendanubeCliAction::Watch => arguments.push("watch".into()),
    }

    let mut sessions = state.sessions.lock().map_err(|_| "cli_state_unavailable")?;
    sessions.retain(|_, entry| entry.child.try_wait().ok().flatten().is_none());
    if sessions.len() >= 4 {
        return Err("cli_session_limit".into());
    }

    let mut child = Command::new("tiendanube")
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
        .write_all(format!("{value}\n").as_bytes())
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
        .invoke_handler(tauri::generate_handler![
            api_request,
            tiendanube_cli_status,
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
}
