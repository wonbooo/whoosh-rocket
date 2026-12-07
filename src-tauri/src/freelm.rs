use std::collections::HashSet;
use std::net::{SocketAddr, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use rusqlite::{Connection, OpenFlags};
use serde_json::Value;
use tauri::{AppHandle, Manager};

const PORT: u16 = 3001;
const DEFAULT_BASE: &str = "http://127.0.0.1:3001/v1";

/// Providers that answer without a vendor key. Same set Deskling seeds.
const KEYLESS: &[&str] = &[
    "aihorde", "aisense", "halx", "keenable", "kilo", "ovh", "parallel",
];

pub fn chat_completions_url(base: &str) -> Result<String, String> {
    let trimmed = base.trim().trim_end_matches('/');
    let base = if trimmed.is_empty() {
        DEFAULT_BASE
    } else {
        trimmed
    };
    if !(base.starts_with("http://") || base.starts_with("https://")) {
        return Err("FreeLLMAPI 地址需要以 http:// 或 https:// 开头".into());
    }
    if base.ends_with("/chat/completions") {
        return Ok(base.to_string());
    }
    Ok(format!("{base}/chat/completions"))
}

pub fn is_loopback_url(url: &str) -> bool {
    let rest = url
        .trim()
        .trim_start_matches("https://")
        .trim_start_matches("http://");
    let host = rest.split('/').next().unwrap_or("");
    let host = host.rsplit_once('@').map(|(_, host)| host).unwrap_or(host);
    let host = if let Some(host) = host.strip_prefix('[') {
        host.split(']').next().unwrap_or(host)
    } else {
        host.split(':').next().unwrap_or(host)
    };
    matches!(host, "127.0.0.1" | "localhost" | "::1")
}

pub fn listen_port(url: &str) -> Result<u16, String> {
    let trimmed = url.trim();
    let rest = trimmed
        .trim_start_matches("https://")
        .trim_start_matches("http://");
    let authority = rest.split('/').next().unwrap_or("");
    let hostport = authority
        .rsplit_once('@')
        .map(|(_, host)| host)
        .unwrap_or(authority);
    let port_text = if let Some(rest) = hostport.strip_prefix('[') {
        rest.split_once(']')
            .and_then(|(_, after)| after.strip_prefix(':'))
    } else {
        hostport.rsplit_once(':').map(|(_, port)| port)
    };
    match port_text {
        Some(port) => port
            .parse::<u16>()
            .map_err(|_| format!("FreeLLMAPI 端口无效：{port}")),
        None => Ok(if trimmed.starts_with("https://") {
            443
        } else {
            80
        }),
    }
}

pub fn health_url(chat_url: &str) -> String {
    const MARKER: &str = "/v1/chat/completions";
    if let Some(index) = chat_url.find(MARKER) {
        return format!("{}/health", &chat_url[..index]);
    }
    format!("{}/health", chat_url.trim_end_matches('/'))
}

#[cfg(test)]
fn is_our_runtime_image(path: &str) -> bool {
    let path = path.replace('\\', "/").to_ascii_lowercase();
    let name = path.rsplit('/').next().unwrap_or("");
    name == "node.exe" || name == "node"
}

pub fn router_env(dir: &Path, db: &Path, client_dist: &Path) -> Vec<(String, String)> {
    vec![
        ("NODE_ENV".into(), "production".into()),
        (
            "FREEAPI_ENV_PATH".into(),
            dir.join("runtime").join(".env").to_string_lossy().into(),
        ),
        ("FREEAPI_DB_PATH".into(), db.to_string_lossy().into()),
        ("CLIENT_DIST".into(), client_dist.to_string_lossy().into()),
        ("PORT".into(), PORT.to_string()),
        ("HOST".into(), "127.0.0.1".into()),
        ("NO_PROXY".into(), "*".into()),
    ]
}

fn is_bundled_router(url: &str) -> bool {
    is_loopback_url(url) && listen_port(url).ok() == Some(PORT)
}

pub fn text_from_body(body: &str) -> Result<String, String> {
    let trimmed = body.trim();
    if trimmed.starts_with("data:") {
        return text_from_sse(trimmed);
    }
    let parsed: Value = serde_json::from_str(trimmed)
        .map_err(|_| format!("FreeLLMAPI 响应不是 JSON：{}", snippet(trimmed)))?;
    if let Some(message) = parsed["error"]["message"].as_str() {
        let message = message.trim();
        if !message.is_empty() {
            return Err(message.to_string());
        }
    }
    completion_text(&parsed)
}

fn text_from_sse(body: &str) -> Result<String, String> {
    let mut text = String::new();
    for line in body.lines() {
        let line = line.trim();
        let Some(data) = line.strip_prefix("data:") else {
            continue;
        };
        let data = data.trim();
        if data == "[DONE]" {
            break;
        }
        let Ok(value) = serde_json::from_str::<Value>(data) else {
            continue;
        };
        if let Some(message) = value["error"]["message"].as_str() {
            return Err(message.trim().to_string());
        }
        let delta = &value["choices"][0]["delta"]["content"];
        if let Some(part) = delta.as_str() {
            text.push_str(part);
            continue;
        }
        if let Ok(part) = completion_text(&value) {
            text.push_str(&part);
        }
    }
    let text = text.trim();
    if text.is_empty() {
        return Err("FreeLLMAPI 没有返回文本".into());
    }
    Ok(text.to_string())
}

pub fn completion_text(value: &Value) -> Result<String, String> {
    let content = &value["choices"][0]["message"]["content"];
    if let Some(text) = content.as_str() {
        let trimmed = text.trim();
        if !trimmed.is_empty() {
            return Ok(trimmed.to_string());
        }
    }
    if let Some(parts) = content.as_array() {
        let text: String = parts
            .iter()
            .filter_map(|part| part["text"].as_str().or_else(|| part.as_str()))
            .collect();
        if !text.trim().is_empty() {
            return Ok(text);
        }
    }
    Err("FreeLLMAPI 没有返回文本".into())
}

fn resolved_secret(value: &str, env_name: &str, fallback: &str) -> String {
    let trimmed = value.trim();
    if !trimmed.is_empty() {
        return trimmed.to_string();
    }
    std::env::var(env_name)
        .ok()
        .map(|item| item.trim().to_string())
        .filter(|item| !item.is_empty())
        .unwrap_or_else(|| fallback.to_string())
}

fn snippet(body: &str) -> String {
    body.chars()
        .filter(|ch| !ch.is_control())
        .take(180)
        .collect()
}

struct OwnedServer {
    child: Child,
}

static OWNED: Mutex<Option<OwnedServer>> = Mutex::new(None);

fn lock_owned() -> std::sync::MutexGuard<'static, Option<OwnedServer>> {
    OWNED
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

/// Start FreeLLMAPI off the UI thread. The window still opens immediately; the
/// first summary waits until the router is ready.
pub fn start_on_launch(app: AppHandle) {
    std::thread::spawn(move || {
        let url = format!("{DEFAULT_BASE}/chat/completions");
        if let Err(err) = tauri::async_runtime::block_on(ensure_local_server(&app, &url)) {
            log::warn!("{err}");
        }
    });
}

/// Stop the router this process started. An already-running router is left alone.
pub fn shutdown() {
    let mut guard = lock_owned();
    if let Some(mut owned) = guard.take() {
        kill_tree(owned.child.id());
        let _ = owned.child.kill();
        let _ = owned.child.wait();
    }
}

#[tauri::command]
pub async fn freelm_complete(
    app: AppHandle,
    base_url: String,
    api_key: String,
    model: String,
    system: String,
    user: String,
) -> Result<String, String> {
    let url = chat_completions_url(&resolved_secret(
        &base_url,
        "FREELMAPI_BASE_URL",
        DEFAULT_BASE,
    ))?;
    let mut key = resolved_secret(&api_key, "FREELMAPI_API_KEY", "");
    if key.is_empty() && is_bundled_router(&url) {
        key = ensure_local_server(&app, &url).await?;
    }
    if key.is_empty() {
        return Err("没有 FreeLLMAPI 的 Key。".into());
    }
    let model = resolved_secret(&model, "FREELMAPI_MODEL", "auto");
    let user = if user.chars().count() > 16_000 {
        user.chars().take(16_000).collect()
    } else {
        user
    };
    let client = http_client(90)?;
    let payload = serde_json::json!({
        "model": model,
        "temperature": 0.2,
        "stream": false,
        "messages": [
            { "role": "system", "content": system },
            { "role": "user", "content": user }
        ]
    });
    match post_chat(&client, &url, &key, &payload).await {
        Ok(text) => Ok(text),
        Err(ChatError::Transport(err)) if err.is_connect() && is_bundled_router(&url) => {
            let key = ensure_local_server(&app, &url).await?;
            post_chat(&client, &url, &key, &payload)
                .await
                .map_err(|err| match err {
                    ChatError::Transport(err) => transport_error(&err, &url),
                    ChatError::Remote(message) => message,
                })
        }
        Err(ChatError::Transport(err)) => Err(transport_error(&err, &url)),
        Err(ChatError::Remote(message)) => Err(message),
    }
}

fn transport_error(err: &reqwest::Error, url: &str) -> String {
    if err.is_timeout() {
        return format!("FreeLLMAPI 已连接，但 90 秒内没有返回结果（{url}）。");
    }
    if err.is_connect() {
        return format!("连不上 FreeLLMAPI（{url}）。");
    }
    format!("FreeLLMAPI 请求失败：{err}")
}

enum ChatError {
    Transport(reqwest::Error),
    Remote(String),
}

async fn post_chat(
    client: &reqwest::Client,
    url: &str,
    key: &str,
    payload: &Value,
) -> Result<String, ChatError> {
    let response = client
        .post(url)
        .bearer_auth(key)
        .json(payload)
        .send()
        .await
        .map_err(ChatError::Transport)?;
    let status = response.status();
    let body = response.text().await.map_err(ChatError::Transport)?;
    if body.len() > 1_000_000 {
        return Err(ChatError::Remote("FreeLLMAPI 响应过长".into()));
    }
    if !status.is_success() {
        return Err(ChatError::Remote(remote_status_message(status, &body)));
    }
    text_from_body(&body).map_err(ChatError::Remote)
}

async fn ensure_local_server(app: &AppHandle, chat_url: &str) -> Result<String, String> {
    let port = listen_port(chat_url)?;
    if port != PORT {
        return Err(format!("内置 FreeLLMAPI 只监听 {PORT}。"));
    }
    let dir = state_dir(app)?;
    let db = dir.join("runtime").join("data").join("freeapi.db");
    let log_path = freellmapi_log(app);
    let existing = {
        let mut guard = lock_owned();
        reap_if_exited(&mut guard);
        if port_open(PORT) {
            if let Some(key) = read_key(&db) {
                Some(key)
            } else if guard.is_some() {
                None
            } else {
                return Err(format!(
                    "端口 {PORT} 已被占用，但没有找到内置 FreeLLMAPI 的 Key。请关掉占用它的程序后再试。"
                ));
            }
        } else if guard.is_none() {
            let runtime = find_runtime(app)?;
            let child = spawn_server(&runtime, &dir, &db, &log_path)?;
            *guard = Some(OwnedServer { child });
            None
        } else {
            None
        }
    };
    if let Some(key) = existing {
        if models_ok(&key).await {
            return Ok(key);
        }
        return Err(format!(
            "端口 {PORT} 已被其他程序占用（响应不像 FreeLLMAPI）。请关掉占用它的程序后再试。"
        ));
    }

    let deadline = Instant::now() + Duration::from_secs(30);
    loop {
        if let Some(key) = read_key(&db) {
            if models_ok(&key).await {
                return Ok(key);
            }
        }
        {
            let mut guard = lock_owned();
            if let Some(status) = reap_if_exited(&mut guard) {
                return Err(format!(
                    "FreeLLMAPI 启动后退出（{status}）。{}",
                    log_tail(&log_path)
                ));
            }
        }
        if Instant::now() > deadline {
            return Err(format!(
                "FreeLLMAPI 在 30 秒内没有就绪。{}",
                log_tail(&log_path)
            ));
        }
        std::thread::sleep(Duration::from_millis(250));
    }
}

fn http_client(timeout_secs: u64) -> Result<reqwest::Client, String> {
    // A system proxy turns http://127.0.0.1 into "502 Bad Gateway" with an empty body.
    reqwest::Client::builder()
        .connect_timeout(std::time::Duration::from_secs(5))
        .timeout(std::time::Duration::from_secs(timeout_secs))
        .no_proxy()
        .build()
        .map_err(|err| format!("无法创建 FreeLLMAPI 客户端：{err}"))
}

fn remote_status_message(status: reqwest::StatusCode, body: &str) -> String {
    if let Some(message) = json_error_message(body) {
        return format!("FreeLLMAPI 返回 {status}：{message}");
    }
    let text = snippet(body.trim());
    if text.is_empty() {
        format!("FreeLLMAPI 返回 {status}")
    } else {
        format!("FreeLLMAPI 返回 {status}：{text}")
    }
}

fn json_error_message(body: &str) -> Option<String> {
    let parsed: Value = serde_json::from_str(body.trim()).ok()?;
    let message = parsed["error"]["message"].as_str()?.trim();
    if message.is_empty() {
        None
    } else {
        Some(message.to_string())
    }
}

struct Runtime {
    node: PathBuf,
    script: PathBuf,
    root: PathBuf,
}

fn find_runtime(app: &AppHandle) -> Result<Runtime, String> {
    let root = runtime_root(app)?;
    let script = root.join("server-dist").join("index.js");
    if !script.is_file() {
        return Err(missing_runtime_message());
    }
    let node = locate_node(app)?;
    Ok(Runtime {
        node: plain_windows_path(&node),
        script: plain_windows_path(&script),
        root: plain_windows_path(&root),
    })
}

fn runtime_root(app: &AppHandle) -> Result<PathBuf, String> {
    let mut dirs = Vec::new();
    if cfg!(debug_assertions) {
        dirs.push(manifest_runtime());
    }
    if let Ok(resource) = app.path().resource_dir() {
        dirs.push(resource.join("resources").join("freellmapi"));
        dirs.push(resource.join("freellmapi"));
    }
    if !cfg!(debug_assertions) {
        dirs.push(manifest_runtime());
    }
    dirs.into_iter()
        .find(|dir| dir.join("server-dist").join("index.js").is_file())
        .ok_or_else(missing_runtime_message)
}

fn manifest_runtime() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("resources")
        .join("freellmapi")
}

