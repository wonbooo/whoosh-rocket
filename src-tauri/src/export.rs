//! 主窗口只提供建议文件名和字节。写入位置由系统保存对话框决定。
use std::{io::Write, path::Path};
use tauri::{
    ipc::{InvokeBody, Request},
    WebviewWindow,
};
use tauri_plugin_dialog::DialogExt;

const LIMIT: usize = 128 * 1024 * 1024;

fn parts(payload: &[u8]) -> Result<(&str, &str, &[u8]), String> {
    if !(4..=LIMIT + 258).contains(&payload.len()) {
        return Err("导出内容为空或超过 128 MB".into());
    }
    let len = u16::from_le_bytes([payload[0], payload[1]]) as usize;
    if !(1..=255).contains(&len) || len + 2 >= payload.len() || payload.len() - len - 2 > LIMIT {
        return Err("文件长度无效".into());
    }
    let name = std::str::from_utf8(&payload[2..len + 2]).map_err(|_| "文件名编码无效")?;
    if name.starts_with('.')
        || name.trim() != name
        || name.contains(['/', '\\', ':'])
        || name.chars().any(char::is_control)
    {
        return Err("文件名无效".into());
    }
    let suffix = name
        .rsplit_once('.')
        .map(|(_, s)| s)
        .ok_or("缺少文件格式")?;
    if !matches!(
        suffix,
        "xlsx" | "txt" | "ics" | "pdf" | "png" | "json" | "lic" | "csv"
    ) {
        return Err("不支持该导出格式".into());
    }
    Ok((name, suffix, &payload[len + 2..]))
}

fn write_chosen(path: &Path, extension: &str, data: &[u8]) -> Result<(), String> {
    let folder = path
        .parent()
        .filter(|p| p.is_absolute())
        .ok_or("请选择本机导出目录")?;
    if !path
        .extension()
        .is_some_and(|v| v.eq_ignore_ascii_case(extension))
        || path.is_symlink()
    {
        return Err("请保留导出的文件扩展名，避免覆盖链接文件".into());
    }
    let mut temp = tempfile::NamedTempFile::new_in(folder).map_err(|_| "无法在所选目录写入文件")?;
    temp.write_all(data)
        .and_then(|_| temp.as_file().sync_all())
        .map_err(|_| "导出失败，请检查可用空间")?;
    temp.persist(path)
        .map_err(|_| "文件未保存，请检查权限和文件占用")?;
    Ok(())
}

#[tauri::command]
pub async fn save_export(
    window: WebviewWindow,
    request: Request<'_>,
) -> Result<Option<String>, String> {
    super::require_main(&window)?;
    let InvokeBody::Raw(data) = request.body() else {
        return Err("导出格式无效".into());
    };
    let (name, suffix, bytes) = parts(data)?;
    let (name, suffix, bytes) = (name.to_owned(), suffix.to_owned(), bytes.to_vec());
    tauri::async_runtime::spawn_blocking(move || {
        let file = window
            .dialog()
            .file()
            .set_parent(&window)
            .set_file_name(name)
            .add_filter(suffix.to_uppercase(), &[&suffix])
            .blocking_save_file();
        let Some(file) = file else {
            return Ok(None);
        };
        let mut path = file.into_path().map_err(|_| "请选择本机目录")?;
        if path.extension().is_none() {
            path.set_extension(&suffix);
        }
        write_chosen(&path, &suffix, &bytes)?;
        Ok(Some(path.to_string_lossy().into_owned()))
    })
    .await
    .map_err(|_| "系统保存窗口未能打开")?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_local_exports_without_caller_paths() {
        for (name, valid) in [
            ("库存.明细.xlsx", true),
            ("班次.ics", true),
            ("a.sh", false),
            ("../a.json", false),
            ("C:\\导出.txt", false),
            (".hidden.json", false),
            ("a\0.txt", false),
        ] {
            let mut packet = (name.len() as u16).to_le_bytes().to_vec();
            packet.extend(name.as_bytes());
            packet.extend(b"payload");
            assert_eq!(parts(&packet).is_ok(), valid);
        }
        assert!(parts(&[9, 0, 0, 0]).is_err());
        let tmp = tempfile::tempdir().unwrap();
        let file = tmp.path().join("示例 数据.xlsx");
        write_chosen(&file, "xlsx", b"report").unwrap();
        assert!(write_chosen(&file, "txt", b"wrong").is_err());
        assert_eq!(std::fs::read(file).unwrap(), b"report");
    }
}
