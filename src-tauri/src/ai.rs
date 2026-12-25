//! AI chat: OpenAI-compatible streaming client, Windows Credential Manager key,
//! and local chat history. The frontend owns persona/prompt; Rust owns secrets and HTTP.

use std::collections::{BTreeMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use base64::{engine::general_purpose::STANDARD, Engine as _};
use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager};

const KEYRING_SERVICE: &str = "whoosh-rocket.pet-ai";

#[derive(Clone, Serialize, Deserialize)]
pub struct AiSettings {
    pub base_url: String,
    pub model: String,
    pub temperature: f32,
}

impl Default for AiSettings {
    fn default() -> Self {
        // Deskling 自带 FreeLLMAPI sidecar；没有配置文件时默认用它（Key 自动读取）。
        Self {
            base_url: "http://127.0.0.1:3001/v1".into(),
            model: "auto".into(),
            temperature: 0.8,
        }
    }
}

#[derive(Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct TokenUsage {
    pub prompt_tokens: u32,
    pub completion_tokens: u32,
    pub total_tokens: u32,
    /// 服务端没有返回 usage 时按字数估算。
    #[serde(default)]
    pub estimated: bool,
}

impl TokenUsage {
    fn estimated(prompt: u32, completion: u32) -> Self {
        Self {
            prompt_tokens: prompt,
            completion_tokens: completion,
            total_tokens: prompt.saturating_add(completion),
            estimated: true,
        }
    }

    #[allow(dead_code)]
    fn merge(&mut self, other: &TokenUsage) {
        self.prompt_tokens = self.prompt_tokens.saturating_add(other.prompt_tokens);
        self.completion_tokens = self
            .completion_tokens
            .saturating_add(other.completion_tokens);
        self.total_tokens = self.total_tokens.saturating_add(other.total_tokens);
        self.estimated = self.estimated || other.estimated;
    }
}

#[derive(Clone, Serialize, Deserialize)]
pub struct ChatMessage {
    pub role: String,
    pub content: String,
    pub ts: i64,
    /// 相对应用数据目录的图片路径，形如 `images/<ts>-<i>.png`。
    #[serde(default)]
    pub images: Vec<String>,
    /// 助手消息的 token 用量；用户消息通常没有。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub usage: Option<TokenUsage>,
}

#[derive(Clone, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum AiEvent {
    Delta {
        text: String,
    },
    Done {
        text: String,
    },
    Error {
        message: String,
    },
    /// 工具调用轨迹：state = call/done，detail 是参数或结果摘要。
    Tool {
        name: String,
        state: String,
        detail: String,
    },
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatResult {
    pub text: String,
    pub history: Vec<ChatMessage>,
    pub cancelled: bool,
    pub usage: TokenUsage,
    pub todos_changed: bool,
}

fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

fn estimate_tokens(text: &str) -> u32 {
    let mut cjk = 0u64;
    let mut other = 0u64;
    for c in text.chars() {
        let code = c as u32;
        if (0x3400..=0x4DBF).contains(&code)
            || (0x4E00..=0x9FFF).contains(&code)
            || (0xF900..=0xFAFF).contains(&code)
            || (0x3000..=0x303F).contains(&code)
            || (0xFF00..=0xFFEF).contains(&code)
        {
            cjk += 1;
        } else {
            other += 1;
        }
    }
    (cjk as f64 + other as f64 / 4.0).ceil() as u32
}

fn usage_from_value(value: &serde_json::Value) -> Option<TokenUsage> {
    let prompt = value
        .get("prompt_tokens")
        .and_then(|v| v.as_u64())
        .unwrap_or(0) as u32;
    let completion = value
        .get("completion_tokens")
        .and_then(|v| v.as_u64())
        .unwrap_or(0) as u32;
    let total = value
        .get("total_tokens")
        .and_then(|v| v.as_u64())
        .unwrap_or(0) as u32;
    if prompt == 0 && completion == 0 && total == 0 {
        return None;
    }
    Some(TokenUsage {
        prompt_tokens: prompt,
        completion_tokens: completion,
        total_tokens: if total > 0 {
            total
        } else {
            prompt.saturating_add(completion)
        },
        estimated: false,
    })
}

pub(crate) fn data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("无法定位应用数据目录：{e}"))?;
    std::fs::create_dir_all(&dir).map_err(|e| format!("创建数据目录失败：{e}"))?;
    Ok(dir)
}

fn settings_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(data_dir(app)?.join("ai-settings.json"))
}