/// Node 24 resolves `\\?\C:\...` as the drive root and exits with
/// `EISDIR: lstat 'C:'`. Spawn paths have to be ordinary Windows paths.
fn plain_windows_path(path: &Path) -> PathBuf {
    #[cfg(windows)]
    {
        let text = path.to_string_lossy();
        if let Some(rest) = text.strip_prefix(r"\\?\UNC\") {
            return PathBuf::from(format!(r"\\{rest}"));
        }
        if let Some(rest) = text.strip_prefix(r"\\?\") {
            return PathBuf::from(rest);
        }
    }
    path.to_path_buf()
}

fn node_binary_name() -> &'static str {
    if cfg!(windows) {
        "node.exe"
    } else {
        "node"
    }
}

/// A machine-wide Node from the official MSI lands under %ProgramFiles%\nodejs.
fn node_install_dir() -> Option<PathBuf> {
    #[cfg(windows)]
    {
        std::env::var_os("ProgramFiles").map(|dir| PathBuf::from(dir).join("nodejs"))
    }
    #[cfg(not(windows))]
    {
        None
    }
}

/// The Node the bundled FreeLLMAPI should run on: one already on PATH, otherwise
/// the copy the installer unpacked into the app folder.
fn locate_node(app: &AppHandle) -> Result<PathBuf, String> {
    if let Some(found) = node_on_path() {
        return Ok(found);
    }
    for dir in node_dirs(app) {
        let installed = dir.join(node_binary_name());
        if installed.is_file() {
            return Ok(installed);
        }
    }
    Err(missing_node_message())
}

