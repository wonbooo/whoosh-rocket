//! AI 本地工具：只读系统/天气/待办 + 受控的待办写入、动作播放。
//! 不开放任意网络、文件或命令执行；所有参数都做类型与范围校验。

use chrono::Local;
use serde_json::{json, Value};
use std::time::Duration;
use tauri::Manager;

pub struct ToolOutcome {
    pub content: Value,
    pub effect: Option<String>,
    pub todos_changed: bool,
}

fn ok(content: Value) -> ToolOutcome {
    ToolOutcome {
        content,
        effect: None,
        todos_changed: false,
    }
}

fn error(message: impl Into<String>) -> ToolOutcome {
    ok(json!({ "ok": false, "error": message.into() }))
}

/// OpenAI tools 定义。只有设置里打开「工具调用」时才会随请求发送。
pub fn definitions() -> Value {
    json!([
        {
            "type": "function",
            "function": {
                "name": "get_time",
                "description": "获取本机当前日期、时间、星期与时区。",
                "parameters": { "type": "object", "properties": {}, "additionalProperties": false }
            }
        },
        {
            "type": "function",
            "function": {
                "name": "get_weather",
                "description": "查询当前城市天气（应用已按出口 IP 或用户设置的城市定位）。",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "city": { "type": "string", "description": "可选：临时指定城市名；不填用应用当前城市" }
                    },
                    "additionalProperties": false
                }
            }
        },
        {
            "type": "function",
            "function": {
                "name": "get_system_stats",
                "description": "读取本机 CPU、内存、交换、磁盘与运行时间。",
                "parameters": { "type": "object", "properties": {}, "additionalProperties": false }
            }
        },
        {
            "type": "function",
            "function": {
                "name": "list_todos",
                "description": "读取用户的待办清单（含 id、正文、到期时间、完成状态）。",
                "parameters": { "type": "object", "properties": {}, "additionalProperties": false }
            }
        },
        {
            "type": "function",
            "function": {
                "name": "add_todo",
                "description": "新增一条待办。只有在用户明确要求记下来时才调用。",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "text": { "type": "string", "description": "待办正文，最多 200 字" },
                        "dueAt": { "type": "integer", "description": "可选：到期时刻，epoch 毫秒；不填表示无期限" }
                    },
                    "required": ["text"],
                    "additionalProperties": false
                }
            }
        },
        {
            "type": "function",
            "function": {
                "name": "complete_todo",
                "description": "把一条待办标记为完成。先用 list_todos 找到 id。",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "id": { "type": "string", "description": "待办 id" }
                    },
                    "required": ["id"],
                    "additionalProperties": false
                }
            }
        },
        {
            "type": "function",
            "function": {
                "name": "play_animation",
                "description": "让桌面宠物表演一个动作。动作名来自系统提示里的可表演动作列表。",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "name": { "type": "string", "description": "动作名，例如 click-1" }
                    },
                    "required": ["name"],
                    "additionalProperties": false
                }
            }
        },
        {
            "type": "function",
            "function": {
                "name": "get_market_quote",
                "description": "查询自选或指定品种的最新价格与涨跌幅。symbol 支持 XAUUSD、BTCUSD、DXY 等全球品种，或 sh600519、600519、hk00700、usAAPL 等股票代码。",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "symbol": { "type": "string", "description": "品种代码，例如 XAUUSD、sh600519、hk00700" }
                    },
                    "required": ["symbol"],
                    "additionalProperties": false
                }
            }
        }
    ])
}

