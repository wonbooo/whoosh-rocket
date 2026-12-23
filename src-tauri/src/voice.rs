//! 语音合成 sidecar（Edge TTS）。
//!
//! `voice/server.mjs` 用系统 Node 跑一个只监听 127.0.0.1 的 HTTP 服务；Rust 负责启停、
//! 健康检查、缓存与把 MP3 以 data URL 交给前端播放。所有失败都收敛成一句可展示的错误，
//! 不影响聊天/待办主流程；语音不可用时前端会回落到系统语音或静音。

use std::collections::hash_map::DefaultHasher;
use std::hash::{Hash, Hasher};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use base64::{engine::general_purpose::STANDARD, Engine as _};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, State};

const PORT: u16 = 3002;
const HOST: &str = "127.0.0.1";
const HEALTH_TIMEOUT: Duration = Duration::from_secs(8);
const SPEAK_TIMEOUT: Duration = Duration::from_secs(40);
const CACHE_MAX_FILES: usize = 240;
const CACHE_MAX_BYTES: u64 = 24 * 1024 * 1024;

#[derive(Default)]
pub struct VoiceState {
    child: Mutex<Option<Child>>,
    start_lock: tokio::sync::Mutex<()>,
    last_error: Mutex<Option<String>>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VoiceStatus {
    pub running: bool,
    pub ready: bool,
    pub port: u16,
    pub error: Option<String>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VoiceAudio {
    pub data_url: String,
    pub cached: bool,
    pub bytes: usize,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VoiceInfo {
    pub id: String,
    pub name: String,
    pub tag: String,
    pub lang: String,
}

pub fn voices() -> Vec<VoiceInfo> {
    const LIST: &[(&str, &str, &str)] = &[
        ("zh-CN-XiaoxiaoNeural", "晓晓", "女 · 温柔"),
        ("zh-CN-XiaoyiNeural", "晓伊", "女 · 活泼"),
        ("zh-CN-YunxiNeural", "云希", "男 · 年轻"),
        ("zh-CN-YunjianNeural", "云健", "男 · 沉稳"),
        ("zh-CN-YunyangNeural", "云扬", "男 · 播报"),
        ("zh-CN-XiaochenNeural", "晓辰", "女 · 自然"),
        ("zh-CN-XiaohanNeural", "晓涵", "女 · 温暖"),
        ("zh-CN-YunfengNeural", "云枫", "男 · 磁性"),
    ];
    LIST.iter()
        .map(|(id, name, tag)| VoiceInfo {
            id: (*id).into(),
            name: (*name).into(),
            tag: (*tag).into(),
            lang: "zh-CN".into(),
        })
        .collect()
}

fn client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(3))
        .timeout(SPEAK_TIMEOUT)
        .build()
        .map_err(|e| format!("语音客户端创建失败：{e}"))
}

fn base_url() -> String {
    format!("http://{HOST}:{PORT}")
}

async fn healthy(client: &reqwest::Client) -> bool {
    let Ok(response) = client
        .get(format!("{}/health", base_url()))
        .timeout(Duration::from_secs(2))
        .send()
        .await
    else {
        return false;
    };
    if !response.status().is_success() {
        return false;
    }
    response
        .json::<serde_json::Value>()
        .await
        .ok()
        .and_then(|value| {
            value
                .get("app")
                .and_then(|v| v.as_str())
                .map(|s| s == "deskling-voice")
        })
        .unwrap_or(false)
}

fn script_path(app: &AppHandle) -> Result<PathBuf, String> {
    // 开发：仓库根目录的 voice/server.mjs；发行：安装目录里的 voice/server.mjs。
    let dev = Path::new(env!("CARGO_MANIFEST_DIR")).join("../voice/server.mjs");
    #[cfg(debug_assertions)]
    if dev.is_file() {
        return Ok(dev.clone());
    }
    let resource = app
        .path()
        .resource_dir()
        .map_err(|e| format!("无法定位资源目录：{e}"))?
        .join("voice/server.mjs");
    if resource.is_file() {
        return Ok(crate::runtime::normalize(resource));
    }
    #[cfg(not(debug_assertions))]
    if dev.is_file() {
        return Ok(dev);
    }
    Err("找不到 voice/server.mjs（语音功能未安装）".into())
}

fn spawn_server(app: &AppHandle) -> Result<Child, String> {
    let script = script_path(app)?;
    let node = crate::runtime::node_binary(app)
        .or_else(crate::runtime::system_node)
        .unwrap_or_else(|| PathBuf::from("node"));
    let mut command = Command::new(node);
    command
        .arg(&script)
        .env("VOICE_PORT", PORT.to_string())
        .env("VOICE_HOST", HOST)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // CREATE_NO_WINDOW：不要给 sidecar 闪一个黑框。
        command.creation_flags(0x0800_0000);
    }
    command
        .spawn()
        .map_err(|e| format!("启动语音 sidecar 失败（需要 Node 运行时，首次启动会自动下载）：{e}"))
}