fn node_dirs(app: &AppHandle) -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    if let Ok(resource) = app.path().resource_dir() {
        dirs.push(resource.join("nodejs"));
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            dirs.push(dir.join("nodejs"));
        }
    }
    if let Some(dir) = node_install_dir() {
        dirs.push(dir);
    }
    dirs
}

fn node_on_path() -> Option<PathBuf> {
    let path = std::env::var_os("PATH")?;
    for dir in std::env::split_paths(&path) {
        let candidate = dir.join(node_binary_name());
        if candidate.is_file() {
            return Some(candidate);
        }
    }
    None
}

fn missing_node_message() -> String {
    if cfg!(windows) {
        "这台电脑没有 Node.js。请重新运行安装程序，它会在安装时自动安装 Node.js。".into()
    } else {
        "这台电脑没有 Node.js，无法启动 FreeLLMAPI。".into()
    }
}

fn missing_runtime_message() -> String {
    if cfg!(debug_assertions) {
        "应用内没有找到 FreeLLMAPI 运行时。请先运行 npm run vendor:freellmapi，再重新编译桌面应用。".into()
    } else {
        "应用内没有附带 FreeLLMAPI 运行时，请重新安装应用。".into()
    }
}

fn spawn_server(
    runtime: &Runtime,
    dir: &Path,
    db: &Path,
    log_path: &Path,
) -> Result<Child, String> {
    ensure_env(dir)?;
    let _ = log_path.parent().map(std::fs::create_dir_all);
    let stdout = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(log_path)
        .map_err(|err| format!("无法写 FreeLLMAPI 日志：{err}"))?;
    let stderr = stdout
        .try_clone()
        .map_err(|err| format!("无法写 FreeLLMAPI 日志：{err}"))?;
    let mut command = Command::new(&runtime.node);
    command
        .arg(&runtime.script)
        .current_dir(dir)
        .envs(router_env(
            dir,
            db,
            &runtime.root.join("client-dist"),
        ))
        .stdin(Stdio::null())
        .stdout(stdout)
        .stderr(stderr);
    let missing = missing_keyless(db);
    if !missing.is_empty() {
        let keys: Vec<Value> = missing
            .iter()
            .map(|platform| serde_json::json!({ "platform": platform }))
            .collect();
        command.env(
            "FREEAPI_CONFIG_JSON",
            serde_json::json!({ "keys": keys }).to_string(),
        );
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    command
        .spawn()
        .map_err(|err| format!("没能启动应用内的 FreeLLMAPI（Node：{}）：{err}", runtime.node.display()))
}

fn state_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|err| format!("无法定位应用数据目录：{err}"))?
        .join("freellmapi");
    std::fs::create_dir_all(dir.join("runtime").join("data"))
        .map_err(|err| format!("创建 FreeLLMAPI 数据目录失败：{err}"))?;
    Ok(dir)
}

