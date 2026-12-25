//! 待办：一份用户级清单，落在应用数据目录的 todos.json。
//!
//! 对齐 dsh-pet 的字段与排序：正文 + 可选到期时间、创建/更新时间、完成时间、上次提醒时间。
//! 前端负责交互与提醒节奏，Rust 只做校验、排序与原子写；读旧格式（裸数组 / snake_case）时自动迁移。

use std::collections::HashSet;
use std::path::PathBuf;
use std::sync::Mutex;
static WRITES: Mutex<()> = Mutex::new(());
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter};

const TODO_FILE_VERSION: u32 = 1;
const TODO_TEXT_MAX: usize = 200;
const TODO_LIST_MAX: usize = 200;

#[derive(Clone, Serialize, Deserialize, PartialEq, Eq, Debug)]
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
    #[serde(default)]
    revision: u64,
    todos: Vec<Todo>,
}

#[derive(Deserialize)]
pub struct TodoChange {
    before: Option<Todo>,
    after: Option<Todo>,
}
#[derive(Clone, Serialize)]
pub struct TodoSnapshot {
    revision: u64,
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
    let text = todo.text.trim().to_string();
    if text.is_empty() {
        return None;
    }
    todo.text = text;
    if !valid_id(&todo.id) {
        todo.id = fallback_id;
    }
    let now = now_ms();
    if todo.created_at <= 0 || todo.created_at > now {
        todo.created_at = 1;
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

fn parse(raw: &str) -> Result<TodoSnapshot, String> {
    let data = if raw.trim_start().starts_with('[') {
        TodoFile {
            version: 1,
            revision: 0,
            todos: serde_json::from_str(raw).map_err(|_| "旧版待办格式损坏，未覆盖")?,
        }
    } else {
        serde_json::from_str::<TodoFile>(raw).map_err(|_| "待办文件不完整，未覆盖")?
    };
    if data.version > TODO_FILE_VERSION {
        return Err("待办文件版本较新，请更新应用".into());
    }
    let mut todos = Vec::new();
    let mut seen = HashSet::new();
    for (index, todo) in data.todos.into_iter().enumerate() {
        let item =
            normalize(todo, format!("legacy-{index}")).ok_or("待办正文为空，请检查旧数据")?;
        if !seen.insert(item.id.clone()) {
            return Err("待办编号重复，未覆盖".into());
        }
        todos.push(item);
    }
    Ok(TodoSnapshot {
        revision: data.revision,
        todos: sort_todos(todos),
    })
}

fn read(app: &AppHandle) -> Result<TodoSnapshot, String> {
    match std::fs::read_to_string(path(app)?) {
        Ok(raw) => parse(&raw),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(TodoSnapshot {
            revision: 0,
            todos: Vec::new(),
        }),
        Err(e) => Err(format!("无法读取待办：{e}")),
    }
}

pub fn load(app: &AppHandle) -> Result<Vec<Todo>, String> {
    read(app).map(|s| s.todos)
}

fn validate_text(text: &str) -> Result<(), String> {
    if text.trim().is_empty() {
        return Err("待办正文不能为空".into());
    }
    if text.trim().chars().count() > TODO_TEXT_MAX {
        return Err("待办正文最多 200 字，未保存".into());
    }
    Ok(())
}

// 同一批修改要么全部成功，要么保持原样。只比较修改过的条目，其他窗口的新增不受影响。
fn merge(mut current: TodoSnapshot, changes: Vec<TodoChange>) -> Result<TodoSnapshot, String> {
    let size = current.todos.len();
    let mut seen = HashSet::new();
    for change in changes {
        let id = change
            .before
            .as_ref()
            .or(change.after.as_ref())
            .ok_or("待办变更缺少内容")?
            .id
            .clone();
        if !valid_id(&id) || !seen.insert(id.clone()) {
            return Err("待办编号无效或重复".into());
        }
        let index = current.todos.iter().position(|v| v.id == id);
        if index.map(|i| &current.todos[i]) != change.before.as_ref() {
            return Err("这条待办已在其他窗口变更，请核对最新内容后再试".into());
        }
        if let Some(after) = change.after {
            if after.id != id {
                return Err("不能更改待办编号".into());
            }
            validate_text(&after.text)?;
            let next = normalize(after, id).ok_or("待办内容无效")?;
            if let Some(i) = index {
                current.todos[i] = next
            } else {
                current.todos.push(next)
            }
        } else if let Some(i) = index {
            current.todos.remove(i);
        }
    }
    if current.todos.len() > TODO_LIST_MAX && current.todos.len() >= size {
        return Err("待办最多 200 条，请先清除已完成项".into());
    }
    current.todos = sort_todos(current.todos);
    current.revision = current.revision.checked_add(1).ok_or("待办版本异常")?;
    Ok(current)
}

fn write(
    app: &AppHandle,
    current: TodoSnapshot,
    changes: Vec<TodoChange>,
) -> Result<TodoSnapshot, String> {
    let next = merge(current, changes)?;
    let file = TodoFile {
        version: TODO_FILE_VERSION,
        revision: next.revision,
        todos: next.todos.clone(),
    };
    let json = serde_json::to_string_pretty(&file).map_err(|e| e.to_string())?;
    let path = path(app)?;
    let temp = path.with_extension("json.tmp");
    std::fs::write(&temp, json).map_err(|e| format!("保存待办失败：{e}"))?;
    std::fs::rename(&temp, &path).map_err(|e| format!("保存待办失败：{e}"))?;
    let _ = app.emit("todos-changed", &next);
    Ok(next)
}

/// 供 AI 工具调用：新增一条待办。due_at 是 epoch ms，可为空。
pub fn add_todo(app: &AppHandle, text: &str, due_at: Option<i64>) -> Result<Todo, String> {
    validate_text(text)?;
    let _lock = WRITES.lock().map_err(|_| "待办写入暂不可用")?;
    let text = text.trim().to_string();
    let now = now_ms();
    let current = read(app)?;
    let list = &current.todos;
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
    write(
        app,
        current,
        vec![TodoChange {
            before: None,
            after: Some(todo.clone()),
        }],
    )?;
    Ok(todo)
}

/// 供 AI 工具调用：按 id 完成一条待办；返回完成后的条目。
pub fn complete_todo(app: &AppHandle, id: &str) -> Result<Todo, String> {
    let _lock = WRITES.lock().map_err(|_| "待办写入暂不可用")?;
    let current = read(app)?;
    let before = current
        .todos
        .iter()
        .find(|t| t.id == id)
        .cloned()
        .ok_or("找不到这条待办")?;
    let mut todo = before.clone();
    let now = now_ms();
    todo.done = true;
    todo.completed_at = Some(now);
    todo.updated_at = now;
    write(
        app,
        current,
        vec![TodoChange {
            before: Some(before),
            after: Some(todo.clone()),
        }],
    )?;
    Ok(todo)
}

#[tauri::command]
pub fn todos_get(app: AppHandle) -> Result<TodoSnapshot, String> {
    read(&app)
}

#[tauri::command]
pub fn todos_save(app: AppHandle, changes: Vec<TodoChange>) -> Result<TodoSnapshot, String> {
    let _lock = WRITES.lock().map_err(|_| "待办写入暂不可用")?;
    write(&app, read(&app)?, changes)
}

#[cfg(test)]
mod tests {
    use super::{merge, parse, sort_todos, Todo, TodoChange, TodoSnapshot};
    fn insert(todo: Todo) -> TodoChange {
        TodoChange {
            before: None,
            after: Some(todo),
        }
    }
    #[test]
    fn keeps_changes_from_two_windows_and_blocks_stale_edits() {
        let a = todo("a", "原始", None, false, 2, None);
        let b = todo("b", "窗口二新增", None, false, 3, None);
        let first = TodoSnapshot {
            revision: 4,
            todos: vec![a.clone()],
        };
        let second = merge(first, vec![insert(b.clone())]).unwrap();
        let mut done = a.clone();
        done.done = true;
        done.completed_at = Some(4);
        let last = merge(
            second,
            vec![TodoChange {
                before: Some(a.clone()),
                after: Some(done),
            }],
        )
        .unwrap();
        assert_eq!(last.revision, 6);
        assert_eq!(last.todos[0], b);
        assert!(last.todos[1].done);
        assert!(merge(
            last,
            vec![TodoChange {
                before: Some(a),
                after: None
            }]
        )
        .is_err());
    }
    #[test]
    fn rejects_overflow_without_truncating_existing_records() {
        let items: Vec<_> = (0..200)
            .map(|i| todo(&i.to_string(), "原文", None, false, 2, None))
            .collect();
        let snapshot = TodoSnapshot {
            revision: 1,
            todos: items,
        };
        assert!(merge(
            snapshot.clone(),
            vec![insert(todo("x", "第201条", None, false, 3, None))]
        )
        .is_err());
        let old = snapshot.todos[0].clone();
        assert!(merge(
            snapshot.clone(),
            vec![TodoChange {
                before: Some(old),
                after: Some(todo("0", &"字".repeat(201), None, false, 3, None))
            }]
        )
        .is_err());
        assert_eq!(snapshot.todos.len(), 200);
    }
    #[test]
    fn migration_preserves_large_legacy_files_and_rejects_damage() {
        let records: Vec<_> = (0..201)
            .map(|i| todo(&i.to_string(), "旧数据", None, false, 2, None))
            .collect();
        let raw = serde_json::to_string(&records).unwrap();
        assert_eq!(parse(&raw).unwrap().todos.len(), 201);
        assert!(parse("[{}]").is_err());
        assert!(parse("bad json").is_err());
    }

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
