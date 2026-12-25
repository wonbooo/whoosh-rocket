//! 本机脚本可显式配置 DESKLING_CONTROL_TOKEN。仅在桌宠启用期间监听，不接受浏览器跨域调用。
//!
//! 动作类接口通过 Tauri 事件 `pet-command` 发给目标宠物窗口：
//! `POST /say`、`/anim`、`/throw`、`/position`、`/sleep`、`/wake`；
//! `GET /state` 读取 `PetRegistry` 里各窗口 50ms 上报的运动快照。

use std::io::Read;
use std::thread;

use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, Manager};
use tiny_http::{Header, Method, Response, Server};

use crate::pet_state::PetRegistry;

/// HTTP 端口：只监听本机回环。
pub const PORT: u16 = 17340;

const MAX_BODY: u64 = 64 * 1024;

fn header(name: &str, value: &str) -> Header {
    Header::from_bytes(name.as_bytes(), value.as_bytes()).expect("static header")
}

fn respond(request: tiny_http::Request, status: u16, body: Value) {
    let text = body.to_string();
    let response = Response::from_string(text)
        .with_status_code(status)
        .with_header(header("Content-Type", "application/json; charset=utf-8"));
    let _ = request.respond(response);
}

fn param(url: &str, key: &str) -> Option<String> {
    let query = url.split_once('?')?.1;
    for pair in query.split('&') {
        let Some((name, value)) = pair.split_once('=') else {
            continue;
        };
        if name == key {
            return Some(value.to_string());
        }
    }
    None
}

fn target_pet(request: &tiny_http::Request) -> Result<String, String> {
    let target = param(request.url(), "pet").unwrap_or_else(|| "pet".to_string());
    match target.as_str() {
        "pet" | "pet-2" | "pet-3" => Ok(target),
        _ => Err("pet 只能是 pet / pet-2 / pet-3".to_string()),
    }
}

fn body_json(request: &mut tiny_http::Request) -> Result<Value, String> {
    let mut text = String::new();
    request
        .as_reader()
        .take(MAX_BODY + 1)
        .read_to_string(&mut text)
        .map_err(|error| format!("读取请求体失败：{error}"))?;
    if text.len() as u64 > MAX_BODY {
        return Err("请求内容过长".into());
    }
    if text.trim().is_empty() {
        return Ok(Value::Null);
    }
    serde_json::from_str(&text).map_err(|error| format!("请求体不是 JSON：{error}"))
}

fn emit(app: &AppHandle, target: &str, mut command: Value) -> Result<(), String> {
    if let Some(object) = command.as_object_mut() {
        object.insert("target".to_string(), Value::String(target.to_string()));
    }
    app.emit_to(target, "pet-command", command)
        .map_err(|error| format!("发送命令失败：{error}"))
}