fn freellmapi_log(app: &AppHandle) -> PathBuf {
    let dir = app
        .path()
        .app_log_dir()
        .unwrap_or_else(|_| std::env::temp_dir());
    let _ = std::fs::create_dir_all(&dir);
    dir.join("freellmapi.log")
}

fn ensure_env(dir: &Path) -> Result<(), String> {
    let env_path = dir.join("runtime").join(".env");
    if env_path.is_file() {
        return Ok(());
    }
    let mut bytes = [0u8; 32];
    getrandom::getrandom(&mut bytes).map_err(|err| format!("无法生成 FreeLLMAPI 密钥：{err}"))?;
    let key: String = bytes.iter().map(|byte| format!("{byte:02x}")).collect();
    std::fs::write(&env_path, format!("ENCRYPTION_KEY={key}\n"))
        .map_err(|err| format!("写入 FreeLLMAPI .env 失败：{err}"))
}

fn open_db(db: &Path) -> Option<Connection> {
    if !db.is_file() {
        return None;
    }
    let conn = Connection::open_with_flags(db, OpenFlags::SQLITE_OPEN_READ_ONLY).ok()?;
    let _ = conn.busy_timeout(Duration::from_millis(400));
    Some(conn)
}

fn read_key(db: &Path) -> Option<String> {
    let conn = open_db(db)?;
    let mut statement = conn
        .prepare("SELECT value FROM settings WHERE key = 'unified_api_key'")
        .ok()?;
    let value: String = statement.query_row([], |row| row.get(0)).ok()?;
    let value = value.trim().to_string();
    if value.is_empty() {
        None
    } else {
        Some(value)
    }
}

