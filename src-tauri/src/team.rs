use reqwest::{redirect::Policy, Url};
use serde_json::Value;
use std::time::Duration;

fn destination(endpoint: &str, token: &str, request: &Value) -> Result<Url, String> {
    if endpoint.len() > 1024
        || endpoint
            .chars()
            .any(|c| c.is_control() || c.is_whitespace() || c == '\\')
        || !token
            .strip_prefix("wr_")
            .is_some_and(|s| s.len() == 64 && s.bytes().all(|c| c.is_ascii_hexdigit()))
    {
        return Err("请核对团队服务地址和访问令牌".into());
    }
    let mut url = Url::parse(endpoint).map_err(|_| "服务地址无效")?;
    if url.host_str().is_none()
        || !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
        || url.path() != "/"
        || !(url.scheme() == "https"
            || url.scheme() == "http"
                && url.host_str() == Some("127.0.0.1")
                && url.port().is_some())
    {
        return Err("团队服务仅支持 HTTPS 根地址或带端口的本机 127.0.0.1".into());
    }
    if !matches!(
        request.get("operation").and_then(Value::as_str),
        Some(
            "state"
                | "task"
                | "board"
                | "open"
                | "reserve"
                | "finish"
                | "resolve"
                | "history"
                | "orderCoverage"
                | "policyList"
                | "policySet"
                | "quotaSet"
                | "permit"
                | "orderList"
                | "orderShare"
                | "orderRead"
                | "orderDecide"
                | "orderClaim"
                | "withdraw"
        )
    ) || !request
        .get("scope")
        .and_then(Value::as_str)
        .is_some_and(|s| s.len() == 64 && s.bytes().all(|c| c.is_ascii_hexdigit()))
        || request.to_string().len() > 1024 * 1024
    {
        return Err("团队请求类型、范围或大小无效".into());
    }
    url.set_path("/api/team/v1");
    Ok(url)
}

#[tauri::command]
pub async fn team_request(
    window: tauri::WebviewWindow,
    app: tauri::AppHandle,
    endpoint: String,
    token: String,
    request: Value,
) -> Result<Value, String> {
    super::require_business(&window, &app, None).await?;
    let url = destination(&endpoint, &token, &request)?;
    let mut builder = reqwest::Client::builder()
        .timeout(Duration::from_secs(15))
        .connect_timeout(Duration::from_secs(5))
        .retry(reqwest::retry::never())
        .redirect(Policy::none());
    if url.scheme() == "http" {
        builder = builder.no_proxy();
    }
    let client = builder.build().map_err(|_| "无法建立团队连接")?;
    let failure = "团队服务未确认请求结果，请刷新后核实。";
    let mut res = client
        .post(url)
        .bearer_auth(token)
        .json(&request)
        .send()
        .await
        .map_err(|_| failure)?;
    if res.status().is_redirection()
        || !res
            .headers()
            .get(reqwest::header::CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .is_some_and(|v| v.starts_with("application/json"))
    {
        return Err(failure.into());
    }
    let mut data = Vec::new();
    while let Some(chunk) = res.chunk().await.map_err(|_| failure)? {
        if data.len() + chunk.len() > 4 * 1024 * 1024 {
            return Err("团队响应过大，请缩小范围".into());
        }
        data.extend_from_slice(&chunk);
    }
    let value: Value = serde_json::from_slice(&data).map_err(|_| failure)?;
    if !res.status().is_success() && value.get("ok") != Some(&Value::Bool(false)) {
        return Err(failure.into());
    }
    Ok(value)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn restricts_team_traffic() {
        let t = format!("wr_{}", "a".repeat(64));
        let request = serde_json::json!({"operation":"state","scope":"1".repeat(64)});
        for ok in ["https://team.example.org:1234", "http://127.0.0.1:9850"] {
            assert_eq!(
                destination(ok, &t, &request).unwrap().path(),
                "/api/team/v1"
            );
        }
        for bad in [
            "http://team.example.org",
            "http://127.0.0.1",
            "https://user@example.org",
            "https://example.org/other",
            "https://example.org/?secret=value",
            "file:///tmp",
            "https://example.org/#fragment",
        ] {
            assert!(destination(bad, &t, &request).is_err());
        }
        assert!(destination("https://team.example.org", "bad", &request).is_err());
        assert!(destination("https://team.example.org", &t, &serde_json::json!({})).is_err());
    }
}
