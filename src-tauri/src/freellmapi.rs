//! Embedded FreeLLMAPI sidecar.
//!
//! Runs the vendored FreeLLMAPI router (`freellmapi/server-dist/index.js`) as a
//! child Node process, with the same env contract the `dsh-freellmapi` plugin
//! uses: a per-install `ENCRYPTION_KEY` .env, a SQLite DB under app data, the
//! keyless provider seeding via `FREEAPI_CONFIG_JSON`, and the unified key read
//! back from `settings.unified_api_key`. Started with the app, stopped on exit.
//!
//! Node 由首次启动引导下载到应用数据目录；也兼容系统 Node 和旧版随包运行时。

use std::collections::{HashSet, VecDeque};
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::thread;
use std::time::{Duration, Instant};

use rand::RngCore;
use rusqlite::{Connection, OpenFlags};
use serde::Serialize;
use tauri::{AppHandle, Manager};

pub const PORT: u16 = 3001;

/// 首次启动下载的路由器 payload 版本（npm `dsh-freellmapi`）。
/// 升级时同步修改 bootstrap.rs 里的下载地址和 sha256。
pub const VENDOR_VERSION: &str = "1.2.12";

/// FreeLLMAPI 的运行时目录（数据库、密钥等）。
pub fn base_dir(app: &AppHandle) -> Option<PathBuf> {
    app.path()
        .app_data_dir()
        .ok()
        .map(|dir| dir.join("freellmapi"))
}

/// 首次启动下载解压后的路由器 payload 目录。
pub fn vendor_dir(app: &AppHandle) -> Option<PathBuf> {
    base_dir(app).map(|dir| dir.join(format!("vendor-{VENDOR_VERSION}")))
}

pub fn vendor_ready(app: &AppHandle) -> bool {
    if vendor_dir(app)
        .map(|dir| {
            dir.join("server-dist").join("index.js").is_file()
                && dir.join("package.json").is_file()
        })
        .unwrap_or(false)
    {
        return true;
    }
    // 咻咻小火箭已经随包装了 FreeLLMAPI，桌宠不必再单独下载一份。
    server_root(app).is_ok()
}

/// Providers that answer without any provider key.
const KEYLESS: &[&str] = &[
    "aihorde", "aisense", "halx", "keenable", "kilo", "ovh", "parallel",
];

const STARTUP_GRACE: Duration = Duration::from_secs(30);

#[derive(Clone, Serialize)]
pub struct SidecarStatus {
    pub running: bool,
    pub ready: bool,
    pub pid: Option<u32>,
    pub port: u16,
    pub key_set: bool,
    pub error: Option<String>,
}

pub struct FreellmapiState {
    child: Mutex<Option<Child>>,
    pid: Mutex<Option<u32>>,
    key: Mutex<Option<String>>,
    logs: Mutex<VecDeque<String>>,
    error: Mutex<Option<String>>,
    running: AtomicBool,
    ready: AtomicBool,
    starting: AtomicBool,
}

impl Default for FreellmapiState {
    fn default() -> Self {
        Self {
            child: Mutex::new(None),
            pid: Mutex::new(None),
            key: Mutex::new(None),
            logs: Mutex::new(VecDeque::new()),
            error: Mutex::new(None),
            running: AtomicBool::new(false),
            ready: AtomicBool::new(false),
            starting: AtomicBool::new(false),
        }
    }
}

impl FreellmapiState {
    pub fn status(&self) -> SidecarStatus {
        SidecarStatus {
            running: self.running.load(Ordering::SeqCst),
            ready: self.ready.load(Ordering::SeqCst),
            pid: *self.pid.lock().unwrap(),
            port: PORT,
            key_set: self.key.lock().map(|k| k.is_some()).unwrap_or(false),
            error: self.error.lock().unwrap().clone(),
        }
    }

    /// Unified API key for the embedded router, once it has been read.
    pub fn key(&self) -> Option<String> {
        self.key.lock().ok().and_then(|k| k.clone())
    }

