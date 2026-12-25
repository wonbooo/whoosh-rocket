//! 长期记忆：把模型标记 `[记住: …]` 的短事实存到 `memory.json`。
//! 检索用关键词 2-gram 命中打分，不依赖向量库；数据只在本机。

use std::collections::HashSet;
use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tauri::AppHandle;

use crate::ai::data_dir;

const MAX_ENTRIES: usize = 500;
const MAX_TEXT_CHARS: usize = 500;

fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

fn memory_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(data_dir(app)?.join("memory.json"))
}

/// 一条长期记忆。
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MemoryEntry {
    pub id: String,
    pub text: String,
    #[serde(default)]
    pub source: String,
    #[serde(default)]
    pub created_at: i64,
}

fn load(app: &AppHandle) -> Vec<MemoryEntry> {
    let Ok(path) = memory_path(app) else {
        return Vec::new();
    };
    let Ok(text) = std::fs::read_to_string(path) else {
        return Vec::new();
    };
    serde_json::from_str(&text).unwrap_or_default()
}

fn save(app: &AppHandle, entries: &[MemoryEntry]) -> Result<(), String> {
    let path = memory_path(app)?;
    let text = serde_json::to_string_pretty(entries).map_err(|error| error.to_string())?;
    std::fs::write(path, text).map_err(|error| format!("写入长期记忆失败：{error}"))
}

/// 关键词分词：英文/数字按词，中文按相邻两字。
fn tokens(query: &str) -> Vec<String> {
    let lower = query.to_lowercase();
    let mut tokens = Vec::new();
    let mut ascii = String::new();
    let mut cjk: Vec<char> = Vec::new();

    let flush_ascii = |buffer: &mut String, out: &mut Vec<String>| {
        if buffer.chars().count() >= 2 {
            out.push(buffer.clone());
        }
        buffer.clear();
    };
    let push_cjk = |chars: &[char], out: &mut Vec<String>| {
        if chars.len() >= 2 {
            let pair: String = chars[chars.len() - 2..].iter().collect();
            out.push(pair);
        }
    };
    // 单字查询（如「猫」）没有 bigram，补一个单字 token；多字查询靠 bigram 已经够。
    let flush_cjk = |chars: &mut Vec<char>, out: &mut Vec<String>| {
        if chars.len() == 1 {
            out.push(chars[0].to_string());
        }
        chars.clear();
    };

    for ch in lower.chars() {
        if ch.is_ascii_alphanumeric() {
            flush_cjk(&mut cjk, &mut tokens);
            ascii.push(ch);
        } else if ('\u{4e00}'..='\u{9fff}').contains(&ch) {
            flush_ascii(&mut ascii, &mut tokens);
            cjk.push(ch);
            push_cjk(&cjk, &mut tokens);
        } else {
            flush_ascii(&mut ascii, &mut tokens);
            flush_cjk(&mut cjk, &mut tokens);
        }
    }
    flush_ascii(&mut ascii, &mut tokens);
    flush_cjk(&mut cjk, &mut tokens);

    let mut seen = HashSet::new();
    tokens.retain(|token| seen.insert(token.clone()));
    tokens
}

/// 按关键词命中打分，再按时间排序；空查询返回最近记忆。
fn search(entries: &[MemoryEntry], query: &str, limit: usize) -> Vec<MemoryEntry> {
    let words = tokens(query);
    let mut scored: Vec<(i64, MemoryEntry)> = entries
        .iter()
        .filter_map(|entry| {
            if words.is_empty() {
                return Some((0, entry.clone()));
            }
            let hay = entry.text.to_lowercase();
            let score: i64 = words
                .iter()
                .filter(|word| hay.contains(word.as_str()))
                .map(|word| word.chars().count() as i64)
                .sum();
            (score > 0).then_some((score, entry.clone()))
        })
        .collect();
    scored.sort_by(|a, b| {
        b.0.cmp(&a.0)
            .then_with(|| b.1.created_at.cmp(&a.1.created_at))
    });
    scored
        .into_iter()
        .take(limit.clamp(1, 20))
        .map(|(_, entry)| entry)
        .collect()
}

#[tauri::command]
pub fn memory_list(app: AppHandle) -> Vec<MemoryEntry> {
    let mut entries = load(&app);
    entries.sort_by_key(|item| std::cmp::Reverse(item.created_at));
    entries
}

#[tauri::command]
pub fn memory_search(app: AppHandle, query: String, limit: Option<usize>) -> Vec<MemoryEntry> {
    search(&load(&app), &query, limit.unwrap_or(6))
}

#[tauri::command]
pub fn memory_add(
    app: AppHandle,
    text: String,
    source: Option<String>,
) -> Result<MemoryEntry, String> {
    let text = text.trim().chars().take(MAX_TEXT_CHARS).collect::<String>();
    if text.is_empty() {
        return Err("记忆内容不能为空".to_string());
    }
    let source = source
        .unwrap_or_else(|| "manual".to_string())
        .trim()
        .chars()
        .take(32)
        .collect::<String>();
    let mut entries = load(&app);
    let lower = text.to_lowercase();
    if let Some(existing) = entries
        .iter_mut()
        .find(|entry| entry.text.to_lowercase() == lower)
    {
        existing.created_at = now_ms();
        existing.source = source;
        let entry = existing.clone();
        save(&app, &entries)?;
        return Ok(entry);
    }
    let entry = MemoryEntry {
        id: format!("{}-{}", now_ms(), rand::random::<u32>()),
        text,
        source,
        created_at: now_ms(),
    };
    entries.push(entry.clone());
    if entries.len() > MAX_ENTRIES {
        let drop = entries.len() - MAX_ENTRIES;
        entries.drain(..drop);
    }
    save(&app, &entries)?;
    Ok(entry)
}

#[tauri::command]
pub fn memory_delete(app: AppHandle, id: String) -> Result<(), String> {
    let mut entries = load(&app);
    entries.retain(|entry| entry.id != id);
    save(&app, &entries)
}

#[tauri::command]
pub fn memory_clear(app: AppHandle) -> Result<(), String> {
    save(&app, &[])
}

#[cfg(test)]
mod tests {
    use super::*;

    fn entry(id: &str, text: &str, created_at: i64) -> MemoryEntry {
        MemoryEntry {
            id: id.to_string(),
            text: text.to_string(),
            source: "test".to_string(),
            created_at,
        }
    }

    #[test]
    fn tokens_mix_cjk_and_ascii() {
        let values = tokens("我叫 Wei，喜欢猫");
        assert!(values.contains(&"我叫".to_string()));
        assert!(values.contains(&"喜欢".to_string()));
        assert!(values.contains(&"wei".to_string()));
    }

    #[test]
    fn search_ranks_matching_entries() {
        let entries = vec![
            entry("1", "主人喜欢猫", 1),
            entry("2", "主人住在杭州", 2),
            entry("3", "周末去爬山", 3),
        ];
        let hits = search(&entries, "猫", 6);
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].text, "主人喜欢猫");
    }

    #[test]
    fn empty_query_returns_recent_first() {
        let entries = vec![entry("1", "旧", 1), entry("2", "新", 2)];
        let hits = search(&entries, "", 6);
        assert_eq!(hits[0].text, "新");
    }
}
