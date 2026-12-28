use rusqlite::{params, Connection};
use std::path::{Path, PathBuf};

const SCHEMA: &str = "
PRAGMA secure_delete=ON;
CREATE TABLE IF NOT EXISTS kv (
  namespace TEXT NOT NULL,
  key TEXT NOT NULL,
  value TEXT NOT NULL,
  PRIMARY KEY (namespace, key)
);
";

#[derive(serde::Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RecordChange {
    pub namespace: String,
    pub key: String,
    pub expected: Option<String>,
    pub value: Option<String>,
}
#[derive(serde::Deserialize)]
#[serde(deny_unknown_fields)]
pub struct NamespaceCheck {
    pub namespace: String,
    pub keys: Vec<String>,
}

pub struct Store {
    connection: Connection,
}

impl Store {
    pub fn open(path: &Path) -> Result<Self, String> {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).map_err(|err| err.to_string())?;
        }
        let connection = Connection::open(path).map_err(|err| err.to_string())?;
        connection
            .execute_batch(SCHEMA)
            .map_err(|err| err.to_string())?;
        Ok(Self { connection })
    }

    pub fn get(&self, namespace: &str, key: &str) -> Result<Option<String>, String> {
        let mut statement = self
            .connection
            .prepare("SELECT value FROM kv WHERE namespace = ?1 AND key = ?2")
            .map_err(|err| err.to_string())?;
        let mut rows = statement
            .query(params![namespace, key])
            .map_err(|err| err.to_string())?;
        match rows.next().map_err(|err| err.to_string())? {
            Some(row) => Ok(Some(row.get(0).map_err(|err| err.to_string())?)),
            None => Ok(None),
        }
    }

    pub fn put(&self, namespace: &str, key: &str, value: &str) -> Result<(), String> {
        self.connection
            .execute(
                "INSERT INTO kv (namespace, key, value) VALUES (?1, ?2, ?3)
         ON CONFLICT (namespace, key) DO UPDATE SET value = excluded.value",
                params![namespace, key, value],
            )
            .map(|_| ())
            .map_err(|err| err.to_string())
    }

    /// A version test and the associated update are a single SQLite operation.
    pub fn compare_exchange(
        &self,
        namespace: &str,
        key: &str,
        expected: Option<&str>,
        value: Option<&str>,
    ) -> Result<bool, String> {
        let affected = match (expected, value) {
            (None, Some(new)) => self.connection.execute(
                "INSERT OR IGNORE INTO kv (namespace,key,value) VALUES (?1,?2,?3)",
                params![namespace, key, new],
            ),
            (Some(old), Some(new)) => self.connection.execute(
                "UPDATE kv SET value=?4 WHERE namespace=?1 AND key=?2 AND value=?3",
                params![namespace, key, old, new],
            ),
            (Some(old), None) => self.connection.execute(
                "DELETE FROM kv WHERE namespace=?1 AND key=?2 AND value=?3",
                params![namespace, key, old],
            ),
            (None, None) => return self.get(namespace, key).map(|v| v.is_none()),
        }
        .map_err(|err| err.to_string())?;
        Ok(affected == 1)
    }

    pub fn commit_records(
        &self,
        changes: &[RecordChange],
        checks: &[NamespaceCheck],
    ) -> Result<bool, String> {
        let mut identity = None;
        let allowed = changes
            .iter()
            .map(|c| c.namespace.as_str())
            .chain(checks.iter().map(|c| c.namespace.as_str()))
            .all(|ns| {
                let Some((base, suffix)) = ns.split_once('@') else {
                    return false;
                };
                if suffix.is_empty() || identity.is_some_and(|s| s != suffix) {
                    return false;
                }
                identity = Some(suffix);
                matches!(
                    base,
                    "analysis"
                        | "procurement-office"
                        | "compatibility"
                        | "order-center"
                        | "order-batches"
                        | "supply"
                        | "rule-events"
                ) || base.strip_prefix("supply-file-").is_some_and(|id| {
                    !id.is_empty()
                        && id.len() <= 256
                        && id.bytes().all(|v| v.is_ascii_alphanumeric() || v == b'-')
                })
            });
        let mut seen = std::collections::HashSet::new();
        if changes.is_empty()
            || changes.len() > 20000
            || checks.len() > 2000
            || !allowed
            || changes
                .iter()
                .any(|c| c.key.is_empty() || !seen.insert((&c.namespace, &c.key)))
        {
            return Err("批量记录范围无效或账套不一致".into());
        }
        let tx = self
            .connection
            .unchecked_transaction()
            .map_err(|e| e.to_string())?;
        for check in checks {
            let mut statement = tx
                .prepare("SELECT key FROM kv WHERE namespace = ?1")
                .map_err(|e| e.to_string())?;
            let keys = statement
                .query_map([&check.namespace], |row| row.get::<_, String>(0))
                .map_err(|e| e.to_string())?
                .collect::<Result<std::collections::HashSet<_>, _>>()
                .map_err(|e| e.to_string())?;
            if keys.len() != check.keys.len() || check.keys.iter().any(|key| !keys.contains(key)) {
                return Ok(false);
            }
        }
        for c in changes {
            let ok = if c.expected == c.value {
                self.get(&c.namespace, &c.key)? == c.expected
            } else {
                self.compare_exchange(
                    &c.namespace,
                    &c.key,
                    c.expected.as_deref(),
                    c.value.as_deref(),
                )?
            };
            if !ok {
                return Ok(false);
            }
        }
        tx.commit().map_err(|e| e.to_string())?;
        Ok(true)
    }

    pub fn restore_office(
        &self,
        identity: &str,
        workspace: (Option<&str>, &str),
        office: (Option<&str>, &str),
    ) -> Result<bool, String> {
        let tx = self
            .connection
            .unchecked_transaction()
            .map_err(|e| e.to_string())?;
        if !self.compare_exchange(
            &format!("analysis@{identity}"),
            "workspace-v2",
            workspace.0,
            Some(workspace.1),
        )? || !self.compare_exchange(
            &format!("procurement-office@{identity}"),
            "office-v1",
            office.0,
            Some(office.1),
        )? {
            tx.rollback().map_err(|e| e.to_string())?;
            return Ok(false);
        }
        tx.commit().map_err(|e| e.to_string())?;
        Ok(true)
    }

    pub fn save_time(
        &self,
        namespace: &str,
        at: (&str, &str),
        date: (&str, &str),
    ) -> Result<(), String> {
        let tx = self
            .connection
            .unchecked_transaction()
            .map_err(|e| e.to_string())?;
        self.put(namespace, at.0, at.1)?;
        self.put(namespace, date.0, date.1)?;
        tx.commit().map_err(|e| e.to_string())
    }
    pub fn delete(&self, namespace: &str, key: &str) -> Result<(), String> {
        self.connection
            .execute(
                "DELETE FROM kv WHERE namespace = ?1 AND key = ?2",
                params![namespace, key],
            )
            .map(|_| ())
            .map_err(|err| err.to_string())
    }

    pub fn namespace_entries(&self, namespace: &str) -> Result<Vec<(String, String)>, String> {
        let mut statement = self
            .connection
            .prepare("SELECT key, value FROM kv WHERE namespace = ?1 ORDER BY key")
            .map_err(|err| err.to_string())?;
        let rows = statement
            .query_map(params![namespace], |row| Ok((row.get(0)?, row.get(1)?)))
            .map_err(|err| err.to_string())?;
        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|err| err.to_string())
    }
}