    fn set_key(&self, value: Option<String>) {
        if let Ok(mut key) = self.key.lock() {
            *key = value;
        }
    }

    fn set_error(&self, value: Option<String>) {
        if let Ok(mut error) = self.error.lock() {
            *error = value;
        }
    }

    fn push_log(&self, line: String) {
        println!("[freellmapi] {line}");
        if let Ok(mut logs) = self.logs.lock() {
            logs.push_back(line);
            while logs.len() > 200 {
                logs.pop_front();
            }
        }
    }

    fn log_tail(&self) -> String {
        self.logs
            .lock()
            .map(|logs| {
                logs.iter()
                    .rev()
                    .take(12)
                    .cloned()
                    .collect::<Vec<_>>()
                    .into_iter()
                    .rev()
                    .collect::<Vec<_>>()
                    .join("\n")
            })
            .unwrap_or_default()
    }
}

/// Start the sidecar in the background. No-op if it is already running/starting.
pub fn start(app: AppHandle) {
    {
        let state = app.state::<FreellmapiState>();
        if state.running.load(Ordering::SeqCst) {
            return;
        }
        if state.starting.swap(true, Ordering::SeqCst) {
            return;
        }
    }
    thread::spawn(move || {
        let state = app.state::<FreellmapiState>();
        let result = start_blocking(&app, &state);
        state.starting.store(false, Ordering::SeqCst);
        if let Err(error) = result {
            state.running.store(false, Ordering::SeqCst);
            state.ready.store(false, Ordering::SeqCst);
            state.set_error(Some(error));
        }
    });
}

