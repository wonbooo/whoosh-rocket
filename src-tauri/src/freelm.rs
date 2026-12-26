use crate::freellmapi::PORT;
use crate::pending_requests::{cancel_request, RequestGuard, Service};
use futures_util::future::{select, Either};
use serde_json::Value;
use std::path::{Path, PathBuf};
use tauri::AppHandle;
const DEFAULT_BASE: &str = "http://127.0.0.1:3001/v1";

pub fn chat_completions_url(base: &str) -> Result<String, String> {
    let trimmed = base.trim().trim_end_matches('/');
    let base = if trimmed.is_empty() {
        DEFAULT_BASE
    } else {
        trimmed
    };
    let endpoint = reqwest::Url::parse(base).map_err(|_| "无法识别模型服务地址")?;
    if !matches!(endpoint.scheme(), "http" | "https")
        || endpoint.host().is_none()
        || !endpoint.username().is_empty()
        || endpoint.password().is_some()
        || endpoint.query().is_some()
        || endpoint.fragment().is_some()
    {
        return Err("模型地址须为 HTTP 或 HTTPS，不可含凭据、参数或片段。".into());
    }
    if base.ends_with("/chat/completions") {
        return Ok(base.to_string());
    }
    Ok(format!("{base}/chat/completions"))
}

pub fn is_loopback_url(url: &str) -> bool {
    reqwest::Url::parse(url)
        .is_ok_and(|u| matches!(u.host_str(), Some("127.0.0.1" | "localhost" | "[::1]")))
}

pub fn listen_port(url: &str) -> Result<u16, String> {
    reqwest::Url::parse(url)
        .ok()
        .and_then(|u| u.port_or_known_default())
        .ok_or_else(|| "模型服务端口无效".into())
}

#[cfg(test)]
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
    is_loopback_url(url)
        && listen_port(url).ok() == Some(PORT)
        && reqwest::Url::parse(url)
            .is_ok_and(|u| u.scheme() == "http" && u.path() == "/v1/chat/completions")
}