pub fn database_path(app_data_dir: &Path) -> PathBuf {
    app_data_dir.join("whoosh.db")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_store() -> (tempfile::TempDir, Store) {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(&database_path(dir.path())).unwrap();
        (dir, store)
    }

    #[test]
    fn restore_refuses_to_overwrite_concurrent_edits_in_either_record() {
        let (_dir, store) = temp_store();
        let read = || {
            (
                store.get("analysis@A", "workspace-v2").unwrap().unwrap(),
                store
                    .get("procurement-office@A", "office-v1")
                    .unwrap()
                    .unwrap(),
            )
        };
        assert!(store
            .restore_office("A", (None, "first"), (None, "current"))
            .unwrap());
        assert!(!store
            .restore_office("A", (Some("first"), "x"), (Some("outdated"), "y"))
            .unwrap());
        assert_eq!(read(), ("first".into(), "current".into()));
        assert!(!store
            .restore_office("A", (None, "x"), (Some("current"), "y"))
            .unwrap());
        assert_eq!(read(), ("first".into(), "current".into()));
        assert!(store
            .restore_office("A", (Some("first"), "new"), (Some("current"), "fresh"))
            .unwrap());
        assert_eq!(read(), ("new".into(), "fresh".into()));
        assert_eq!(store.get("analysis@B", "workspace-v2").unwrap(), None);
    }

    #[test]
    fn round_trips_a_value() {
        let (_dir, store) = temp_store();
        assert_eq!(store.get("kingdee", "session").unwrap(), None);
        store.put("kingdee", "session", "{\"a\":1}").unwrap();
        assert_eq!(
            store.get("kingdee", "session").unwrap().as_deref(),
            Some("{\"a\":1}")
        );
    }

    #[test]
    fn stale_versions_cannot_overwrite_or_remove_a_newer_record() {
        let (_dir, store) = temp_store();
        let cas = |old, new| {
            store
                .compare_exchange("months", "2026-12", old, new)
                .unwrap()
        };
        assert!(cas(None, Some("a")));
        assert!(!cas(None, Some("b")));
        assert!(cas(Some("a"), Some("b")));
        assert!(!cas(Some("a"), Some("c")));
        assert!(!cas(Some("a"), None));
        assert_eq!(
            store.get("months", "2026-12").unwrap().as_deref(),
            Some("b")
        );
        assert!(cas(Some("b"), None));
    }
    #[test]
    fn overwrites_on_second_put() {
        let (_dir, store) = temp_store();
        store.put("auth", "token", "first").unwrap();
        store.put("auth", "token", "second").unwrap();
        assert_eq!(
            store.get("auth", "token").unwrap().as_deref(),
            Some("second")
        );
    }

    #[test]
    fn keeps_namespaces_separate_and_deletes() {
        let (_dir, store) = temp_store();
        store.put("auth", "token", "a").unwrap();
        store.put("analysis", "token", "b").unwrap();
        store.delete("auth", "token").unwrap();
        assert_eq!(store.get("auth", "token").unwrap(), None);
        assert_eq!(
            store.get("analysis", "token").unwrap().as_deref(),
            Some("b")
        );
    }

    #[test]
    fn lists_a_namespace_in_key_order() {
        let (_dir, store) = temp_store();
        store.put("analysis", "datasets", "[]").unwrap();
        store.put("analysis", "dashboards", "[]").unwrap();
        store.put("kingdee", "settings", "{}").unwrap();
        assert_eq!(
            store.namespace_entries("analysis").unwrap(),
            vec![
                ("dashboards".to_string(), "[]".to_string()),
                ("datasets".to_string(), "[]".to_string()),
            ]
        );
    }

    #[test]
    fn creates_the_parent_directory() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("nested").join("whoosh.db");
        Store::open(&path).unwrap();
        assert!(path.is_file());
    }
}