fn start_blocking(app: &AppHandle, state: &FreellmapiState) -> Result<(), String> {
    state.set_error(None);
    let db = db_path(app);

    if !port_open() {
        // 宿主会在启动时拉起内置路由；稍等片刻，避免桌宠再拉起第二份。
        let deadline = Instant::now() + Duration::from_secs(8);
        while !port_open() && Instant::now() < deadline {
            thread::sleep(Duration::from_millis(200));
        }
    }

    if port_open() {
        // Possibly a previous instance of our server (or another app on 3001).
        // Only adopt it if it really answers as FreeLLMAPI with our key.
        if let Some(key) = read_key(&db) {
            if verify_freellmapi(&key) {
                state.set_key(Some(key));
                state.running.store(true, Ordering::SeqCst);
                state.ready.store(true, Ordering::SeqCst);
                state.push_log(format!("[sidecar] {PORT} 已有 FreeLLMAPI 在运行，复用"));
                return Ok(());
            }
            return Err(format!(
                "端口 {PORT} 已被其他程序占用（响应不像 FreeLLMAPI）。请关掉占用它的程序再启动。"
            ));
        }
        return Err(format!(
            "端口 {PORT} 已被占用，但没有找到内置 FreeLLMAPI 的 unified key。\
             如果那是另一个 FreeLLMAPI 实例，请先把它关掉。"
        ));
    }

    let root = server_root(app)?;
    let dir = state_dir(app)?;
    ensure_env(&dir)?;
    std::fs::create_dir_all(db.parent().unwrap_or(&dir))
        .map_err(|e| format!("创建数据库目录失败：{e}"))?;
    let missing = missing_keyless(&db);

    let node = crate::runtime::node_binary(&app)
        .or_else(crate::runtime::system_node)
        .map(|path| path.to_string_lossy().to_string())
        .or_else(|| std::env::var("DESKLING_NODE").ok())
        .unwrap_or_else(|| "node".to_string());
    let mut command = Command::new(&node);
    command
        .arg(root.join("server-dist").join("index.js"))
        .current_dir(&dir)
        .env("NODE_ENV", "production")
        .env("FREEAPI_ENV_PATH", dir.join("runtime").join(".env"))
        .env("FREEAPI_DB_PATH", &db)
        .env("CLIENT_DIST", root.join("client-dist"))
        .env("PORT", PORT.to_string())
        .env("HOST", "127.0.0.1")
        // The router talks to providers through the system proxy by default;
        // direct is what we validated for the keyless providers.
        .env("NO_PROXY", "*")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    if !missing.is_empty() {
        let keys: Vec<serde_json::Value> = missing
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

    let mut child = command
        .spawn()
        .map_err(|e| format!("启动 FreeLLMAPI 失败（Node：{node}）：{e}"))?;
    let pid = child.id();
    if let Some(stdout) = child.stdout.take() {
        spawn_log_reader(stdout, app.clone());
    }
    if let Some(stderr) = child.stderr.take() {
        spawn_log_reader(stderr, app.clone());
    }
    if let Ok(mut guard) = state.child.lock() {
        *guard = Some(child);
    }
    if let Ok(mut guard) = state.pid.lock() {
        *guard = Some(pid);
    }
    state.running.store(true, Ordering::SeqCst);
    state.ready.store(false, Ordering::SeqCst);
    state.push_log(format!("[sidecar] 启动 FreeLLMAPI pid={pid}"));

    let deadline = Instant::now() + STARTUP_GRACE;
    loop {
        // The user pressed 停止 while we were still waiting.
        if !state.running.load(Ordering::SeqCst) {
            return Ok(());
        }
        if port_open() {
            break;
        }
        if let Some(status) = child_exit_status(state) {
            let logs = state.log_tail();
            stop(state);
            return Err(format!("FreeLLMAPI 启动后退出（{status}）\n{logs}"));
        }
        if Instant::now() > deadline {
            stop(state);
            return Err(format!(
                "FreeLLMAPI 在 {} 秒内没有监听 {PORT}\n{}",
                STARTUP_GRACE.as_secs(),
                state.log_tail()
            ));
        }
        thread::sleep(Duration::from_millis(250));
    }

    let key = wait_for_key(&db).ok_or_else(|| {
        format!(
            "FreeLLMAPI 已监听 {PORT}，但没读到 unified key\n{}",
            state.log_tail()
        )
    })?;
    state.set_key(Some(key));
    state.ready.store(true, Ordering::SeqCst);
    state.push_log(format!("[sidecar] 就绪：http://127.0.0.1:{PORT}"));
    spawn_monitor(app.clone());
    Ok(())
}

/// Kill the Sidecar (the router and its child processes).
pub fn stop(state: &FreellmapiState) {
    state.running.store(false, Ordering::SeqCst);
    state.ready.store(false, Ordering::SeqCst);
    state.set_key(None);
    state.set_error(None);
    state.starting.store(false, Ordering::SeqCst);
    let pid = state.pid.lock().ok().and_then(|mut guard| guard.take());
    if let Some(pid) = pid {
        kill_pid(pid);
    }
    if let Ok(mut guard) = state.child.lock() {
        if let Some(mut child) = guard.take() {
            let _ = child.kill();
            let _ = child.wait();
        }
    }
    state.push_log("[sidecar] 已停止".to_string());
}

fn kill_pid(pid: u32) {
    #[cfg(windows)]
    {
        // Kill the whole process tree: Node spawns worker-ish children.
        let _ = Command::new("taskkill")
            .args(["/pid", &pid.to_string(), "/t", "/f"])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status();
    }
    #[cfg(not(windows))]
    {
        let _ = Command::new("kill").arg(pid.to_string()).status();
    }
}

fn spawn_monitor(app: AppHandle) {
    thread::spawn(move || loop {
        thread::sleep(Duration::from_secs(1));
        let state = app.state::<FreellmapiState>();
        if !state.running.load(Ordering::SeqCst) {
            break;
        }
        match child_exit_status(&state) {
            Some(status) => {
                state.running.store(false, Ordering::SeqCst);
                state.ready.store(false, Ordering::SeqCst);
                state.set_key(None);
                state.set_error(Some(format!(
                    "FreeLLMAPI 已退出（{status}）\n{}",
                    state.log_tail()
                )));
                break;
            }
            None => {}
        }
    });
}

/// `Some(status)` only when our child has actually exited.
fn child_exit_status(state: &FreellmapiState) -> Option<std::process::ExitStatus> {
    let mut guard = state.child.lock().ok()?;
    let child = guard.as_mut()?;
    match child.try_wait() {
        Ok(status) => status,
        Err(_) => None,
    }
}

fn spawn_log_reader<R: Read + Send + 'static>(reader: R, app: AppHandle) {
    thread::spawn(move || {
        for line in BufReader::new(reader).lines() {
            let Ok(line) = line else { break };
            if line.trim().is_empty() {
                continue;
            }
            let state = app.state::<FreellmapiState>();
            state.push_log(line);
        }
    });
}

