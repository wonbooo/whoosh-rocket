//! 待办：一份用户级清单，落在应用数据目录的 todos.json。
//!
//! 对齐 dsh-pet 的字段与排序：正文 + 可选到期时间、创建/更新时间、完成时间、上次提醒时间。
//! 前端负责交互与提醒节奏，Rust 只做校验、排序与原子写；读旧格式（裸数组 / snake_case）时自动迁移。

use std::collections::HashSet;
use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::{AppHandle, Emitter};

const TODO_FILE_VERSION: u32 = 1;
const TODO_TEXT_MAX: usize = 200;
const TODO_LIST_MAX: usize = 200;

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Todo {
    pub id: String,
    pub text: String,
    #[serde(default, alias = "due_at")]
    pub due_at: Option<i64>,
    #[serde(default)]
    pub done: bool,
    #[serde(default, alias = "created_at")]
    pub created_at: i64,
    #[serde(default, alias = "updated_at")]
    pub updated_at: i64,
    #[serde(default, alias = "completed_at", alias = "done_at")]
    pub completed_at: Option<i64>,
    #[serde(default, alias = "last_reminded_at")]
    pub last_reminded_at: Option<i64>,
    /// 手动排序位置；全部为 None 时按到期时间自动排序。拖动后由前端写入。
    #[serde(default)]
    pub order: Option<i64>,
}

#[derive(Serialize, Deserialize)]
struct TodoFile {
    version: u32,
    todos: Vec<Todo>,
}

fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

fn path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(crate::ai::data_dir(app)?.join("todos.json"))
}

fn valid_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 64
        && id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
}

/// 读一条：不合法返回 None；缺时间戳时补当前时间；已完成必须有完成时间。
fn normalize(mut todo: Todo, fallback_id: String) -> Option<Todo> {
    let text: String = todo.text.trim().chars().take(TODO_TEXT_MAX).collect();
    if text.is_empty() {
        return None;
    }
    todo.text = text;
    if !valid_id(&todo.id) {
        todo.id = fallback_id;
    }
    let now = now_ms();
    if todo.created_at <= 0 || todo.created_at > now {
        todo.created_at = now;
    }
    if todo.updated_at <= 0 || todo.updated_at < todo.created_at {
        todo.updated_at = todo.created_at;
    }
    if todo.done {
        todo.completed_at = Some(todo.completed_at.unwrap_or(todo.updated_at).min(now));
    } else {
        todo.completed_at = None;
    }
    todo.last_reminded_at = todo.last_reminded_at.filter(|at| *at > 0);
    todo.order = todo.order.filter(|order| *order >= 0 && *order < 100_000);
    Some(todo)
}

pub fn sort_todos(mut todos: Vec<Todo>) -> Vec<Todo> {
    let manual = todos.iter().any(|todo| todo.order.is_some());
    todos.sort_by(|a, b| {
        if a.done != b.done {
            return if a.done {
                std::cmp::Ordering::Greater
            } else {
                std::cmp::Ordering::Less
            };
        }
        if a.done {
            return b
                .completed_at
                .unwrap_or(0)
                .cmp(&a.completed_at.unwrap_or(0));
        }
        if manual {
            let a_order = a.order.unwrap_or(i64::MAX);
            let b_order = b.order.unwrap_or(i64::MAX);
            if a_order != b_order {
                return a_order.cmp(&b_order);
            }
        }
        let a_due = a.due_at.unwrap_or(i64::MAX);
        let b_due = b.due_at.unwrap_or(i64::MAX);
        if a_due != b_due {
            return a_due.cmp(&b_due);
        }
        a.created_at.cmp(&b.created_at)
    });
    todos
}

/// 读文件：兼容旧的裸数组与 snake_case 字段；坏条目逐条跳过。
pub fn load(app: &AppHandle) -> Vec<Todo> {
    let Ok(file) = path(app) else {
        return Vec::new();
    };
    let Ok(raw) = std::fs::read_to_string(file) else {
        return Vec::new();
    };
    let Ok(value) = serde_json::from_str::<Value>(&raw) else {
        return Vec::new();
    };
    let list = if value.is_array() {
        value.as_array().cloned().unwrap_or_default()
    } else {
        value
            .get("todos")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default()
    };
    let mut todos = Vec::new();
    let mut seen = HashSet::new();
    for (index, item) in list.into_iter().take(TODO_LIST_MAX).enumerate() {
        let Ok(todo) = serde_json::from_value::<Todo>(item) else {
            continue;
        };
        let Some(todo) = normalize(todo, format!("todo-{}-{index}", now_ms())) else {
            continue;
        };
        if !seen.insert(todo.id.clone()) {
            continue;
        }
        todos.push(todo);
    }
    sort_todos(todos)
}