#[cfg(test)]
mod commit_tests {
    use super::*;
    fn change(ns: &str, key: &str, value: &str) -> RecordChange {
        RecordChange {
            namespace: ns.into(),
            key: key.into(),
            expected: None,
            value: Some(value.into()),
        }
    }
    #[test]
    fn atomic_batch_rollback_and_scope() {
        let dir = tempfile::tempdir().unwrap();
        let db = Store::open(&dir.path().join("atomic.db")).unwrap();
        let a = "order-center@demo";
        let b = "order-batches@demo";
        db.put(b, "busy", "pending").unwrap();
        assert!(!db
            .commit_records(&[change(a, "draft", "new"), change(b, "busy", "late")], &[])
            .unwrap());
        assert_eq!(db.get(a, "draft").unwrap(), None);
        let guard = NamespaceCheck {
            namespace: b.into(),
            keys: vec![],
        };
        assert!(!db
            .commit_records(&[change(a, "draft", "new")], &[guard])
            .unwrap());
        assert!(db
            .commit_records(
                &[
                    change(a, "draft", "new"),
                    change("supply@another", "key", "val")
                ],
                &[]
            )
            .is_err());
        assert!(db
            .commit_records(&[change("private@demo", "bad", "x")], &[])
            .is_err());
        assert!(db
            .commit_records(&[change(a, "draft", "new"), change(b, "second", "ok")], &[])
            .unwrap());
        assert_eq!(db.get(b, "busy").unwrap().as_deref(), Some("pending"));
        assert_eq!(db.get(a, "draft").unwrap().as_deref(), Some("new"));
    }
}
