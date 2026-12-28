//! 主窗口只提供建议文件名和字节。写入位置由系统保存对话框决定。
use sha2::{Digest, Sha256};
use std::{
    collections::VecDeque,
    io::Write,
    path::{Path, PathBuf},
    sync::Mutex,
};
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
        "xlsx"
            | "txt"
            | "ics"
            | "pdf"
            | "png"
            | "json"
            | "lic"
            | "csv"
            | "zip"
            | "jpg"
            | "jpeg"
            | "wrbackup"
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
        remember(&path, &bytes);
        Ok(Some(path.to_string_lossy().into_owned()))
    })
    .await
    .map_err(|_| "系统保存窗口未能打开")?
}

struct Saved {
    path: PathBuf,
    fingerprint: [u8; 32],
    real: PathBuf,
    size: u64,
}
static RECENT: Mutex<VecDeque<Saved>> = Mutex::new(VecDeque::new());

fn remember(path: &Path, bytes: &[u8]) {
    let Ok(real) = path.canonicalize() else {
        return;
    };
    if let Ok(mut items) = RECENT.lock() {
        items.retain(|s| s.path != path);
        items.push_back(Saved {
            path: path.to_owned(),
            real,
            size: bytes.len() as u64,
            fingerprint: Sha256::digest(bytes).into(),
        });
        while items.len() > 60 {
            items.pop_front();
        }
    }
}

// The renderer cannot provide arbitrary arguments, paths, or executable types.
// Verify the original destination as well as the complete contents before opening.
fn checked_destination(path: &Path, open_file: bool) -> Result<PathBuf, String> {
    let (real, expected, size) = {
        let items = RECENT.lock().map_err(|_| "暂时无法读取导出历史")?;
        let item = items
            .iter()
            .find(|s| s.path.as_os_str() == path.as_os_str())
            .ok_or("该文件不在最近保存记录中")?;
        (item.real.clone(), item.fingerprint, item.size)
    };
    if path.is_symlink() || path.canonicalize().ok().as_ref() != Some(&real) || !path.is_absolute()
    {
        return Err("文件已移动或路径发生变化".into());
    }
    if !open_file {
        return path
            .parent()
            .map(Path::to_owned)
            .ok_or_else(|| "无法定位保存目录".to_string());
    }
    let ext = path
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    if !matches!(
        ext.as_str(),
        "xlsx" | "pdf" | "jpg" | "jpeg" | "png" | "txt"
    ) {
        return Err("此格式仅支持查看目录".into());
    }
    let mut file = std::fs::File::open(path).map_err(|_| "无法读取已保存文件")?;
    if !file
        .metadata()
        .is_ok_and(|m| m.is_file() && m.len() == size && size <= LIMIT as u64)
    {
        return Err("文件已变更，请在目录中查看".into());
    }
    let mut digest = Sha256::new();
    std::io::copy(&mut file, &mut digest).map_err(|_| "无法核实文件内容")?;
    if <[u8; 32]>::from(digest.finalize()) != expected {
        return Err("文件已变更，请在目录中查看".into());
    }
    Ok(path.to_owned())
}

#[tauri::command]
pub async fn show_export(
    window: WebviewWindow,
    path: String,
    open_file: bool,
) -> Result<(), String> {
    super::require_main(&window)?;
    tauri::async_runtime::spawn_blocking(move || {
        let destination = checked_destination(Path::new(&path), open_file)?;
        #[cfg(windows)]
        let mut command = {
            use std::os::windows::process::CommandExt;
            let root = std::env::var_os("SystemRoot").ok_or("无法定位系统目录")?;
            let mut cmd = std::process::Command::new(PathBuf::from(root).join("explorer.exe"));
            cmd.creation_flags(0x08000000);
            cmd
        };
        #[cfg(target_os = "macos")]
        let mut command = std::process::Command::new("/usr/bin/open");
        #[cfg(not(any(windows, target_os = "macos")))]
        let mut command = std::process::Command::new("/usr/bin/xdg-open");
        let mut child = command
            .arg(destination)
            .spawn()
            .map_err(|_| "无法打开，请检查系统默认应用")?;
        std::thread::spawn(move || {
            let _ = child.wait();
        });
        Ok(())
    })
    .await
    .map_err(|_| "打开导出文件失败")?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn recent_exports_reject_other_paths_and_replacements() {
        let tmp = tempfile::tempdir().unwrap();
        let path = tmp.path().join("核对 文件.txt");
        write_chosen(&path, "txt", b"original").unwrap();
        assert!(checked_destination(&path, true).is_err());
        remember(&path, b"original");
        assert_eq!(checked_destination(&path, true).unwrap(), path);
        assert_eq!(checked_destination(&path, false).unwrap(), tmp.path());
        std::fs::write(&path, b"modified").unwrap();
        assert!(checked_destination(&path, true).is_err());
        let other = tmp.path().join("private.wrbackup");
        write_chosen(&other, "wrbackup", b"hello").unwrap();
        remember(&other, b"hello");
        assert!(checked_destination(&other, true).is_err());
        assert!(checked_destination(&other, false).is_ok());
    }

    #[test]
    fn accepts_local_exports_without_caller_paths() {
        for (name, valid) in [
            ("库存.明细.xlsx", true),
            ("班次.ics", true),
            ("核对.wrbackup", true),
            ("分发.zip", true),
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
