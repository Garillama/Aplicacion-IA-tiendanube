use reqwest::Method;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{collections::HashMap, fs, path::PathBuf, time::Duration};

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
}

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
    Ok(LocalConfig {
        port,
        session_token,
    })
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
        .invoke_handler(tauri::generate_handler![api_request])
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
}
