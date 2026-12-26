use base64::{engine::general_purpose::STANDARD, Engine as _};
use hmac::{Hmac, Mac};
use reqwest::{redirect::Policy, Url};
use serde::Deserialize;
use serde_json::{json, Value};
use sha2::Sha256;
use std::time::Duration;

#[derive(Deserialize)]
pub struct Replacement {
    expected: Option<String>,
    value: String,
}

#[tauri::command]
pub async fn restore_office(
    window: tauri::WebviewWindow,
    app: tauri::AppHandle,
    identity: String,
    workspace: Replacement,
    office: Replacement,
) -> Result<bool, String> {
    super::require_business(&window, &app, None).await?;
    if identity.len() > 8192
        || !matches!(serde_json::from_str::<Value>(&identity),
        Ok(Value::Array(items)) if items.len()==4)
        || workspace.value.len() + office.value.len() > 40 * 1024 * 1024
    {
        return Err("账号标识不正确或备份过大".into());
    }
    super::with_db(&app, |db| {
        db.restore_office(
            &identity,
            (workspace.expected.as_deref(), &workspace.value),
            (office.expected.as_deref(), &office.value),
        )
    })
}

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "lowercase")]
enum Platform {
    Wecom,
    Ding,
    Feishu,
}

impl Platform {
    fn prefix(self) -> &'static str {
        match self {
            Self::Wecom => "https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=",
            Self::Ding => "https://oapi.dingtalk.com/robot/send?access_token=",
            Self::Feishu => "https://open.feishu.cn/open-apis/bot/v2/hook/",
        }
    }
    fn accepts(self, reply: &Value) -> bool {
        match self {
            Self::Feishu => reply.get("code").or_else(|| reply.get("StatusCode")),
            _ => reply.get("errcode"),
        }
        .and_then(Value::as_i64)
            == Some(0)
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Message {
    platform: Platform,
    endpoint: String,
    secret: String,
    text: String,
    confirmed: bool,
}

fn sign(key: &str, content: &str) -> Result<String, String> {
    let mut mac = Hmac::<Sha256>::new_from_slice(key.as_bytes()).map_err(|_| "签名密钥无效")?;
    mac.update(content.as_bytes());
    Ok(STANDARD.encode(mac.finalize().into_bytes()))
}

fn prepare(input: &Message, millis: i64) -> Result<(Url, Value), String> {
    let Message {
        platform,
        endpoint,
        secret,
        text,
        confirmed,
    } = input;
    if !confirmed
        || text.trim().is_empty()
        || text.len() > 2000
        || text.to_ascii_lowercase().contains("<at")
        || text.contains("@所有人")
        || text.to_ascii_lowercase().contains("@all")
        || text
            .chars()
            .any(|c| c.is_control() && !matches!(c, '\t' | '\n' | '\r'))
    {
        return Err("请确认正文，限制 2000 字节且不允许群体提醒".into());
    }
    // Only reconstruct an official bot URL. Never follow redirects or expose the token in an error.
    let token = endpoint
        .strip_prefix(platform.prefix())
        .filter(|value| {
            (8..=512).contains(&value.len())
                && value
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
        })
        .ok_or("机器人地址不匹配，请使用官方原始 Webhook")?;
    if secret.len() > 512
        || secret.chars().any(char::is_whitespace)
        || (!secret.is_empty() && matches!(platform, Platform::Wecom))
    {
        return Err("签名密钥格式不正确".into());
    }
    let mut url =
        Url::parse(&format!("{}{token}", platform.prefix())).map_err(|_| "机器人地址无效")?;
    let mut body = match platform {
        Platform::Feishu => json!({"msg_type":"text","content":{"text":text}}),
        _ => json!({"msgtype":"text","text":{"content":text}}),
    };
    if !secret.is_empty() {
        match platform {
            Platform::Feishu => {
                let stamp = (millis / 1000).to_string();
                let key = format!("{stamp}\n{secret}");
                body["timestamp"] = json!(stamp);
                body["sign"] = json!(sign(&key, "")?);
            }
            Platform::Ding => {
                let stamp = millis.to_string();
                url.query_pairs_mut()
                    .append_pair("timestamp", &stamp)
                    .append_pair("sign", &sign(secret, &format!("{stamp}\n{secret}"))?);
            }
            Platform::Wecom => unreachable!(),
        }
    }
    Ok((url, body))
}

#[tauri::command]
pub async fn send_office_message(
    window: tauri::WebviewWindow,
    app: tauri::AppHandle,
    message: Message,
) -> Result<(), String> {
    super::require_business(&window, &app, None).await?;
    let (url, body) = prepare(&message, chrono::Utc::now().timestamp_millis())?;
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(15))
        .retry(reqwest::retry::never())
        .redirect(Policy::none())
        .https_only(true)
        .build()
        .map_err(|_| "无法创建 HTTPS 连接")?;
    let uncertain = "未能确认送达，请先在目标群核对，避免重复发送";
    let mut reply = client
        .post(url)
        .json(&body)
        .send()
        .await
        .map_err(|_| uncertain)?;
    if !reply.status().is_success() {
        return Err(uncertain.into());
    }
    let mut buffer = Vec::new();
    while let Some(chunk) = reply.chunk().await.map_err(|_| uncertain)? {
        if buffer.len() + chunk.len() > 32768 {
            return Err(uncertain.into());
        }
        buffer.extend_from_slice(&chunk);
    }
    let result: Value = serde_json::from_slice(&buffer).map_err(|_| uncertain)?;
    if message.platform.accepts(&result) {
        Ok(())
    } else {
        Err("机器人未确认成功，请核对群消息、地址、签名和关键词设置".into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn sample(platform: Platform) -> Message {
        Message {
            platform,
            endpoint: format!("{}fake-123456", platform.prefix()),
            text: "测试摘要".into(),
            secret: String::new(),
            confirmed: true,
        }
    }
    #[test]
    fn only_explicitly_confirmed_text_to_known_destinations() {
        let mut msg = sample(Platform::Wecom);
        let (url, payload) = prepare(&msg, 0).unwrap();
        assert_eq!(url.as_str(), msg.endpoint);
        assert_eq!(
            payload,
            json!({"msgtype":"text","text":{"content":"测试摘要"}})
        );
        msg.confirmed = false;
        assert!(prepare(&msg, 0).is_err());
        msg.confirmed = true;
        for text in [
            "",
            "@ALL",
            "<at user_id=\"all\">群聊</at>",
            "@所有人",
            &"字".repeat(667),
        ] {
            msg.text = text.into();
            assert!(prepare(&msg, 0).is_err());
        }
        msg.text = "摘要".into();
        for url in [
            "http://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=fake-123456",
            "https://qyapi.weixin.qq.com@localhost/cgi-bin/webhook/send?key=fake-123456",
            "https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=fake-123456&foo=1",
            "https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=1234567812%23",
            "https://open.feishu.cn/open-apis/bot/v2/hook/1234567812",
        ] {
            msg.endpoint = url.into();
            assert!(!prepare(&msg, 0).unwrap_err().contains("123456"));
        }
    }
    #[test]
    fn signing_and_positive_acknowledgement_are_platform_specific() {
        let mut msg = sample(Platform::Ding);
        msg.secret = "example".into();
        let (url, body) = prepare(&msg, 1700000000000).unwrap();
        let pairs = url.query_pairs().collect::<Vec<_>>();
        assert_eq!(pairs[1].1, "1700000000000");
        assert_eq!(
            pairs[2].1,
            sign("example", "1700000000000\nexample").unwrap()
        );
        assert_eq!(body["text"]["content"], msg.text);
        let mut msg = sample(Platform::Feishu);
        msg.secret = "example".into();
        let (url, body) = prepare(&msg, 1700000000000).unwrap();
        assert_eq!(url.as_str(), msg.endpoint);
        assert_eq!(body["sign"], sign("1700000000\nexample", "").unwrap());
        assert_eq!(body["timestamp"], "1700000000");
        assert_eq!(body["content"]["text"], msg.text);
        assert!(Platform::Feishu.accepts(&json!({"code":0})));
        assert!(!Platform::Feishu.accepts(&json!({"code":1,"StatusCode":0})));
        assert!(Platform::Ding.accepts(&json!({"errcode":0})));
        assert!(!Platform::Wecom.accepts(&json!({"code":0})));
        assert!(!Platform::Wecom.accepts(&json!({"errcode":null})));
    }
}