fn safe_history_pack(pack: &str) -> String {
    let pack = pack.trim();
    if !pack.is_empty()
        && pack.len() <= 64
        && pack
            .chars()
            .all(|ch| ch.is_ascii_alphanumeric() || ch == '_' || ch == '-')
    {
        pack.to_string()
    } else {
        "lulu".to_string()
    }
}

fn history_path(app: &AppHandle, pack: &str) -> Result<PathBuf, String> {
    Ok(data_dir(app)?.join(format!("chat-{}.json", safe_history_pack(pack))))
}

fn legacy_history_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(data_dir(app)?.join("chat.json"))
}

/// 所有聊天历史文件（含旧的 chat.json），用于跨宠物保留图片。
fn history_files(app: &AppHandle) -> Vec<PathBuf> {
    let Ok(dir) = data_dir(app) else {
        return Vec::new();
    };
    let Ok(entries) = std::fs::read_dir(dir) else {
        return Vec::new();
    };
    entries
        .flatten()
        .filter(|entry| {
            let name = entry.file_name();
            let name = name.to_string_lossy();
            name.starts_with("chat") && name.ends_with(".json")
        })
        .map(|entry| entry.path())
        .collect()
}

fn read_history_file(path: &Path) -> Option<Vec<ChatMessage>> {
    std::fs::read_to_string(path)
        .ok()
        .and_then(|text| serde_json::from_str(&text).ok())
}

fn images_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = data_dir(app)?.join("images");
    std::fs::create_dir_all(&dir).map_err(|e| format!("创建图片目录失败：{e}"))?;
    Ok(dir)
}

fn save_image(app: &AppHandle, data_url: &str, ts: i64, index: usize) -> Result<String, String> {
    let (meta, encoded) = data_url
        .split_once(";base64,")
        .ok_or("图片不是 base64 data URL")?;
    let subtype = meta
        .strip_prefix("data:image/")
        .ok_or("图片不是 data:image/*")?;
    let ext = match subtype.to_ascii_lowercase().as_str() {
        "jpeg" | "jpg" => "jpg",
        "png" => "png",
        "webp" => "webp",
        "gif" => "gif",
        _ => "png",
    };
    let bytes = STANDARD
        .decode(encoded)
        .map_err(|e| format!("图片解码失败：{e}"))?;
    let name = format!("{ts}-{index}.{ext}");
    std::fs::write(images_dir(app)?.join(&name), bytes)
        .map_err(|e| format!("保存图片失败：{e}"))?;
    Ok(format!("images/{name}"))
}

/// 读历史图片，返回 data URL 给前端缩略图。只允许文件名字符，拒绝路径逃逸。
pub fn read_image(app: &AppHandle, name: &str) -> Result<String, String> {
    let file = name.strip_prefix("images/").unwrap_or(name);
    if file.is_empty() || file.contains('/') || file.contains('\\') || file.contains("..") {
        return Err("非法图片名".into());
    }
    let path = data_dir(app)?.join("images").join(file);
    let bytes = std::fs::read(&path).map_err(|e| format!("读取图片失败：{e}"))?;
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("png")
        .to_ascii_lowercase();
    let mime = match ext.as_str() {
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "gif" => "image/gif",
        _ => "image/png",
    };
    Ok(format!("data:{mime};base64,{}", STANDARD.encode(bytes)))
}

