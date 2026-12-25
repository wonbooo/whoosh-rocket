use super::*;

pub(super) fn sha256_file(path: &Path) -> Result<String, String> {
    let mut file = File::open(path).map_err(|error| format!("打开文件失败：{error}"))?;
    let mut hasher = Sha256::new();
    let mut buffer = [0u8; 64 * 1024];
    loop {
        let read = file
            .read(&mut buffer)
            .map_err(|error| format!("读取文件失败：{error}"))?;
        if read == 0 {
            break;
        }
        hasher.update(&buffer[..read]);
    }
    Ok(hasher
        .finalize()
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect())
}

/// 素材 zip 可能是 Windows 工具打的，条目名用 `\` 当分隔符；Unix 上必须
/// 先归一化成 `/`，否则 `anim\a.webm` 会变成一个文件名而不是 `anim/` 目录。
pub(super) fn safe_zip_entry(name: &str) -> Option<PathBuf> {
    let normalized = name.replace('\\', "/");
    let path = Path::new(&normalized);
    if path.is_absolute() || normalized.contains([':', '\0']) || normalized.split('/').count() > 64
    {
        return None;
    }
    let mut safe = PathBuf::new();
    for component in path.components() {
        match component {
            std::path::Component::Normal(part) => safe.push(part),
            std::path::Component::CurDir => {}
            std::path::Component::ParentDir
            | std::path::Component::RootDir
            | std::path::Component::Prefix(_) => return None,
        }
    }
    if safe.as_os_str().is_empty() {
        None
    } else {
        Some(safe)
    }
}

#[cfg(test)]
pub(super) fn extract_all(zip_path: &Path, dest: &Path) -> Result<(), String> {
    unpack(zip_path, dest, &AtomicBool::new(false))
}

pub(super) fn unpack(zip_path: &Path, dest: &Path, cancel: &AtomicBool) -> Result<(), String> {
    const MAX_ENTRY: u64 = 512 * 1024 * 1024;
    const MAX_TOTAL: u64 = 2 * 1024 * 1024 * 1024;
    let file = File::open(zip_path).map_err(|error| format!("打开压缩包失败：{error}"))?;
    let mut archive =
        zip::ZipArchive::new(file).map_err(|error| format!("读取压缩包失败：{error}"))?;
    if archive.len() > 32_000 {
        return Err("资源包超过 32,000 个条目".into());
    }
    let mut total = 0;
    let mut seen = std::collections::HashSet::new();
    for index in 0..archive.len() {
        if cancel.load(Ordering::SeqCst) {
            return Err("已取消".into());
        }
        let mut entry = archive
            .by_index(index)
            .map_err(|error| format!("读取压缩包条目失败：{error}"))?;
        let relative = safe_zip_entry(entry.name()).ok_or("资源包文件路径无效")?;
        if entry.is_symlink() || !seen.insert(relative.to_string_lossy().to_lowercase()) {
            return Err("资源包包含链接或重复文件路径".into());
        }
        if entry.size() > MAX_ENTRY || entry.size() > MAX_TOTAL - total {
            return Err("资源包展开后超出空间限制".into());
        }
        total += entry.size();
        let out = dest.join(relative);
        if entry.is_dir() {
            fs::create_dir_all(&out).map_err(|error| format!("创建目录失败：{error}"))?;
            continue;
        }
        if let Some(parent) = out.parent() {
            fs::create_dir_all(parent).map_err(|error| format!("创建目录失败：{error}"))?;
        }
        let mut target = File::create(&out).map_err(|error| format!("写入文件失败：{error}"))?;
        let mut remaining = entry.size();
        let mut buf = [0u8; 64 * 1024];
        loop {
            if cancel.load(Ordering::SeqCst) {
                return Err("已取消".into());
            }
            let n = entry
                .read(&mut buf)
                .map_err(|e| format!("解压文件失败：{e}"))?;
            if n == 0 {
                break;
            }
            remaining = remaining
                .checked_sub(n as u64)
                .ok_or("文件大小与资源包目录不符")?;
            target
                .write_all(&buf[..n])
                .map_err(|e| format!("写入文件失败：{e}"))?;
        }
        if remaining != 0 {
            return Err("压缩包文件不完整".into());
        }
    }
    Ok(())
}