fn save(app: &AppHandle, todos: &[Todo]) -> Result<Vec<Todo>, String> {
    let mut cleaned = Vec::new();
    let mut seen = HashSet::new();
    let now = now_ms();
    for (index, todo) in todos.iter().take(TODO_LIST_MAX).enumerate() {
        let Some(todo) = normalize(todo.clone(), format!("todo-{now}-{index}")) else {
            continue;
        };
        if !seen.insert(todo.id.clone()) {
            continue;
        }
        cleaned.push(todo);
    }
    let cleaned = sort_todos(cleaned);
    let file = TodoFile {
        version: TODO_FILE_VERSION,
        todos: cleaned.clone(),
    };
    let json = serde_json::to_string_pretty(&file).map_err(|e| e.to_string())?;
    let path = path(app)?;
    let temp = path.with_extension("json.tmp");
    std::fs::write(&temp, json).map_err(|e| format!("保存待办失败：{e}"))?;
    std::fs::rename(&temp, &path).map_err(|e| format!("保存待办失败：{e}"))?;
    // 多宠物窗口共享一份待办：保存后通知所有窗口刷新。
    let _ = app.emit("todos-changed", &cleaned);
    Ok(cleaned)
}

/// 供 AI 工具调用：新增一条待办。due_at 是 epoch ms，可为空。
pub fn add_todo(app: &AppHandle, text: &str, due_at: Option<i64>) -> Result<Todo, String> {
    let text: String = text.trim().chars().take(TODO_TEXT_MAX).collect();
    if text.is_empty() {
        return Err("待办正文不能为空".into());
    }
    let now = now_ms();
    let mut list = load(app);
    let id = format!("todo-ai-{now}-{}", list.len());
    let manual = list.iter().any(|item| item.order.is_some());
    let order = manual.then(|| {
        list.iter()
            .filter_map(|item| item.order)
            .max()
            .unwrap_or(-1)
            .saturating_add(1)
    });
    let todo = Todo {
        id,
        text,
        due_at,
        done: false,
        created_at: now,
        updated_at: now,
        completed_at: None,
        last_reminded_at: None,
        order,
    };
    list.push(todo.clone());
    let saved = save(app, &list)?;
    saved
        .into_iter()
        .find(|item| item.id == todo.id)
        .ok_or_else(|| "待办保存后丢失".to_string())
}

/// 供 AI 工具调用：按 id 完成一条待办；返回完成后的条目。
pub fn complete_todo(app: &AppHandle, id: &str) -> Result<Todo, String> {
    let mut list = load(app);
    let now = now_ms();
    let mut found = None;
    for todo in &mut list {
        if todo.id == id {
            todo.done = true;
            todo.completed_at = Some(now);
            todo.updated_at = now;
            found = Some(todo.clone());
            break;
        }
    }
    let todo = found.ok_or_else(|| format!("找不到待办：{id}"))?;
    save(app, &list)?;
    Ok(todo)
}

#[tauri::command]
pub fn todos_get(app: AppHandle) -> Vec<Todo> {
    load(&app)
}

/// 整份保存（前端串行调用）；返回校验、排序后的清单，前端以此为准。
#[tauri::command]
pub fn todos_save(app: AppHandle, todos: Vec<Todo>) -> Result<Vec<Todo>, String> {
    save(&app, &todos)
}

#[cfg(test)]
mod tests {
    use super::{sort_todos, Todo};

    fn todo(
        id: &str,
        text: &str,
        due: Option<i64>,
        done: bool,
        created: i64,
        completed: Option<i64>,
    ) -> Todo {
        Todo {
            id: id.into(),
            text: text.into(),
            due_at: due,
            done,
            created_at: created,
            updated_at: created,
            completed_at: completed,
            last_reminded_at: None,
            order: None,
        }
    }

    #[test]
    fn sorts_pending_by_due_then_done_recent_first() {
        let list = vec![
            todo("a", "无期限", None, false, 1, None),
            todo("b", "后", Some(200), false, 1, None),
            todo("c", "先", Some(100), false, 1, None),
            todo("d", "完成早", None, true, 1, Some(10)),
            todo("e", "完成晚", None, true, 1, Some(20)),
        ];
        let sorted = sort_todos(list);
        let ids: Vec<&str> = sorted.iter().map(|todo| todo.id.as_str()).collect();
        assert_eq!(ids, ["c", "b", "a", "e", "d"]);
    }

    #[test]
    fn manual_order_wins_over_due_date() {
        let mut a = todo("a", "后", Some(200), false, 1, None);
        let mut b = todo("b", "先", Some(100), false, 1, None);
        a.order = Some(2);
        b.order = Some(1);
        let sorted = sort_todos(vec![a, b]);
        let ids: Vec<&str> = sorted.iter().map(|todo| todo.id.as_str()).collect();
        assert_eq!(ids, ["b", "a"]);
    }
}