fn port_open() -> bool {
    let addr: SocketAddr = match format!("127.0.0.1:{PORT}").parse() {
        Ok(addr) => addr,
        Err(_) => return false,
    };
    TcpStream::connect_timeout(&addr, Duration::from_millis(300)).is_ok()
}

/// Probe `/v1/models` with the unified key: a foreign listener on 3001 must not
/// be mistaken for our router just because a key exists on disk.
fn verify_freellmapi(key: &str) -> bool {
    let addr: SocketAddr = match format!("127.0.0.1:{PORT}").parse() {
        Ok(addr) => addr,
        Err(_) => return false,
    };
    let Ok(mut stream) = TcpStream::connect_timeout(&addr, Duration::from_millis(800)) else {
        return false;
    };
    let _ = stream.set_read_timeout(Some(Duration::from_secs(3)));
    let _ = stream.set_write_timeout(Some(Duration::from_secs(3)));
    let request = format!(
        "GET /v1/models HTTP/1.1\r\nHost: 127.0.0.1:{PORT}\r\nAuthorization: Bearer {key}\r\nConnection: close\r\n\r\n"
    );
    if stream.write_all(request.as_bytes()).is_err() {
        return false;
    }
    let mut response = Vec::new();
    let mut buffer = [0u8; 4096];
    loop {
        match stream.read(&mut buffer) {
            Ok(0) => break,
            Ok(n) => {
                response.extend_from_slice(&buffer[..n]);
                if response.len() > 128 * 1024 {
                    break;
                }
            }
            Err(_) => break,
        }
    }
    let text = String::from_utf8_lossy(&response);
    let status_ok = text.starts_with("HTTP/1.1 200") || text.starts_with("HTTP/1.0 200");
    status_ok && text.contains("\"data\"")
}

fn server_root(app: &AppHandle) -> Result<PathBuf, String> {
    if let Ok(root) = std::env::var("DESKLING_FREELMAPI_ROOT") {
        let root = PathBuf::from(root);
        if root.join("server-dist").join("index.js").exists() {
            return Ok(root);
        }
    }
    // Dev: whoosh-rocket 把路由器放在 src-tauri/resources/freellmapi。
    let bundled_dev = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("resources")
        .join("freellmapi");
    #[cfg(debug_assertions)]
    if bundled_dev.join("server-dist").join("index.js").exists() {
        return Ok(crate::runtime::normalize(bundled_dev.clone()));
    }
    // 兼容旧的 Deskling 开发目录。
    let dev = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join("freellmapi");
    #[cfg(debug_assertions)]
    if dev.join("server-dist").join("index.js").exists() {
        return Ok(dev.clone());
    }
    // First run: the router payload is downloaded into the app data directory.
    if let Some(vendor) = vendor_dir(app) {
        if vendor.join("server-dist").join("index.js").is_file() {
            return Ok(crate::runtime::normalize(vendor));
        }
    }
    // Upgrade from an older build: fall back to the previously bundled copy.
    if let Ok(resources) = app.path().resource_dir() {
        for bundled in [
            resources.join("resources").join("freellmapi"),
            resources.join("freellmapi"),
        ] {
            if bundled.join("server-dist").join("index.js").exists() {
                return Ok(crate::runtime::normalize(bundled));
            }
        }
    }
    #[cfg(not(debug_assertions))]
    if bundled_dev.join("server-dist").join("index.js").exists() {
        return Ok(crate::runtime::normalize(bundled_dev));
    }
    #[cfg(not(debug_assertions))]
    if dev.join("server-dist").join("index.js").exists() {
        return Ok(dev);
    }
    Err("找不到内置 FreeLLMAPI（freellmapi/server-dist/index.js）".into())
}