/// 从 zip 里按文件名取出需要的文件（压缩包内部目录层级不固定）。
/// 第三项表示找不到时是否算失败。
pub(super) fn extract_named(
    zip_path: &Path,
    wanted: &[(&str, PathBuf, bool)],
) -> Result<(), String> {
    let file = File::open(zip_path).map_err(|error| format!("打开压缩包失败：{error}"))?;
    let mut archive =
        zip::ZipArchive::new(file).map_err(|error| format!("读取压缩包失败：{error}"))?;
    let mut found = vec![false; wanted.len()];

    for index in 0..archive.len() {
        let mut entry = archive
            .by_index(index)
            .map_err(|error| format!("读取压缩包条目失败：{error}"))?;
        if entry.is_dir() {
            continue;
        }
        let name = entry
            .name()
            .rsplit(['/', '\\'])
            .next()
            .unwrap_or_default()
            .to_string();
        for (slot, (wanted_name, target, _required)) in wanted.iter().enumerate() {
            if found[slot] || !name.eq_ignore_ascii_case(wanted_name) {
                continue;
            }
            if let Some(parent) = target.parent() {
                fs::create_dir_all(parent).map_err(|error| format!("创建目录失败：{error}"))?;
            }
            let mut out = File::create(target).map_err(|error| format!("写入文件失败：{error}"))?;
            std::io::copy(&mut entry, &mut out)
                .map_err(|error| format!("解压文件失败：{error}"))?;
            found[slot] = true;
            break;
        }
    }

    for (slot, (wanted_name, _, required)) in wanted.iter().enumerate() {
        if *required && !found[slot] {
            return Err(format!("压缩包里没有 {wanted_name}"));
        }
    }
    Ok(())
}

/// 从 .tar.gz 里按文件名取出一个文件（Node 官方 macOS/Linux 包）。
pub(super) fn extract_tar_gz_named(
    archive_path: &Path,
    name: &str,
    target: &Path,
) -> Result<(), String> {
    let file = File::open(archive_path).map_err(|error| format!("打开压缩包失败：{error}"))?;
    let decoder = flate2::read::GzDecoder::new(file);
    let mut archive = tar::Archive::new(decoder);
    let entries = archive
        .entries()
        .map_err(|error| format!("读取压缩包失败：{error}"))?;
    for entry in entries {
        let mut entry = entry.map_err(|error| format!("读取压缩包条目失败：{error}"))?;
        if !entry.header().entry_type().is_file() {
            continue;
        }
        let path = entry
            .path()
            .map_err(|error| format!("读取压缩包路径失败：{error}"))?;
        let file_name = path
            .file_name()
            .and_then(|value| value.to_str())
            .unwrap_or_default();
        if !file_name.eq_ignore_ascii_case(name) {
            continue;
        }
        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent).map_err(|error| format!("创建目录失败：{error}"))?;
        }
        let mut out = File::create(target).map_err(|error| format!("写入文件失败：{error}"))?;
        std::io::copy(&mut entry, &mut out).map_err(|error| format!("解压文件失败：{error}"))?;
        return Ok(());
    }
    Err(format!("压缩包里没有 {name}"))
}

/// ffmpeg-static 的二进制是单文件 gzip（不是 tar）。
pub(super) fn gunzip_to(archive_path: &Path, target: &Path) -> Result<(), String> {
    let file = File::open(archive_path).map_err(|error| format!("打开压缩包失败：{error}"))?;
    let mut decoder = flate2::read::GzDecoder::new(file);
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent).map_err(|error| format!("创建目录失败：{error}"))?;
    }
    let mut out = File::create(target).map_err(|error| format!("写入文件失败：{error}"))?;
    std::io::copy(&mut decoder, &mut out).map_err(|error| format!("解压文件失败：{error}"))?;
    Ok(())
}

#[cfg(unix)]
pub(super) fn make_executable(path: &Path) -> Result<(), String> {
    use std::os::unix::fs::PermissionsExt;
    let mut permissions = fs::metadata(path)
        .map_err(|error| format!("读取文件权限失败：{error}"))?
        .permissions();
    permissions.set_mode(0o755);
    fs::set_permissions(path, permissions).map_err(|error| format!("设置执行权限失败：{error}"))
}

#[cfg(not(unix))]
pub(super) fn make_executable(_path: &Path) -> Result<(), String> {
    Ok(())
}

/// 按来源格式解出单个二进制并补执行权限。
pub(super) fn extract_source(
    archive_path: &Path,
    source: &AssetSource,
    target: &Path,
) -> Result<(), String> {
    match source.kind {
        ArchiveKind::Zip => {
            extract_named(archive_path, &[(source.entry, target.to_path_buf(), true)])?
        }
        ArchiveKind::TarGz => extract_tar_gz_named(archive_path, source.entry, target)?,
        ArchiveKind::Gzip => gunzip_to(archive_path, target)?,
    }
    make_executable(target)
}

pub(super) fn verify_binary(path: &Path, args: &[&str]) -> Result<(), String> {
    if !path.is_file() {
        return Err(format!("没有找到 {}", path.display()));
    }
    let mut command = std::process::Command::new(path);
    command.args(args);
    crate::runtime::no_window(&mut command);
    let output = command
        .output()
        .map_err(|error| format!("运行 {} 失败：{error}", path.display()))?;
    if !output.status.success() {
        return Err(format!(
            "{} 无法运行（退出码 {:?}）",
            path.display(),
            output.status.code()
        ));
    }
    Ok(())
}