fn missing_keyless(db: &Path) -> Vec<String> {
    let all = || KEYLESS.iter().map(|name| (*name).to_string()).collect();
    let Some(conn) = open_db(db) else {
        return all();
    };
    let mut present = HashSet::new();
    if let Ok(mut statement) = conn.prepare("SELECT DISTINCT platform FROM api_keys") {
        if let Ok(rows) = statement.query_map([], |row| row.get::<_, String>(0)) {
            for platform in rows.flatten() {
                present.insert(platform);
            }
        }
    }
    KEYLESS
        .iter()
        .filter(|name| !present.contains(**name))
        .map(|name| (*name).to_string())
        .collect()
}

fn port_open(port: u16) -> bool {
    let Ok(addr) = format!("127.0.0.1:{port}").parse::<SocketAddr>() else {
        return false;
    };
    TcpStream::connect_timeout(&addr, Duration::from_millis(300)).is_ok()
}

async fn models_ok(key: &str) -> bool {
    let Ok(client) = http_client(3) else {
        return false;
    };
    client
        .get(format!("http://127.0.0.1:{PORT}/v1/models"))
        .bearer_auth(key)
        .send()
        .await
        .map(|response| response.status().is_success())
        .unwrap_or(false)
}

fn log_tail(path: &Path) -> String {
    let Ok(bytes) = std::fs::read(path) else {
        return String::new();
    };
    let start = bytes.len().saturating_sub(800);
    let text = String::from_utf8_lossy(&bytes[start..]);
    let text = text.trim();
    if text.is_empty() {
        String::new()
    } else {
        format!("日志：{text}")
    }
}

