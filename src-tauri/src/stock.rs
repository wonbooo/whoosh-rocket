//! 股票搜索：东方财富 suggest 优先，腾讯 smartbox 兜底。
//!
//! 东方财富能搜 A 股、ETF、指数、港股、美股；腾讯只兜底 A 股。
//! 返回 `symbol`（腾讯代码）、`secid`（东财代码）和 `kind`，前端按品种路由报价/K线。

use std::collections::HashSet;
use std::time::Duration;

use serde::Serialize;
use serde_json::Value;

const EASTMONEY_URL: &str = "https://searchapi.eastmoney.com/api/suggest/get";
const EASTMONEY_TOKEN: &str = "D43BF722C8E33BDC906FB84D85E326E8";
const TENCENT_URL: &str = "https://smartbox.gtimg.cn/s3/";
const MAX_RESULTS: usize = 12;

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StockSearchItem {
    pub symbol: String,
    pub code: String,
    pub name: String,
    pub market: String,
    pub kind: String,
    pub secid: String,
    pub currency: String,
}

#[tauri::command]
pub async fn stock_search(
    app: tauri::AppHandle,
    query: String,
) -> Result<Vec<StockSearchItem>, String> {
    if !crate::desktop::market_enabled(&app) {
        return Err("行情未启用或已暂停".into());
    }
    search(query).await
}
async fn search(query: String) -> Result<Vec<StockSearchItem>, String> {
    let text = query.trim().to_string();
    if text.is_empty() {
        return Ok(Vec::new());
    }
    if text.chars().count() > 32 {
        return Err("搜索词太长".into());
    }
    let client = reqwest::Client::builder()
        .user_agent("deskling/0.1")
        .connect_timeout(Duration::from_secs(6))
        .timeout(Duration::from_secs(8))
        .build()
        .map_err(|e| format!("搜索客户端创建失败：{e}"))?;

    if let Ok(items) = search_eastmoney(&client, &text).await {
        if !items.is_empty() {
            return Ok(items);
        }
    }
    search_tencent(&client, &text).await
}

async fn search_eastmoney(
    client: &reqwest::Client,
    text: &str,
) -> Result<Vec<StockSearchItem>, String> {
    let response = client
        .get(EASTMONEY_URL)
        .query(&[
            ("input", text),
            ("type", "14"),
            ("token", EASTMONEY_TOKEN),
            ("count", "12"),
        ])
        .timeout(Duration::from_secs(4))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !response.status().is_success() {
        return Err(format!("搜索 HTTP {}", response.status()));
    }
    let body: Value = response.json().await.map_err(|e| e.to_string())?;
    Ok(parse_eastmoney(&body))
}

fn parse_eastmoney(body: &Value) -> Vec<StockSearchItem> {
    let Some(rows) = body
        .pointer("/QuotationCodeTable/Data")
        .and_then(Value::as_array)
    else {
        return Vec::new();
    };
    let mut out = Vec::new();
    let mut seen = HashSet::new();
    for row in rows {
        let code = row.get("Code").and_then(Value::as_str).unwrap_or("").trim();
        let name = row.get("Name").and_then(Value::as_str).unwrap_or("").trim();
        let quote_id = row
            .get("QuoteID")
            .and_then(Value::as_str)
            .unwrap_or("")
            .trim();
        let class = row.get("Classify").and_then(Value::as_str).unwrap_or("");
        let security = row
            .get("SecurityTypeName")
            .and_then(Value::as_str)
            .unwrap_or("");
        let Some(item) = classify(code, name, quote_id, class, security) else {
            continue;
        };
        if !seen.insert(item.symbol.clone()) {
            continue;
        }
        out.push(item);
        if out.len() >= MAX_RESULTS {
            break;
        }
    }
    out
}