pub async fn execute(app: &tauri::AppHandle, name: &str, args: &Value) -> ToolOutcome {
    match name {
        "get_time" => {
            let now = Local::now();
            ok(json!({
                "ok": true,
                "local": now.to_rfc3339(),
                "human": now.format("%Y-%m-%d %H:%M:%S %A").to_string(),
                "timezone": now.offset().to_string()
            }))
        }
        "get_weather" => {
            let city = args
                .get("city")
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|value| !value.is_empty())
                .map(str::to_string);
            let facts =
                crate::environment::environment_get(app.clone(), city, Some(true), None).await;
            let value = serde_json::to_value(facts).unwrap_or_else(|_| json!({}));
            ok(json!({ "ok": true, "weather": value }))
        }
        "get_system_stats" => {
            let stats = crate::system::system_stats(app.state::<crate::system::SystemState>());
            ok(json!({
                "ok": true,
                "cpuPercent": stats.cpu,
                "memoryUsed": stats.memory_used,
                "memoryTotal": stats.memory_total,
                "memoryPercent": stats.memory_percent,
                "swapUsed": stats.swap_used,
                "swapTotal": stats.swap_total,
                "uptimeSeconds": stats.uptime,
                "disks": stats.disks
            }))
        }
        "list_todos" => {
            let todos = match crate::todos::load(app) {
                Ok(list) => list,
                Err(message) => return error(message),
            };
            let list: Vec<Value> = todos
                .iter()
                .take(50)
                .map(|todo| {
                    json!({
                        "id": todo.id,
                        "text": todo.text,
                        "dueAt": todo.due_at,
                        "done": todo.done
                    })
                })
                .collect();
            ok(json!({ "ok": true, "todos": list }))
        }
        "add_todo" => {
            let Some(text) = args.get("text").and_then(Value::as_str) else {
                return error("text 必填");
            };
            let due_at = args
                .get("dueAt")
                .and_then(Value::as_i64)
                .filter(|value| *value > 0);
            match crate::todos::add_todo(app, text, due_at) {
                Ok(todo) => ToolOutcome {
                    content: json!({
                        "ok": true,
                        "todo": {
                            "id": todo.id,
                            "text": todo.text,
                            "dueAt": todo.due_at,
                            "done": todo.done
                        }
                    }),
                    effect: None,
                    todos_changed: true,
                },
                Err(message) => error(message),
            }
        }
        "complete_todo" => {
            let Some(id) = args.get("id").and_then(Value::as_str) else {
                return error("id 必填");
            };
            match crate::todos::complete_todo(app, id) {
                Ok(todo) => ToolOutcome {
                    content: json!({
                        "ok": true,
                        "todo": {
                            "id": todo.id,
                            "text": todo.text,
                            "done": todo.done
                        }
                    }),
                    effect: None,
                    todos_changed: true,
                },
                Err(message) => error(message),
            }
        }
        "play_animation" => {
            let Some(action) = args.get("name").and_then(Value::as_str).map(str::trim) else {
                return error("name 必填");
            };
            if action.is_empty() || action.len() > 64 {
                return error("动作名不合法");
            }
            ToolOutcome {
                content: json!({ "ok": true, "animation": action }),
                effect: Some(format!("[anim:{action}]")),
                todos_changed: false,
            }
        }
        "get_market_quote" => {
            if !crate::desktop::market_enabled(app) {
                return error("行情未启用或已暂停");
            }
            let Some(symbol) = args.get("symbol").and_then(Value::as_str).map(str::trim) else {
                return error("symbol 必填");
            };
            if symbol.is_empty() || symbol.chars().count() > 32 {
                return error("symbol 不合法");
            }
            match market_quote(symbol).await {
                Ok(value) => ok(value),
                Err(message) => error(message),
            }
        }
        other => error(format!("未知工具：{other}")),
    }
}

async fn market_quote(symbol: &str) -> Result<Value, String> {
    let client = reqwest::Client::builder()
        .user_agent("deskling/0.1")
        .connect_timeout(Duration::from_secs(6))
        .timeout(Duration::from_secs(10))
        .build()
        .map_err(|e| format!("行情客户端创建失败：{e}"))?;
    let lower = symbol.to_ascii_lowercase();
    let stock_like = lower.starts_with("sh")
        || lower.starts_with("sz")
        || lower.starts_with("bj")
        || lower.starts_with("hk")
        || lower.starts_with("us")
        || symbol.chars().all(|c| c.is_ascii_digit())
        || !symbol.is_ascii();
    if stock_like {
        stock_quote(&client, symbol).await
    } else {
        global_quote(&client, symbol).await
    }
}

async fn global_quote(client: &reqwest::Client, symbol: &str) -> Result<Value, String> {
    let upper = symbol.to_ascii_uppercase();
    let body: Value = client
        .get(format!("https://biquote.io/api/latest?symbols={upper}"))
        .send()
        .await
        .map_err(|e| format!("行情请求失败：{e}"))?
        .json()
        .await
        .map_err(|e| format!("行情解析失败：{e}"))?;
    let row = body
        .get(&upper)
        .or_else(|| body.get(symbol))
        .ok_or_else(|| format!("没有 {upper} 的报价"))?;
    Ok(json!({
        "ok": true,
        "symbol": upper,
        "name": row.get("description").and_then(Value::as_str).unwrap_or(&upper),
        "price": row.get("mid").and_then(Value::as_f64).unwrap_or(0.0),
        "changePercent": row.get("dayDiffPercent").and_then(Value::as_f64).unwrap_or(0.0),
        "high": row.get("high").and_then(Value::as_f64).unwrap_or(0.0),
        "low": row.get("low").and_then(Value::as_f64).unwrap_or(0.0),
        "marketState": row.get("marketState").and_then(Value::as_str).unwrap_or("unknown"),
        "stale": row.get("stale").and_then(Value::as_bool).unwrap_or(false),
        "source": "biquote"
    }))
}