fn reap_if_exited(guard: &mut Option<OwnedServer>) -> Option<String> {
    let owned = guard.as_mut()?;
    match owned.child.try_wait() {
        Ok(Some(status)) => {
            *guard = None;
            Some(status.to_string())
        }
        Ok(None) => None,
        Err(err) => Some(err.to_string()),
    }
}

fn kill_tree(pid: u32) {
    #[cfg(windows)]
    {
        let _ = Command::new("taskkill")
            .args(["/pid", &pid.to_string(), "/t", "/f"])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status();
    }
    #[cfg(not(windows))]
    {
        let _ = Command::new("kill")
            .args(["-TERM", &pid.to_string()])
            .status();
    }
}

#[cfg(test)]
mod tests {
    use super::{
        chat_completions_url, completion_text, health_url, is_loopback_url, is_our_runtime_image,
        listen_port, plain_windows_path, remote_status_message, router_env, text_from_body,
    };
    use serde_json::json;
    use std::path::Path;

    #[test]
    fn builds_the_local_openai_compatible_endpoint() {
        assert_eq!(
            chat_completions_url("").unwrap(),
            "http://127.0.0.1:3001/v1/chat/completions"
        );
        assert_eq!(
            chat_completions_url("http://127.0.0.1:3001/v1/chat/completions/").unwrap(),
            "http://127.0.0.1:3001/v1/chat/completions"
        );
        assert!(chat_completions_url("file:///tmp/freellmapi").is_err());
    }