pub fn load_settings(app: &AppHandle) -> AiSettings {
    let Ok(path) = settings_path(app) else {
        return AiSettings::default();
    };
    std::fs::read_to_string(path)
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

pub fn save_settings(app: &AppHandle, settings: &AiSettings) -> Result<(), String> {
    let path = settings_path(app)?;
    let mut settings = settings.clone();
    settings.base_url = normalized_base(&settings.base_url)?;
    if settings.model.trim().is_empty() {
        return Err("请填写模型名称".into());
    }
    let text = serde_json::to_string_pretty(&settings).map_err(|e| e.to_string())?;
    let temp = path.with_extension("json.tmp");
    std::fs::write(&temp, text)
        .and_then(|_| std::fs::rename(&temp, path))
        .map_err(|e| format!("保存 AI 设置失败：{e}"))
}

pub fn load_history(app: &AppHandle, pack: &str) -> Vec<ChatMessage> {
    let safe = safe_history_pack(pack);
    if let Ok(path) = history_path(app, &safe) {
        if let Some(history) = read_history_file(&path) {
            return history;
        }
    }
    // 旧版本只有一份 chat.json，首次按宠物读 Lulu 时迁移过来。
    if safe == "lulu" {
        if let Ok(path) = legacy_history_path(app) {
            if let Some(history) = read_history_file(&path) {
                return history;
            }
        }
    }
    Vec::new()
}

fn save_history(app: &AppHandle, pack: &str, history: &[ChatMessage]) -> Result<(), String> {
    let safe = safe_history_pack(pack);
    let path = history_path(app, &safe)?;
    let text = serde_json::to_string_pretty(history).map_err(|e| e.to_string())?;
    std::fs::write(path, text).map_err(|e| format!("保存聊天记录失败：{e}"))?;
    if safe == "lulu" {
        if let Ok(legacy) = legacy_history_path(app) {
            let _ = std::fs::remove_file(legacy);
        }
    }
    Ok(())
}

/// 历史窗口删除/清轮后落盘；图片清理与保存一起做，避免留下孤儿文件。
pub fn save_history_public(
    app: &AppHandle,
    pack: &str,
    history: &[ChatMessage],
) -> Result<(), String> {
    save_history(app, pack, history)
}

pub fn prune_images_public(app: &AppHandle) {
    prune_all_images(app);
}

pub fn clear_history(app: &AppHandle, pack: &str) -> Result<(), String> {
    let safe = safe_history_pack(pack);
    save_history(app, &safe, &[])?;
    if safe == "lulu" {
        if let Ok(legacy) = legacy_history_path(app) {
            let _ = std::fs::remove_file(legacy);
        }
    }
    prune_all_images(app);
    Ok(())
}

/// 设置页的「清空全部聊天记录」：删除所有宠物历史和图片。
pub fn clear_all_histories(app: &AppHandle) -> Result<(), String> {
    for path in history_files(app) {
        let _ = std::fs::remove_file(path);
    }
    prune_all_images(app);
    Ok(())
}

/// 删除没有被任何宠物历史引用的图片文件。
fn prune_all_images(app: &AppHandle) {
    let mut keep: HashSet<String> = HashSet::new();
    for path in history_files(app) {
        if let Some(history) = read_history_file(&path) {
            for message in history {
                keep.extend(message.images.iter().cloned());
            }
        }
    }
    let Ok(dir) = images_dir(app) else {
        return;
    };
    let Ok(entries) = std::fs::read_dir(&dir) else {
        return;
    };
    for entry in entries.flatten() {
        let file_name = entry.file_name();
        let Some(name) = file_name.to_str() else {
            continue;
        };
        let relative = format!("images/{name}");
        if !keep.contains(&relative) {
            let _ = std::fs::remove_file(entry.path());
        }
    }
}

pub fn normalized_base(raw: &str) -> Result<String, String> {
    let url = reqwest::Url::parse(raw.trim()).map_err(|_| "模型地址无效")?;
    if !matches!(url.scheme(), "https" | "http")
        || url.host_str().is_none()
        || !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
    {
        return Err("请填写不含凭据、查询参数和片段的 HTTP(S) 模型地址".into());
    }
    Ok(url.as_str().trim_end_matches('/').to_owned())
}
fn credential_id(url: &str) -> Result<String, String> {
    use sha2::{Digest, Sha256};
    Ok(format!(
        "{:x}",
        Sha256::digest(normalized_base(url)?.as_bytes())
    ))
}
fn key_entry(url: &str) -> Result<keyring::Entry, String> {
    keyring::Entry::new(KEYRING_SERVICE, &credential_id(url)?)
        .map_err(|_| "系统凭据存储不可用".into())
}

fn get_api_key(url: &str) -> Option<String> {
    key_entry(url).ok()?.get_password().ok()
}

pub fn set_api_key(url: &str, key: &str) -> Result<(), String> {
    if is_freellmapi_base(url) {
        return Err("内置路由器自行管理凭据，无需设置 Key".into());
    }
    let entry = key_entry(url)?;
    if key.trim().is_empty() {
        match entry.delete_credential() {
            Ok(()) => Ok(()),
            Err(keyring::Error::NoEntry) => Ok(()),
            Err(e) => Err(format!("删除 API Key 失败：{e}")),
        }
    } else {
        entry
            .set_password(key.trim())
            .map_err(|e| format!("保存 API Key 失败：{e}"))
    }
}

pub fn has_api_key(url: &str) -> bool {
    get_api_key(url).is_some()
}

fn is_local(url: &str) -> bool {
    reqwest::Url::parse(url)
        .is_ok_and(|url| matches!(url.host_str(), Some("127.0.0.1" | "localhost" | "[::1]")))
}

/// 是否是内置 FreeLLMAPI 的地址：这种情况下 Key 从 sidecar 的 SQLite 读，不要求用户填。
pub fn is_freellmapi_base(url: &str) -> bool {
    normalized_base(url).is_ok_and(|base| {
        matches!(
            base.as_str(),
            "http://127.0.0.1:3001/v1" | "http://localhost:3001/v1" | "http://[::1]:3001/v1"
        )
    })
}

fn client_for(base: &str) -> reqwest::ClientBuilder {
    let builder = reqwest::Client::builder().redirect(reqwest::redirect::Policy::none());
    if is_local(base) {
        builder.no_proxy()
    } else {
        builder
    }
}

fn checked_settings(app: &AppHandle) -> Result<AiSettings, String> {
    let mut settings = load_settings(app);
    settings.base_url = normalized_base(&settings.base_url)?;
    Ok(settings)
}

/// 内置地址优先用 sidecar 的统一 Key；其他地址仍走凭据管理器。
fn resolve_key(settings: &AiSettings, embedded_key: Option<String>) -> Option<String> {
    if is_freellmapi_base(&settings.base_url) {
        embedded_key
    } else {
        get_api_key(&settings.base_url)
    }
}

fn missing_key_message(settings: &AiSettings) -> String {
    if is_freellmapi_base(&settings.base_url) {
        "内置 FreeLLMAPI 还没就绪，请稍等几秒再试。".to_string()
    } else {
        "还没有设置 API Key。点聊天面板右上角的齿轮填一个。".to_string()
    }
}

/// 测试连接：拉模型列表并报数量。
pub async fn test(app: &AppHandle, embedded_key: Option<String>) -> Result<String, String> {
    let models = list_models(app, embedded_key).await?;
    Ok(format!("连接成功，{} 个模型可用", models.len()))
}

/// GET {base}/models，返回模型 id 列表。
pub async fn list_models(
    app: &AppHandle,
    embedded_key: Option<String>,
) -> Result<Vec<String>, String> {
    let settings = checked_settings(app)?;
    let key = resolve_key(&settings, embedded_key);
    if key.is_none() && is_freellmapi_base(&settings.base_url) {
        return Err(missing_key_message(&settings));
    }
    if key.is_none() && !is_local(&settings.base_url) {
        return Err("还没有设置 API Key。".into());
    }
    let url = format!("{}/models", settings.base_url.trim_end_matches('/'));
    let client = client_for(&settings.base_url)
        .connect_timeout(Duration::from_secs(5))
        .timeout(Duration::from_secs(10))
        .build()
        .map_err(|e| format!("HTTP 客户端创建失败：{e}"))?;
    let mut request = client.get(&url);
    if let Some(key) = key.as_ref() {
        request = request.bearer_auth(key);
    }
    let response = request.send().await.map_err(|e| format!("连接失败：{e}"))?;
    let status = response.status();
    if !status.is_success() {
        return Err(format!("模型列表请求失败，HTTP {status}"));
    }
    let value: serde_json::Value = response
        .json()
        .await
        .map_err(|e| format!("解析模型列表失败：{e}"))?;
    let models = value["data"]
        .as_array()
        .map(|items| {
            items
                .iter()
                .filter_map(|item| item["id"].as_str().map(|id| id.to_string()))
                .collect()
        })
        .unwrap_or_default();
    Ok(models)
}

/// AI 碎碎念：一次短请求，不进聊天历史、不流式；失败由前端回落到配置台词。
pub async fn mutter(
    app: &AppHandle,
    system: String,
    context: String,
    embedded_key: Option<String>,
) -> Result<String, String> {
    let settings = checked_settings(app)?;
    let key = resolve_key(&settings, embedded_key);
    if key.is_none() && is_freellmapi_base(&settings.base_url) {
        return Err(missing_key_message(&settings));
    }
    if key.is_none() && !is_local(&settings.base_url) {
        return Err("还没有设置 API Key。".into());
    }
    let body = serde_json::json!({
        "model": &settings.model,
        "messages": [
            { "role": "system", "content": &system },
            { "role": "user", "content": format!(
                "{context}\n请只说一句碎片化的碎碎念，像宠物自言自语，不超过 30 个汉字；不要解释、不要引号、不要动作/表情标记。"
            ) }
        ],
        "stream": false,
        "temperature": 0.95,
        "max_tokens": 80,
    });
    let url = format!(
        "{}/chat/completions",
        settings.base_url.trim_end_matches('/')
    );
    let client = client_for(&settings.base_url)
        .connect_timeout(Duration::from_secs(8))
        .timeout(Duration::from_secs(30))
        .build()
        .map_err(|e| format!("HTTP 客户端创建失败：{e}"))?;
    let mut request = client.post(&url).json(&body);
    if let Some(key) = key.as_ref() {
        request = request.bearer_auth(key);
    }
    let response = request
        .send()
        .await
        .map_err(|e| format!("碎碎念请求失败：{e}"))?;
    if !response.status().is_success() {
        let status = response.status();
        return Err(format!("模型请求失败，HTTP {status}"));
    }
    let value: serde_json::Value = response
        .json()
        .await
        .map_err(|e| format!("解析碎碎念失败：{e}"))?;
    let text = value["choices"][0]["message"]["content"]
        .as_str()
        .unwrap_or("")
        .trim()
        .to_string();
    if text.is_empty() {
        return Err("AI 没有返回碎碎念".into());
    }
    let clean = sanitize_mutter(&text).ok_or_else(|| "AI 碎碎念格式不合适".to_string())?;
    Ok(clean)
}

/// 小模型偶尔会把提示词复述出来；只接受带中文、没有明显英文指令痕迹的短句。
fn sanitize_mutter(text: &str) -> Option<String> {
    let trimmed = text
        .trim()
        .trim_matches(['"', '\'', '“', '”', '‘', '’', '「', '」', '『', '』'])
        .trim();
    if trimmed.is_empty() {
        return None;
    }
    let total = trimmed.chars().count();
    if total > 60 {
        return None;
    }
    let cjk = trimmed
        .chars()
        .filter(|c| {
            let code = *c as u32;
            (0x3400..=0x4DBF).contains(&code) || (0x4E00..=0x9FFF).contains(&code)
        })
        .count();
    if cjk == 0 {
        return None;
    }
    let ascii_letters = trimmed.chars().filter(|c| c.is_ascii_alphabetic()).count();
    if ascii_letters > cjk.saturating_mul(2) + 6 {
        return None;
    }
    let lower = trimmed.to_lowercase();
    for marker in [
        "sentence",
        "mutter",
        "character",
        "instruction",
        "output",
        "respond",
        "chinese",
        "no quotes",
        "explanation",
        "assistant",
    ] {
        if lower.contains(marker) {
            return None;
        }
    }
    Some(trimmed.chars().take(60).collect())
}

#[derive(Default, Clone)]
struct ToolCallAccum {
    id: String,
    name: String,
    arguments: String,
}

struct RoundResult {
    text: String,
    tool_calls: Vec<ToolCallAccum>,
    usage: Option<TokenUsage>,
    cancelled: bool,
}

/// 跑一轮流式请求：文本边收边发，工具调用分片累积。
async fn stream_round(
    client: &reqwest::Client,
    url: &str,
    key: Option<&str>,
    body: &serde_json::Value,
    on_event: &Channel<AiEvent>,
    cancel: &Arc<AtomicBool>,
) -> Result<RoundResult, String> {
    let mut request = client.post(url).json(body);
    if let Some(key) = key {
        request = request.bearer_auth(key);
    }
    let response = request
        .send()
        .await
        .map_err(|e| format!("AI 请求失败：{e}"))?;
    if !response.status().is_success() {
        let status = response.status();
        return Err(format!("模型请求失败，HTTP {status}"));
    }

    let mut stream = response.bytes_stream();
    let mut buffer = String::new();
    let mut text = String::new();
    let mut tool_calls: BTreeMap<usize, ToolCallAccum> = BTreeMap::new();
    let mut usage: Option<TokenUsage> = None;
    let mut cancelled = false;
    let mut finished = false;

    loop {
        if cancel.load(Ordering::Relaxed) {
            cancelled = true;
            break;
        }
        match tokio::time::timeout(Duration::from_millis(200), stream.next()).await {
            Ok(Some(chunk)) => {
                let chunk = chunk.map_err(|e| format!("读取 AI 流失败：{e}"))?;
                buffer.push_str(&String::from_utf8_lossy(&chunk));
                while let Some(pos) = buffer.find('\n') {
                    let line = buffer[..pos].trim_end_matches('\r').to_string();
                    buffer.drain(..=pos);
                    let Some(data) = line.strip_prefix("data:") else {
                        continue;
                    };
                    let data = data.trim();
                    if data.is_empty() {
                        continue;
                    }
                    if data == "[DONE]" {
                        finished = true;
                        break;
                    }
                    let Ok(value) = serde_json::from_str::<serde_json::Value>(data) else {
                        continue;
                    };
                    if let Some(next) = usage_from_value(&value["usage"]) {
                        usage = Some(next);
                    }
                    let Some(choice) = value["choices"].get(0) else {
                        continue;
                    };
                    if let Some(parts) = choice["delta"]["tool_calls"].as_array() {
                        for part in parts {
                            let index = part["index"].as_u64().unwrap_or(0) as usize;
                            let entry = tool_calls.entry(index).or_default();
                            if let Some(id) = part["id"].as_str() {
                                if !id.is_empty() {
                                    entry.id = id.to_string();
                                }
                            }
                            if let Some(name) = part["function"]["name"].as_str() {
                                if !name.is_empty() {
                                    entry.name.push_str(name);
                                }
                            }
                            if let Some(arguments) = part["function"]["arguments"].as_str() {
                                entry.arguments.push_str(arguments);
                            } else if let Some(arguments) =
                                part["function"]["arguments"].as_object()
                            {
                                entry.arguments.push_str(
                                    &serde_json::Value::Object(arguments.clone()).to_string(),
                                );
                            }
                        }
                    }
                    // 少数兼容实现不发分片，直接给完整 message.tool_calls。
                    if let Some(parts) = choice["message"]["tool_calls"].as_array() {
                        for (index, part) in parts.iter().enumerate() {
                            let entry = tool_calls.entry(index).or_default();
                            if let Some(id) = part["id"].as_str() {
                                entry.id = id.to_string();
                            }
                            if let Some(name) = part["function"]["name"].as_str() {
                                entry.name = name.to_string();
                            }
                            if let Some(arguments) = part["function"]["arguments"].as_str() {
                                entry.arguments = arguments.to_string();
                            }
                        }
                    }
                    let delta = choice["delta"]["content"]
                        .as_str()
                        .or_else(|| choice["message"]["content"].as_str());
                    if let Some(delta) = delta {
                        if !delta.is_empty() {
                            text.push_str(delta);
                            let _ = on_event.send(AiEvent::Delta {
                                text: delta.to_string(),
                            });
                        }
                    }
                }
            }
            Ok(None) => break,
            Err(_) => continue,
        }
        if finished {
            break;
        }
    }

    Ok(RoundResult {
        text,
        tool_calls: tool_calls.into_values().collect(),
        usage,
        cancelled,
    })
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatRequest {
    pack: String,
    message: String,
    system: String,
    memory_rounds: usize,
    images: Vec<String>,
    history_images: bool,
    max_history_images: usize,
    tools_enabled: bool,
}

/// 流式对话通过 Channel 返回增量，取消时保留已经接收的部分。
pub async fn chat(
    app: &AppHandle,
    request: ChatRequest,
    on_event: Channel<AiEvent>,
    embedded_key: Option<String>,
    cancel: Arc<AtomicBool>,
) -> Result<ChatResult, String> {
    let ChatRequest {
        pack,
        message,
        system,
        memory_rounds,
        images,
        history_images,
        max_history_images,
        tools_enabled,
    } = request;
    let pack = pack.as_str();
    cancel.store(false, Ordering::Relaxed);
    if images.len() > 4 {
        return Err("一次最多 4 张图片".into());
    }
    let mut total = 0;
    for image in &images {
        if !image.starts_with("data:image/") {
            return Err("图片格式不对（只接受 data:image/*）".into());
        }
        total += image.len();
    }
    if total > 12 * 1024 * 1024 {
        return Err("图片总量太大（base64 上限约 12MB）".into());
    }
    let settings = checked_settings(app)?;
    let key = resolve_key(&settings, embedded_key);
    if key.is_none() && is_freellmapi_base(&settings.base_url) {
        let message = missing_key_message(&settings);
        let _ = on_event.send(AiEvent::Error {
            message: message.clone(),
        });
        return Err(message);
    }
    if key.is_none() && !is_local(&settings.base_url) {
        let message = "还没有设置 API Key。点聊天面板右上角的齿轮填一个。".to_string();
        let _ = on_event.send(AiEvent::Error {
            message: message.clone(),
        });
        return Err(message);
    }

    let mut history = load_history(app, pack);
    let mut messages = vec![serde_json::json!({
        "role": "system",
        "content": &system,
    })];
    let keep = memory_rounds.max(1) * 2;
    let start = history.len().saturating_sub(keep);

    // 后续轮次带历史图片：只取最近几条带图的用户消息，且受张数预算限制。
    let mut image_slots = if history_images {
        max_history_images.min(8)
    } else {
        0
    };
    let mut with_images = HashSet::new();
    if image_slots > 0 {
        for index in (start..history.len()).rev() {
            if history[index].role == "user" && !history[index].images.is_empty() {
                with_images.insert(index);
                image_slots = image_slots.saturating_sub(history[index].images.len().max(1));
                if image_slots == 0 {
                    break;
                }
            }
        }
    }

    let mut prompt_chars = String::new();
    prompt_chars.push_str(&system);
    prompt_chars.push_str(&message);
    let mut history_image_tokens = 0u32;
    for (index, item) in history.iter().enumerate().skip(start) {
        prompt_chars.push_str(&item.content);
        let mut content = serde_json::json!(&item.content);
        if with_images.contains(&index) {
            let mut parts = vec![serde_json::json!({ "type": "text", "text": &item.content })];
            for name in &item.images {
                if let Ok(url) = read_image(app, name) {
                    if url.len() <= 4 * 1024 * 1024 {
                        parts.push(serde_json::json!({
                            "type": "image_url",
                            "image_url": { "url": url }
                        }));
                        history_image_tokens = history_image_tokens.saturating_add(85);
                    }
                }
            }
            if parts.len() > 1 {
                content = serde_json::Value::Array(parts);
            }
        }
        messages.push(serde_json::json!({
            "role": &item.role,
            "content": content,
        }));
    }

    let user_content = if images.is_empty() {
        serde_json::json!(&message)
    } else {
        let mut parts = vec![serde_json::json!({ "type": "text", "text": &message })];
        for image in &images {
            parts.push(serde_json::json!({
                "type": "image_url",
                "image_url": { "url": image }
            }));
        }
        serde_json::Value::Array(parts)
    };
    messages.push(serde_json::json!({
        "role": "user",
        "content": user_content,
    }));
    let prompt_estimate = estimate_tokens(&prompt_chars)
        .saturating_add(history_image_tokens)
        .saturating_add((images.len() as u32).saturating_mul(85));

    let url = format!(
        "{}/chat/completions",
        settings.base_url.trim_end_matches('/')
    );
    let client = client_for(&settings.base_url)
        .connect_timeout(Duration::from_secs(10))
        .timeout(Duration::from_secs(120))
        .build()
        .map_err(|e| format!("HTTP 客户端创建失败：{e}"))?;

    let mut tools_active = tools_enabled;
    let mut retried_without_tools = false;
    let mut include_stream_usage = true;
    let mut all_text = String::new();
    let mut effects = String::new();
    let mut usage = TokenUsage::default();
    let mut todos_changed = false;
    let mut cancelled = false;
    let max_rounds = 4usize;

    for round_index in 0..max_rounds {
        let mut body = serde_json::json!({
            "model": &settings.model,
            "messages": &messages,
            "stream": true,
            "temperature": settings.temperature,
        });
        if include_stream_usage {
            body["stream_options"] = serde_json::json!({ "include_usage": true });
        }
        if tools_active {
            body["tools"] = crate::tools::definitions();
            body["tool_choice"] = serde_json::json!("auto");
        }

        let round =
            match stream_round(&client, &url, key.as_deref(), &body, &on_event, &cancel).await {
                Ok(round) => round,
                Err(error) => {
                    let lower = error.to_lowercase();
                    if include_stream_usage
                        && (lower.contains("stream_options") || lower.contains("include_usage"))
                    {
                        include_stream_usage = false;
                        // 不占用一次模型轮次：换请求体重来。
                        if round_index == 0 {
                            // 重新进入同一轮
                        }
                        continue;
                    }
                    if tools_active
                        && !retried_without_tools
                        && (lower.contains("tool")
                            || lower.contains("function")
                            || lower.contains("400")
                            || lower.contains("422"))
                    {
                        tools_active = false;
                        retried_without_tools = true;
                        continue;
                    }
                    let _ = on_event.send(AiEvent::Error {
                        message: error.clone(),
                    });
                    return Err(error);
                }
            };

        if let Some(next) = round.usage {
            if usage.total_tokens == 0 && usage.prompt_tokens == 0 && usage.completion_tokens == 0 {
                usage = next;
            } else {
                usage.merge(&next);
            }
        }
        all_text.push_str(&round.text);
        if round.cancelled {
            cancelled = true;
            break;
        }
        if round.tool_calls.is_empty() {
            break;
        }
        if round_index + 1 >= max_rounds {
            break;
        }

        let mut prepared = Vec::new();
        for (index, call) in round.tool_calls.iter().enumerate() {
            let id = if call.id.trim().is_empty() {
                format!("call_{round_index}_{index}")
            } else {
                call.id.clone()
            };
            let name = if call.name.trim().is_empty() {
                "unknown".to_string()
            } else {
                call.name.trim().to_string()
            };
            let raw = if call.arguments.trim().is_empty() {
                "{}".to_string()
            } else {
                call.arguments.clone()
            };
            let args = serde_json::from_str::<serde_json::Value>(&raw)
                .unwrap_or_else(|_| serde_json::json!({}));
            prepared.push((id, name, raw, args));
        }
        let tool_calls_json: Vec<serde_json::Value> = prepared
            .iter()
            .map(|(id, name, raw, _)| {
                serde_json::json!({
                    "id": id,
                    "type": "function",
                    "function": { "name": name, "arguments": raw }
                })
            })
            .collect();
        messages.push(serde_json::json!({
            "role": "assistant",
            "content": round.text,
            "tool_calls": tool_calls_json
        }));

        for (id, name, raw, args) in prepared {
            let detail: String = raw.chars().take(300).collect();
            let _ = on_event.send(AiEvent::Tool {
                name: name.clone(),
                state: "call".into(),
                detail,
            });
            let outcome = crate::tools::execute(app, &name, &args).await;
            if outcome.todos_changed {
                todos_changed = true;
            }
            if let Some(effect) = outcome.effect {
                effects.push_str(&effect);
            }
            let content = serde_json::to_string(&outcome.content).unwrap_or_else(|_| "{}".into());
            let summary: String = content.chars().take(600).collect();
            let _ = on_event.send(AiEvent::Tool {
                name: name.clone(),
                state: "done".into(),
                detail: summary,
            });
            messages.push(serde_json::json!({
                "role": "tool",
                "tool_call_id": id,
                "content": content
            }));
        }
    }

    let full = format!("{all_text}{effects}");
    if full.trim().is_empty() && !cancelled {
        let message = "AI 没有返回内容".to_string();
        let _ = on_event.send(AiEvent::Error {
            message: message.clone(),
        });
        return Err(message);
    }

    let user_ts = now_ms();
    let mut stored_images = Vec::new();
    for (index, image) in images.iter().enumerate() {
        match save_image(app, image, user_ts, index) {
            Ok(name) => stored_images.push(name),
            Err(error) => eprintln!("[deskling] 保存图片失败：{error}"),
        }
    }
    let completion_estimate = estimate_tokens(&full);
    if usage.total_tokens == 0 && usage.prompt_tokens == 0 && usage.completion_tokens == 0 {
        usage = TokenUsage::estimated(prompt_estimate, completion_estimate);
    } else {
        if usage.prompt_tokens == 0 {
            usage.prompt_tokens = prompt_estimate;
            usage.estimated = true;
        }
        if usage.completion_tokens == 0 && !full.is_empty() {
            usage.completion_tokens = completion_estimate;
            usage.estimated = true;
        }
        if usage.total_tokens == 0 {
            usage.total_tokens = usage.prompt_tokens.saturating_add(usage.completion_tokens);
        }
    }
    history.push(ChatMessage {
        role: "user".into(),
        content: message,
        ts: user_ts,
        images: stored_images,
        usage: None,
    });
    let assistant_text = if cancelled && full.trim().is_empty() {
        "（已停止）".to_string()
    } else {
        full.clone()
    };
    history.push(ChatMessage {
        role: "assistant".into(),
        content: assistant_text,
        ts: now_ms(),
        images: Vec::new(),
        usage: Some(usage.clone()),
    });
    if history.len() > 200 {
        let drop = history.len() - 200;
        history.drain(..drop);
    }
    save_history(app, pack, &history)?;
    prune_all_images(app);

    let _ = on_event.send(AiEvent::Done { text: full.clone() });
    Ok(ChatResult {
        text: full,
        history,
        cancelled,
        usage,
        todos_changed,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn embedded_endpoint_is_explicit_and_custom_keys_are_address_scoped() {
        assert!(is_freellmapi_base("http://127.0.0.1:3001/v1/"));
        assert!(is_freellmapi_base("http://localhost:3001/v1"));
        assert!(!is_freellmapi_base("https://model.example/v1"));
        assert!(normalized_base("https://model.example/?key=placeholder").is_err());
        assert_eq!(
            credential_id("https://model.example/v1/").unwrap(),
            credential_id("https://MODEL.example/v1").unwrap()
        );
        assert_ne!(
            credential_id("https://model.example/v1").unwrap(),
            credential_id("https://model.example/other").unwrap()
        );
        assert_ne!(
            credential_id("https://a.example/v1").unwrap(),
            credential_id("https://b.example/v1").unwrap()
        );
    }
}