fn classify(
    code: &str,
    name: &str,
    quote_id: &str,
    class: &str,
    security: &str,
) -> Option<StockSearchItem> {
    if code.is_empty() || quote_id.is_empty() {
        return None;
    }
    let a_share = class == "AStock" || security == "京A";
    let etf = class == "Fund" && (quote_id.starts_with("1.") || quote_id.starts_with("0."));
    let index = class == "Index" && (quote_id.starts_with("1.") || quote_id.starts_with("0."));
    let bond = class == "Bond" && (quote_id.starts_with("1.") || quote_id.starts_with("0."));
    let hk = class == "HK";
    let us = class == "UsStock";
    if !(a_share || etf || index || bond || hk || us) {
        return None;
    }
    if a_share || etf || index || bond {
        if code.len() != 6 || !code.chars().all(|c| c.is_ascii_digit()) {
            return None;
        }
        let market = a_market(quote_id, code);
        let kind = if a_share {
            "stock"
        } else if etf {
            "etf"
        } else if bond {
            "bond"
        } else {
            "index"
        };
        let prefix = market.to_ascii_lowercase();
        return Some(StockSearchItem {
            symbol: format!("{prefix}{code}"),
            code: code.to_string(),
            name: name.to_string(),
            market,
            kind: kind.to_string(),
            secid: quote_id.to_string(),
            currency: "CNY".into(),
        });
    }
    if hk {
        let code = code.to_string();
        return Some(StockSearchItem {
            symbol: format!("hk{code}"),
            code,
            name: name.to_string(),
            market: "HK".into(),
            kind: "hk".into(),
            secid: quote_id.to_string(),
            currency: "HKD".into(),
        });
    }
    // 美股里混着债券/权证（如 AAPL22），只留普通字母代码。
    if !code
        .chars()
        .all(|c| c.is_ascii_alphabetic() || c == '.' || c == '-')
    {
        return None;
    }
    let code = code.to_ascii_uppercase();
    Some(StockSearchItem {
        symbol: format!("us{code}"),
        code,
        name: name.to_string(),
        market: "US".into(),
        kind: "us".into(),
        secid: quote_id.to_string(),
        currency: "USD".into(),
    })
}

fn a_market(quote_id: &str, code: &str) -> String {
    if quote_id.starts_with("1.") {
        return "SH".into();
    }
    if code.starts_with('4') || code.starts_with('8') || code.starts_with("92") {
        return "BJ".into();
    }
    "SZ".into()
}

async fn search_tencent(
    client: &reqwest::Client,
    text: &str,
) -> Result<Vec<StockSearchItem>, String> {
    let response = client
        .get(TENCENT_URL)
        .query(&[("q", text), ("t", "all")])
        .send()
        .await
        .map_err(|e| format!("搜索失败：{e}"))?;
    if !response.status().is_success() {
        return Err(format!("搜索 HTTP {}", response.status()));
    }
    let body = response
        .text()
        .await
        .map_err(|e| format!("搜索响应读取失败：{e}"))?;
    Ok(parse_tencent_search(&body))
}

fn parse_tencent_search(body: &str) -> Vec<StockSearchItem> {
    let Some(start) = body.find('"') else {
        return Vec::new();
    };
    let Some(end) = body.rfind('"') else {
        return Vec::new();
    };
    if end <= start {
        return Vec::new();
    }
    let inner = &body[start + 1..end];
    let mut out = Vec::new();
    let mut seen = HashSet::new();
    for entry in inner.split('^') {
        let fields: Vec<&str> = entry.split('~').collect();
        if fields.len() < 5 {
            continue;
        }
        let prefix = fields[0].trim();
        let code = fields[1].trim();
        let kind = fields[4].trim();
        let market = match prefix {
            "sh" => "SH",
            "sz" => "SZ",
            "bj" => "BJ",
            _ => continue,
        };
        if code.len() != 6 || !code.chars().all(|c| c.is_ascii_digit()) {
            continue;
        }
        if !kind.starts_with("GP-A") {
            continue;
        }
        let symbol = format!("{prefix}{code}");
        if !seen.insert(symbol.clone()) {
            continue;
        }
        let secid = format!("{}.{}", if market == "SH" { 1 } else { 0 }, code);
        out.push(StockSearchItem {
            symbol,
            code: code.to_string(),
            name: unescape_unicode(fields[2].trim()),
            market: market.to_string(),
            kind: "stock".into(),
            secid,
            currency: "CNY".into(),
        });
        if out.len() >= MAX_RESULTS {
            break;
        }
    }
    out
}