    #[test]
    fn reads_string_and_part_message_content() {
        let text = json!({
            "choices": [{ "message": { "content": " {\"items\":[]} " } }]
        });
        assert_eq!(completion_text(&text).unwrap(), "{\"items\":[]}");
        let parts = json!({
            "choices": [{ "message": { "content": [{ "text": "甲" }, { "text": "乙" }] } }]
        });
        assert_eq!(completion_text(&parts).unwrap(), "甲乙");
        assert!(completion_text(&json!({})).is_err());
    }

    #[test]
    fn local_health_url_and_sse_text() {
        assert!(is_loopback_url("http://127.0.0.1:3001/v1/chat/completions"));
        assert!(!is_loopback_url("https://example.com/v1/chat/completions"));
        assert_eq!(
            health_url("http://127.0.0.1:3001/v1/chat/completions"),
            "http://127.0.0.1:3001/health"
        );
        let sse = "data: {\"choices\":[{\"delta\":{\"content\":\"甲\"}}]}\n\ndata: {\"choices\":[{\"delta\":{\"content\":\"乙\"}}]}\n\ndata: [DONE]\n";
        assert_eq!(text_from_body(sse).unwrap(), "甲乙");
    }

    #[test]
    fn bundled_router_listens_on_the_deskling_port() {
        assert_eq!(
            listen_port("http://127.0.0.1:3001/v1/chat/completions").unwrap(),
            3001
        );
        assert_eq!(listen_port("http://[::1]:4001/v1").unwrap(), 4001);
        assert!(listen_port("http://127.0.0.1:nope/v1").is_err());
        let env = router_env(
            Path::new("data"),
            Path::new("data/freeapi.db"),
            Path::new("client-dist"),
        );
        assert!(env.iter().any(|(key, value)| key == "PORT" && value == "3001"));
        assert!(env.iter().any(|(key, value)| key == "NO_PROXY" && value == "*"));
        assert!(env.iter().any(|(key, _)| key == "FREEAPI_DB_PATH"));
        assert!(is_our_runtime_image(r"C:\Program Files\nodejs\node.exe"));
        assert!(!is_our_runtime_image(r"C:\Windows\System32\notepad.exe"));
    }

    #[test]
    fn node_spawn_paths_drop_the_windows_verbatim_prefix() {
        let plain = Path::new(r"C:\app\resources\freelm\node.exe");
        assert_eq!(plain_windows_path(plain), plain);
        #[cfg(windows)]
        {
            assert_eq!(
                plain_windows_path(Path::new(r"\\?\C:\app\resources\freelm\node.exe")),
                Path::new(r"C:\app\resources\freelm\node.exe")
            );
            assert_eq!(
                plain_windows_path(Path::new(r"\\?\UNC\server\share\node.exe")),
                Path::new(r"\\server\share\node.exe")
            );
        }
    }

    #[test]
    fn gateway_status_keeps_the_provider_message() {
        let body = r#"{"error":{"message":"all providers exhausted","type":"upstream_error"}}"#;
        assert_eq!(
            remote_status_message(reqwest::StatusCode::BAD_GATEWAY, body),
            "FreeLLMAPI 返回 502 Bad Gateway：all providers exhausted"
        );
        assert_eq!(
            remote_status_message(reqwest::StatusCode::BAD_GATEWAY, "   "),
            "FreeLLMAPI 返回 502 Bad Gateway"
        );
    }
}