async fn stock_quote(client: &reqwest::Client, symbol: &str) -> Result<Value, String> {
    let secid = resolve_secid(client, symbol).await?;
    let url = format!(
        "https://82.push2.eastmoney.com/api/qt/stock/get?fltt=2&invt=2&secid={}&fields=f43,f44,f45,f46,f47,f48,f57,f58,f60,f86,f169,f170",
        secid
    );
    let body: Value = client
        .get(url)
        .send()
        .await
        .map_err(|e| format!("行情请求失败：{e}"))?
        .json()
        .await
        .map_err(|e| format!("行情解析失败：{e}"))?;
    let data = body
        .get("data")
        .ok_or_else(|| "没有查到这个股票".to_string())?;
    if data.is_null() {
        return Err("没有查到这个股票".into());
    }
    let price = data.get("f43").and_then(Value::as_f64).unwrap_or(0.0);
    if price <= 0.0 {
        return Err("这只股票暂时没有报价".into());
    }
    Ok(json!({
        "ok": true,
        "symbol": symbol,
        "secid": secid,
        "name": data.get("f58").and_then(Value::as_str).unwrap_or(symbol),
        "price": price,
        "changePercent": data.get("f170").and_then(Value::as_f64).unwrap_or(0.0),
        "high": data.get("f44").and_then(Value::as_f64).unwrap_or(0.0),
        "low": data.get("f45").and_then(Value::as_f64).unwrap_or(0.0),
        "source": "eastmoney"
    }))
}

async fn resolve_secid(client: &reqwest::Client, symbol: &str) -> Result<String, String> {
    let lower = symbol.to_ascii_lowercase();
    if let Some(code) = lower.strip_prefix("hk") {
        if code.len() == 5 && code.chars().all(|c| c.is_ascii_digit()) {
            return Ok(format!("116.{code}"));
        }
    }
    if let Some(code) = lower.strip_prefix("sh") {
        if code.len() == 6 && code.chars().all(|c| c.is_ascii_digit()) {
            return Ok(format!("1.{code}"));
        }
    }
    if let Some(code) = lower
        .strip_prefix("sz")
        .or_else(|| lower.strip_prefix("bj"))
    {
        if code.len() == 6 && code.chars().all(|c| c.is_ascii_digit()) {
            return Ok(format!("0.{code}"));
        }
    }
    if symbol.chars().count() == 6 && symbol.chars().all(|c| c.is_ascii_digit()) {
        let prefix = if symbol.starts_with('6') { "1" } else { "0" };
        return Ok(format!("{prefix}.{symbol}"));
    }
    let query = lower.strip_prefix("us").unwrap_or(symbol);
    let rows = eastmoney_search(client, query).await?;
    if lower.starts_with("us") {
        for row in &rows {
            if let Some(id) = row.get("QuoteID").and_then(Value::as_str) {
                if row.get("Classify").and_then(Value::as_str) == Some("UsStock") {
                    return Ok(id.to_string());
                }
            }
        }
    }
    rows.iter()
        .find_map(|row| row.get("QuoteID").and_then(Value::as_str))
        .map(str::to_string)
        .ok_or_else(|| format!("没有搜到 {symbol}"))
}

async fn eastmoney_search(client: &reqwest::Client, query: &str) -> Result<Vec<Value>, String> {
    let body: Value = client
        .get("https://searchapi.eastmoney.com/api/suggest/get")
        .query(&[
            ("input", query),
            ("type", "14"),
            ("token", "D43BF722C8E33BDC906FB84D85E326E8"),
            ("count", "10"),
        ])
        .send()
        .await
        .map_err(|e| format!("搜索失败：{e}"))?
        .json()
        .await
        .map_err(|e| format!("搜索解析失败：{e}"))?;
    Ok(body
        .pointer("/QuotationCodeTable/Data")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    #[ignore = "需要网络"]
    fn live_market_quote() {
        let stock = tauri::async_runtime::block_on(market_quote("sh600519")).expect("stock");
        assert_eq!(stock["ok"], true);
        let global = tauri::async_runtime::block_on(market_quote("XAUUSD")).expect("global");
        assert_eq!(global["ok"], true);
    }
}