fn valid_token(token: &str) -> bool {
    token.len() >= 32 && token.len() <= 256 && token.bytes().all(|b| b.is_ascii_graphic())
}
fn permitted(host: Option<&str>, origin: Option<&str>, auth: Option<&str>, token: &str) -> bool {
    host == Some("127.0.0.1:17340")
        && origin.is_none()
        && valid_token(token)
        && auth.and_then(|v| v.strip_prefix("Bearer ")) == Some(token)
}
fn handle(app: &AppHandle, mut request: tiny_http::Request, token: &str) {
    let header_value = |name: &'static str| {
        request
            .headers()
            .iter()
            .find(|h| h.field.equiv(name))
            .map(|h| h.value.as_str())
    };
    if !crate::desktop::enabled(app)
        || !permitted(
            header_value("Host"),
            header_value("Origin"),
            header_value("Authorization"),
            token,
        )
    {
        respond(request, 403, json!({"ok":false,"error":"未授权"}));
        return;
    }
    let method = request.method().clone();
    let path = request.url().split('?').next().unwrap_or("/").to_string();
    if method == Method::Get {
        match path.as_str() {
            "/" | "/health" => {
                respond(
                    request,
                    200,
                    json!({
                        "ok": true,
                        "name": "Deskling",
                        "version": env!("CARGO_PKG_VERSION"),
                        "port": PORT,
                    }),
                );
                return;
            }
            "/state" => {
                let states = app.state::<PetRegistry>().list();
                respond(request, 200, json!({ "ok": true, "pets": states }));
                return;
            }
            _ => {
                respond(request, 404, json!({ "ok": false, "error": "not found" }));
                return;
            }
        }
    }

    if method != Method::Post {
        respond(
            request,
            405,
            json!({ "ok": false, "error": "method not allowed" }),
        );
        return;
    }

    let target = match target_pet(&request) {
        Ok(value) => value,
        Err(error) => {
            respond(request, 400, json!({ "ok": false, "error": error }));
            return;
        }
    };
    let body = match body_json(&mut request) {
        Ok(value) => value,
        Err(error) => {
            respond(request, 400, json!({ "ok": false, "error": error }));
            return;
        }
    };

    let command = match path.as_str() {
        "/say" => {
            let text = body
                .get("text")
                .and_then(Value::as_str)
                .unwrap_or("")
                .trim();
            if text.is_empty() {
                respond(
                    request,
                    400,
                    json!({ "ok": false, "error": "text 不能为空" }),
                );
                return;
            }
            let duration = body
                .get("duration")
                .and_then(Value::as_u64)
                .unwrap_or(3000)
                .clamp(500, 60_000);
            json!({ "kind": "say", "text": text.chars().take(200).collect::<String>(), "duration": duration })
        }
        "/anim" => {
            let name = body
                .get("name")
                .and_then(Value::as_str)
                .unwrap_or("")
                .trim();
            if name.is_empty() {
                respond(
                    request,
                    400,
                    json!({ "ok": false, "error": "name 不能为空" }),
                );
                return;
            }
            json!({ "kind": "anim", "name": name.chars().take(80).collect::<String>() })
        }
        "/throw" => {
            let angle = body.get("angle").and_then(Value::as_f64);
            let power = body.get("power").and_then(Value::as_f64);
            let (Some(angle), Some(power)) = (angle, power) else {
                respond(
                    request,
                    400,
                    json!({ "ok": false, "error": "需要 angle 与 power" }),
                );
                return;
            };
            if !angle.is_finite() || !power.is_finite() || power < 0.0 {
                respond(
                    request,
                    400,
                    json!({ "ok": false, "error": "angle/power 不合法" }),
                );
                return;
            }
            json!({ "kind": "throw", "angle": angle, "power": power.clamp(0.0, 20.0) })
        }
        "/position" => {
            let rx = body.get("rx").and_then(Value::as_f64);
            let ry = body.get("ry").and_then(Value::as_f64);
            let (Some(rx), Some(ry)) = (rx, ry) else {
                respond(
                    request,
                    400,
                    json!({ "ok": false, "error": "需要 rx 与 ry" }),
                );
                return;
            };
            if !rx.is_finite() || !ry.is_finite() {
                respond(
                    request,
                    400,
                    json!({ "ok": false, "error": "rx/ry 不合法" }),
                );
                return;
            }
            json!({ "kind": "position", "rx": rx.clamp(0.0, 1.0), "ry": ry.clamp(0.0, 1.0) })
        }
        "/sleep" => json!({ "kind": "sleep" }),
        "/wake" => json!({ "kind": "wake" }),
        _ => {
            respond(request, 404, json!({ "ok": false, "error": "not found" }));
            return;
        }
    };

    match emit(app, &target, command) {
        Ok(()) => respond(request, 200, json!({ "ok": true })),
        Err(error) => respond(request, 500, json!({ "ok": false, "error": error })),
    }
}

pub struct Controller(std::sync::Arc<Server>);
impl Drop for Controller {
    fn drop(&mut self) {
        self.0.unblock();
    }
}

pub fn start(app: AppHandle) -> Option<Controller> {
    let token = std::env::var("DESKLING_CONTROL_TOKEN")
        .ok()
        .filter(|s| valid_token(s))?;
    let server = std::sync::Arc::new(Server::http(("127.0.0.1", PORT)).ok()?);
    let worker = server.clone();
    thread::spawn(move || {
        while let Ok(request) = worker.recv() {
            if !crate::desktop::enabled(&app) {
                break;
            }
            handle(&app, request, &token);
        }
    });
    Some(Controller(server))
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn local_control_requires_opt_in_and_rejects_browser_origins() {
        let token = "x".repeat(36);
        let auth = format!("Bearer {token}");
        let h = Some("127.0.0.1:17340");
        assert!(permitted(h, None, Some(&auth), &token));
        assert!(!permitted(h, None, None, &token));
        assert!(!permitted(h, None, Some("Bearer short"), "short"));
        assert!(!permitted(None, None, Some(&auth), &token));
        assert!(!permitted(
            h,
            Some("https://example.test"),
            Some(&auth),
            &token
        ));
    }
}