fn unescape_unicode(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut chars = input.chars().peekable();
    while let Some(ch) = chars.next() {
        if ch != '\\' || chars.peek() != Some(&'u') {
            out.push(ch);
            continue;
        }
        chars.next();
        let hex: String = chars.by_ref().take(4).collect();
        match u32::from_str_radix(&hex, 16).ok().and_then(char::from_u32) {
            Some(decoded) => out.push(decoded),
            None => {
                out.push_str("\\u");
                out.push_str(&hex);
            }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn keeps_a_shares_and_bj_but_drops_unrelated() {
        let body = json!({
            "QuotationCodeTable": {
                "Data": [
                    {"Code":"600519","Name":"贵州茅台","QuoteID":"1.600519","Classify":"AStock","SecurityTypeName":"沪A"},
                    {"Code":"920870","Name":"恒进感应","QuoteID":"0.920870","Classify":"NEEQ","SecurityTypeName":"京A"},
                    {"Code":"000001","Name":"上证指数","QuoteID":"1.000001","Classify":"Index","SecurityTypeName":"指数"},
                    {"Code":"00700","Name":"腾讯控股","QuoteID":"116.00700","Classify":"HK","SecurityTypeName":"港股"},
                    {"Code":"AAPL","Name":"苹果","QuoteID":"105.AAPL","Classify":"UsStock","SecurityTypeName":"美股"},
                    {"Code":"AAPL22","Name":"Apple Notes","QuoteID":"105.AAPL22","Classify":"UsStock","SecurityTypeName":"美股"},
                    {"Code":"510300","Name":"沪深300ETF","QuoteID":"1.510300","Classify":"Fund","SecurityTypeName":"基金"},
                    {"Code":"127045","Name":"牧原转债","QuoteID":"0.127045","Classify":"Bond","SecurityTypeName":"债券"},
                    {"Code":"00700","Name":"腾讯控股","QuoteID":"116.00700","Classify":"HK","SecurityTypeName":"港股"}
                ]
            }
        });
        let items = parse_eastmoney(&body);
        let symbols: Vec<&str> = items.iter().map(|item| item.symbol.as_str()).collect();
        assert!(symbols.contains(&"sh600519"));
        assert!(symbols.contains(&"bj920870"));
        assert!(symbols.contains(&"sh000001"));
        assert!(symbols.contains(&"hk00700"));
        assert!(symbols.contains(&"usAAPL"));
        assert!(symbols.contains(&"sh510300"));
        assert!(symbols.contains(&"sz127045"));
        assert!(!symbols.contains(&"usAAPL22"));
        assert_eq!(
            symbols
                .iter()
                .filter(|symbol| **symbol == "hk00700")
                .count(),
            1
        );
        assert_eq!(
            items
                .iter()
                .find(|item| item.symbol == "sh510300")
                .map(|item| item.kind.as_str()),
            Some("etf")
        );
        assert_eq!(
            items
                .iter()
                .find(|item| item.symbol == "usAAPL")
                .map(|item| item.secid.as_str()),
            Some("105.AAPL")
        );
        assert_eq!(
            items
                .iter()
                .find(|item| item.symbol == "sz127045")
                .map(|item| item.kind.as_str()),
            Some("bond")
        );
    }

    #[test]
    fn parses_tencent_hint() {
        let body = r#"v_hint="sh~600519~贵州茅台~gzmt~GP-A^sz~000001~平安银行~payh~GP-A""#;
        let items = parse_tencent_search(body);
        assert_eq!(items.len(), 2);
        assert_eq!(items[0].symbol, "sh600519");
        assert_eq!(items[0].name, "贵州茅台");
        assert_eq!(items[1].symbol, "sz000001");
        assert_eq!(items[1].name, "平安银行");
    }

    #[test]
    fn unescapes_chinese_codepoints() {
        let escaped = concat!("\\u", "8d35", "\\u", "5dde", "\\u", "8305", "\\u", "53f0");
        assert_eq!(unescape_unicode(escaped), "贵州茅台");
    }

    #[test]
    #[ignore = "需要网络"]
    fn live_search_smoke() {
        let items =
            tauri::async_runtime::block_on(search("平安银行".into())).expect("search failed");
        assert!(items.iter().any(|item| item.symbol == "sz000001"));
        let bj = tauri::async_runtime::block_on(search("920870".into())).expect("bj search failed");
        assert!(bj.iter().any(|item| item.symbol == "bj920870"));
        let hk = tauri::async_runtime::block_on(search("00700".into())).expect("hk search failed");
        assert!(hk.iter().any(|item| item.symbol == "hk00700"));
        let us = tauri::async_runtime::block_on(search("AAPL".into())).expect("us search failed");
        assert!(us.iter().any(|item| item.symbol == "usAAPL"));
        let etf =
            tauri::async_runtime::block_on(search("510300".into())).expect("etf search failed");
        assert!(etf.iter().any(|item| item.symbol == "sh510300"));
    }
}