async fn ensure_started(app: &AppHandle, state: &VoiceState) -> Result<reqwest::Client, String> {
    let _guard = state.start_lock.lock().await;
    let client = client()?;
    if healthy(&client).await {
        return Ok(client);
    }

    // 已有子进程但还没就绪：给它一点时间；已经退出的子进程清掉重拉。
    let mut waiting = false;
    if let Ok(mut guard) = state.child.lock() {
        if let Some(child) = guard.as_mut() {
            match child.try_wait() {
                Ok(Some(_)) => {
                    *guard = None;
                }
                Ok(None) => waiting = true,
                Err(_) => {
                    *guard = None;
                }
            }
        }
    }
    if waiting {
        if wait_healthy(&client, HEALTH_TIMEOUT).await {
            return Ok(client);
        }
        set_error(state, Some("语音 sidecar 启动超时".into()));
        return Err("语音 sidecar 启动超时".into());
    }

    let child = spawn_server(app)?;
    if let Ok(mut guard) = state.child.lock() {
        *guard = Some(child);
    }
    if wait_healthy(&client, HEALTH_TIMEOUT).await {
        set_error(state, None);
        Ok(client)
    } else {
        set_error(state, Some("语音 sidecar 启动超时".into()));
        Err("语音 sidecar 启动超时".into())
    }
}

async fn wait_healthy(client: &reqwest::Client, timeout: Duration) -> bool {
    let started = Instant::now();
    while started.elapsed() < timeout {
        if healthy(client).await {
            return true;
        }
        tokio::time::sleep(Duration::from_millis(200)).await;
    }
    false
}

fn set_error(state: &VoiceState, error: Option<String>) {
    if let Ok(mut guard) = state.last_error.lock() {
        *guard = error;
    }
}

fn cache_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = crate::ai::data_dir(app)?.join("voice-cache");
    std::fs::create_dir_all(&dir).map_err(|e| format!("创建语音缓存目录失败：{e}"))?;
    Ok(dir)
}

fn cache_key(voice: &str, rate: &str, text: &str) -> String {
    let mut hasher = DefaultHasher::new();
    voice.hash(&mut hasher);
    rate.hash(&mut hasher);
    text.hash(&mut hasher);
    format!("{:016x}", hasher.finish())
}

fn prune_cache(dir: &Path) {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    let mut files: Vec<(PathBuf, u64, std::time::SystemTime)> = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        if path.extension().and_then(|e| e.to_str()) != Some("mp3") {
            continue;
        }
        if let Ok(meta) = entry.metadata() {
            let modified = meta.modified().unwrap_or(std::time::UNIX_EPOCH);
            files.push((path, meta.len(), modified));
        }
    }
    let mut total: u64 = files.iter().map(|(_, size, _)| *size).sum();
    let mut count = files.len();
    if total <= CACHE_MAX_BYTES && count <= CACHE_MAX_FILES {
        return;
    }
    files.sort_by_key(|(_, _, modified)| *modified);
    for (path, size, _) in files {
        if total <= CACHE_MAX_BYTES && count <= CACHE_MAX_FILES {
            break;
        }
        if std::fs::remove_file(&path).is_ok() {
            total = total.saturating_sub(size);
            count = count.saturating_sub(1);
        }
    }
}

#[tauri::command]
pub async fn voice_status(state: State<'_, VoiceState>) -> Result<VoiceStatus, String> {
    let client = client()?;
    let running = state
        .child
        .lock()
        .map(|mut guard| {
            guard
                .as_mut()
                .and_then(|child| child.try_wait().ok().map(|status| status.is_none()))
                .unwrap_or(false)
        })
        .unwrap_or(false);
    let ready = healthy(&client).await;
    Ok(VoiceStatus {
        running: running || ready,
        ready,
        port: PORT,
        error: state.last_error.lock().ok().and_then(|guard| guard.clone()),
    })
}