pub fn text_from_body(body: &str) -> Result<String, String> {
    let trimmed = body.trim();
    if trimmed.starts_with("data:") {
        return text_from_sse(trimmed);
    }
    let parsed: Value =
        serde_json::from_str(trimmed).map_err(|_| "模型服务未返回有效 JSON，请重试。")?;
    if !parsed["error"].is_null() {
        return Err("模型服务未完成请求，请检查模型配置或重试。".into());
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
        let value =
            serde_json::from_str::<Value>(data).map_err(|_| "模型流响应不完整，请重试。")?;
        if !value["error"].is_null() {
            return Err("模型服务中断了请求，请重试。".into());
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

fn destination(url: &str, model: &str) -> Result<String, String> {
    use sha2::{Digest, Sha256};
    let parsed = reqwest::Url::parse(url).map_err(|_| "无法识别模型地址")?;
    // 同一个网关可以通过路径选择不同的上游。授权绑定规范化后的目标，但不把私有路径写进偏好。
    let route = format!("{:x}", Sha256::digest(parsed.as_str().as_bytes()));
    Ok(format!(
        "{} · 模型 {} · 服务标识 {}",
        parsed.origin().ascii_serialization(),
        model,
        &route[..24]
    ))
}

#[tauri::command]
pub async fn freelm_destination(
    window: tauri::WebviewWindow,
    app: AppHandle,
) -> Result<String, String> {
    super::require_business(&window, &app, None).await?;
    let url = chat_completions_url(&resolved_secret("", "FREELMAPI_BASE_URL", DEFAULT_BASE))?;
    destination(&url, &resolved_secret("", "FREELMAPI_MODEL", "auto"))
}

#[tauri::command]
pub fn freelm_cancel(window: tauri::WebviewWindow, rid: String) -> Result<(), String> {
    super::require_main(&window)?;
    cancel_request(Service::SupplierAi, &rid)
}

#[derive(serde::Deserialize, Default)]
#[serde(rename_all = "kebab-case")]
pub enum AiPurpose {
    #[default]
    Supplier,
    AnalysisFields,
    Office,
}

impl AiPurpose {
    fn consent_namespace(&self, scope: &str) -> String {
        let purpose = match self {
            Self::Supplier => "supplier",
            Self::AnalysisFields => "analysis-fields",
            Self::Office => "office",
        };
        format!("{purpose}-ai@{scope}")
    }
}

#[tauri::command]
pub async fn freelm_complete(
    window: tauri::WebviewWindow,
    app: AppHandle,
    system: String,
    user: String,
    scope: String,
    rid: String,
    purpose: Option<AiPurpose>,
) -> Result<String, String> {
    super::require_main(&window)?;
    let (_guard, cancelled) = RequestGuard::register(Service::SupplierAi, &rid)?;
    let request = async {
        super::require_business(&window, &app, None).await?;
        let url = chat_completions_url(&resolved_secret("", "FREELMAPI_BASE_URL", DEFAULT_BASE))?;
        let model = resolved_secret("", "FREELMAPI_MODEL", "auto");
        let dest = destination(&url, &model)?;
        let ns = purpose.unwrap_or_default().consent_namespace(&scope);
        let consent = super::with_db(&app, |db| db.get(&ns, "enabled"))?;
        if scope.is_empty() || consent.as_ref() != Some(&dest) {
            return Err("请先为当前账号确认模型服务和 AI 使用范围。".into());
        }
        complete_authorized(&app, url, model, system, user).await
    };
    match select(cancelled, Box::pin(request)).await {
        Either::Left(_) => Err("已取消模型请求".into()),
        Either::Right((result, _)) => result,
    }
}

async fn complete_authorized(
    app: &AppHandle,
    url: String,
    model: String,
    system: String,
    user: String,
) -> Result<String, String> {
    if user.chars().count() > 16_000 || system.chars().count() > 4000 {
        return Err("模型输入过长，请减少本次处理的内容。".into());
    }
    let mut key = resolved_secret("", "FREELMAPI_API_KEY", "");
    if key.is_empty() && is_bundled_router(&url) {
        key = ensure_local_server(app, &url).await?;
    }
    if key.is_empty() {
        return Err("没有 FreeLLMAPI 的 Key。".into());
    }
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
            let key = ensure_local_server(app, &url).await?;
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

fn transport_error(err: &reqwest::Error, _url: &str) -> String {
    if err.is_timeout() {
        return "模型服务在 90 秒内未返回结果，请重试。".into();
    }
    if err.is_connect() {
        return "无法连接模型服务，请检查组件及服务地址。".into();
    }
    "模型请求失败，请检查网络及服务配置。".into()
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
    let mut response = response;
    let status = response.status();
    if !status.is_success() {
        return Err(ChatError::Remote(remote_status_message(status)));
    }
    let mut bytes = Vec::new();
    while let Some(part) = response.chunk().await.map_err(ChatError::Transport)? {
        if bytes.len() + part.len() > 1_000_000 {
            return Err(ChatError::Remote("模型服务响应过长".into()));
        }
        bytes.extend_from_slice(&part);
    }
    let body =
        std::str::from_utf8(&bytes).map_err(|_| ChatError::Remote("模型响应编码无效".into()))?;
    text_from_body(body).map_err(ChatError::Remote)
}

async fn ensure_local_server(app: &AppHandle, url: &str) -> Result<String, String> {
    if !is_bundled_router(url) {
        return Err("只允许按需启动内置路由器".into());
    }
    crate::freellmapi::ensure_key(app).await
}

fn http_client(timeout_secs: u64) -> Result<reqwest::Client, String> {
    // A system proxy turns http://127.0.0.1 into "502 Bad Gateway" with an empty body.
    reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .connect_timeout(std::time::Duration::from_secs(5))
        .timeout(std::time::Duration::from_secs(timeout_secs))
        .no_proxy()
        .build()
        .map_err(|err| format!("无法创建 FreeLLMAPI 客户端：{err}"))
}

fn remote_status_message(status: reqwest::StatusCode) -> String {
    let reason = match status.as_u16() {
        401 | 403 => "请检查服务凭据与权限",
        429 => "请求过于频繁，请稍后再试",
        500..=599 => "上游服务暂不可用，请稍后重试",
        _ => "请检查模型服务配置",
    };
    format!("模型服务 HTTP {}，{reason}。", status.as_u16())
}

/// Node 24 resolves `\\?\C:\...` as the drive root and exits with
/// `EISDIR: lstat 'C:'`. Spawn paths have to be ordinary Windows paths.
pub(crate) fn plain_windows_path(path: &Path) -> PathBuf {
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
        assert!(env
            .iter()
            .any(|(key, value)| key == "PORT" && value == "3001"));
        assert!(env
            .iter()
            .any(|(key, value)| key == "NO_PROXY" && value == "*"));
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
    fn field_recommendations_do_not_inherit_supplier_consent() {
        let purpose: super::AiPurpose = serde_json::from_str(r#""analysis-fields""#).unwrap();
        assert_eq!(purpose.consent_namespace("a"), "analysis-fields-ai@a");
        assert_eq!(
            super::AiPurpose::default().consent_namespace("a"),
            "supplier-ai@a"
        );
        let office: super::AiPurpose = serde_json::from_str(r#""office""#).unwrap();
        assert_eq!(office.consent_namespace("a"), "office-ai@a");
        assert!(serde_json::from_str::<super::AiPurpose>(r#""unknown""#).is_err());
    }

    #[test]
    fn consent_is_specific_to_the_model_and_full_endpoint() {
        let dest =
            |base, model| super::destination(&chat_completions_url(base).unwrap(), model).unwrap();
        let a = dest("https://model.example/private-path/v1", "small");
        assert!(a.contains("https://model.example"));
        assert!(!a.contains("private-path"));
        assert_eq!(
            a,
            dest(
                "https://MODEL.example/private-path/v1/chat/completions/",
                "small"
            )
        );
        assert_ne!(a, dest("https://model.example/other/v1", "small"));
        assert_ne!(a, dest("https://model.example/private-path/v1", "large"));
    }

    #[test]
    fn avoids_returning_private_text_in_service_errors() {
        assert!(remote_status_message(reqwest::StatusCode::BAD_GATEWAY).contains("502"));
        for reply in [
            r#"{"error":{"message":"sensitive"}}"#,
            "sensitive",
            "data: {\"error\":{\"message\":\"sensitive\"}}",
        ] {
            assert!(!text_from_body(reply).unwrap_err().contains("sensitive"));
        }
        for root in [
            "https://user:pass@example.test/v1",
            "https://example.test/v1?key=value",
        ] {
            assert!(chat_completions_url(root).is_err());
        }
        assert!(!super::is_bundled_router("http://127.0.0.1:3001/other"));
        assert!(super::is_bundled_router(
            "http://127.0.0.1:3001/v1/chat/completions"
        ));
    }
}