fn state_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("无法定位应用数据目录：{e}"))?
        .join("freellmapi");
    std::fs::create_dir_all(dir.join("runtime").join("data"))
        .map_err(|e| format!("创建 FreeLLMAPI 数据目录失败：{e}"))?;
    Ok(dir)
}

fn db_path(app: &AppHandle) -> PathBuf {
    state_dir(app)
        .map(|dir| dir.join("runtime").join("data").join("freeapi.db"))
        .unwrap_or_else(|_| PathBuf::from("freeapi.db"))
}

/// First run: generate the encryption key the router needs to store secrets.
fn ensure_env(dir: &Path) -> Result<(), String> {
    let env_path = dir.join("runtime").join(".env");
    if env_path.exists() {
        return Ok(());
    }
    let mut bytes = [0u8; 32];
    rand::thread_rng().fill_bytes(&mut bytes);
    let key: String = bytes.iter().map(|byte| format!("{byte:02x}")).collect();
    std::fs::write(&env_path, format!("ENCRYPTION_KEY={key}\n"))
        .map_err(|e| format!("写入 FreeLLMAPI .env 失败：{e}"))
}

fn open_db(db: &Path) -> Option<Connection> {
    if !db.exists() {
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

fn wait_for_key(db: &Path) -> Option<String> {
    for _ in 0..60 {
        if let Some(key) = read_key(db) {
            return Some(key);
        }
        thread::sleep(Duration::from_millis(250));
    }
    None
}

/// Keyless providers that have no key row yet. A missing DB/table means "seed all",
/// same as the plugin's first-run behaviour.
fn missing_keyless(db: &Path) -> Vec<String> {
    let all = || KEYLESS.iter().map(|p| (*p).to_string()).collect::<Vec<_>>();
    let Some(conn) = open_db(db) else {
        return all();
    };
    let mut present: HashSet<String> = HashSet::new();
    if let Ok(mut statement) = conn.prepare("SELECT DISTINCT platform FROM api_keys") {
        if let Ok(rows) = statement.query_map([], |row| row.get::<_, String>(0)) {
            for platform in rows.flatten() {
                present.insert(platform);
            }
        }
    }
    KEYLESS
        .iter()
        .filter(|platform| !present.contains(**platform))
        .map(|platform| (*platform).to_string())
        .collect()
}

#[tauri::command]
pub fn freellmapi_status(state: tauri::State<'_, FreellmapiState>) -> SidecarStatus {
    state.status()
}

#[tauri::command]
pub fn freellmapi_start(app: AppHandle) {
    start(app);
}

#[tauri::command]
pub fn freellmapi_stop(state: tauri::State<'_, FreellmapiState>) {
    stop(&state);
}

#[tauri::command]
pub fn freellmapi_open_console() -> Result<(), String> {
    let url = format!("http://127.0.0.1:{PORT}");
    #[cfg(windows)]
    {
        Command::new("cmd")
            .args(["/C", "start", "", &url])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .map(|_| ())
            .map_err(|e| e.to_string())
    }
    #[cfg(target_os = "macos")]
    {
        Command::new("open")
            .arg(&url)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .map(|_| ())
            .map_err(|e| e.to_string())
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        Command::new("xdg-open")
            .arg(&url)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .map(|_| ())
            .map_err(|e| e.to_string())
    }
}