#[tauri::command]
pub async fn voice_start(
    app: AppHandle,
    state: State<'_, VoiceState>,
) -> Result<VoiceStatus, String> {
    let _ = ensure_started(&app, &state).await;
    voice_status(state).await
}

#[tauri::command]
pub fn voice_stop(state: State<'_, VoiceState>) -> VoiceStatus {
    stop_child(&state);
    VoiceStatus {
        running: false,
        ready: false,
        port: PORT,
        error: None,
    }
}

fn stop_child(state: &VoiceState) {
    if let Ok(mut guard) = state.child.lock() {
        if let Some(mut child) = guard.take() {
            #[cfg(windows)]
            let pid = child.id();
            #[cfg(windows)]
            {
                use std::os::windows::process::CommandExt;
                let _ = Command::new("taskkill")
                    .args(["/pid", &pid.to_string(), "/t", "/f"])
                    .creation_flags(0x0800_0000)
                    .stdout(Stdio::null())
                    .stderr(Stdio::null())
                    .status();
            }
            #[cfg(not(windows))]
            {
                let _ = child.kill();
            }
            let _ = child.wait();
        }
    }
}

pub fn shutdown(state: &VoiceState) {
    stop_child(state);
}

fn normalize_rate(rate: Option<f64>) -> String {
    let value = rate.unwrap_or(0.0).clamp(-50.0, 100.0);
    let rounded = value.round() as i64;
    format!("{}{}%", if rounded >= 0 { "+" } else { "" }, rounded)
}

#[derive(Deserialize)]
struct SpeakResponseError {
    #[allow(dead_code)]
    error: Option<String>,
}

#[tauri::command]
pub async fn voice_speak(
    app: AppHandle,
    state: State<'_, VoiceState>,
    text: String,
    voice: String,
    rate: Option<f64>,
) -> Result<VoiceAudio, String> {
    let text = text.trim().to_string();
    if text.is_empty() {
        return Err("没有要朗读的文字".into());
    }
    if text.chars().count() > 1200 {
        return Err("单句太长（最多 1200 字）".into());
    }
    let voice = if voice.trim().is_empty() {
        "zh-CN-XiaoyiNeural".to_string()
    } else {
        voice.trim().to_string()
    };
    if !voices().iter().any(|item| item.id == voice) {
        return Err(format!("未知音色：{voice}"));
    }
    let rate = normalize_rate(rate);
    let key = cache_key(&voice, &rate, &text);
    let dir = cache_dir(&app)?;
    let file = dir.join(format!("{key}.mp3"));
    if let Ok(bytes) = std::fs::read(&file) {
        if !bytes.is_empty() {
            return Ok(VoiceAudio {
                data_url: format!("data:audio/mpeg;base64,{}", STANDARD.encode(&bytes)),
                cached: true,
                bytes: bytes.len(),
            });
        }
    }

    let client = ensure_started(&app, &state).await?;
    let response = client
        .post(format!("{}/speak", base_url()))
        .json(&serde_json::json!({
            "text": text,
            "voice": voice,
            "rate": rate,
        }))
        .send()
        .await
        .map_err(|e| {
            let message = format!("语音合成失败：{e}");
            set_error(&state, Some(message.clone()));
            message
        })?;
    let status = response.status();
    if !status.is_success() {
        let body = response.json::<SpeakResponseError>().await.ok();
        let detail = body
            .and_then(|body| body.error)
            .unwrap_or_else(|| status.to_string());
        let message = format!("语音合成失败：{detail}");
        set_error(&state, Some(message.clone()));
        return Err(message);
    }
    let bytes = response
        .bytes()
        .await
        .map_err(|e| format!("读取语音数据失败：{e}"))?;
    if bytes.is_empty() {
        return Err("语音服务返回了空音频".into());
    }
    let temp = file.with_extension("mp3.part");
    std::fs::write(&temp, &bytes).map_err(|e| format!("写语音缓存失败：{e}"))?;
    std::fs::rename(&temp, &file).map_err(|e| format!("写语音缓存失败：{e}"))?;
    prune_cache(&dir);
    set_error(&state, None);
    Ok(VoiceAudio {
        data_url: format!("data:audio/mpeg;base64,{}", STANDARD.encode(&bytes)),
        cached: false,
        bytes: bytes.len(),
    })
}

#[tauri::command]
pub fn voice_voices() -> Vec<VoiceInfo> {
    voices()
}
