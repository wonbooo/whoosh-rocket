//! 仅对用户已确认选择且内容校验未变化的压缩包导入。
use super::*;

pub(super) fn offline_root(extracted: &Path) -> PathBuf {
    if extracted.join("pets").is_dir()
        || extracted.join("runtime").is_dir()
        || extracted.join("freellmapi").is_dir()
        || extracted.join("pet.jsonc").is_file()
    {
        return extracted.to_path_buf();
    }
    let mut dirs = Vec::new();
    if let Ok(entries) = fs::read_dir(extracted) {
        for entry in entries.flatten() {
            if entry.file_type().map(|kind| kind.is_dir()).unwrap_or(false) {
                dirs.push(entry.path());
            }
        }
    }
    if dirs.len() == 1 {
        return dirs.remove(0);
    }
    extracted.to_path_buf()
}

pub(super) fn find_offline_pet(root: &Path) -> Option<PathBuf> {
    let candidates = [
        root.join("pets").join(PET_PACK),
        root.join(PET_PACK),
        root.to_path_buf(),
    ];
    candidates
        .into_iter()
        .find(|path| path.join("pet.jsonc").is_file())
        .or_else(|| find_pack_root(root).ok())
}

pub(super) fn find_offline_vendor(root: &Path) -> Option<PathBuf> {
    let versioned = format!("vendor-{}", crate::freellmapi::VENDOR_VERSION);
    let candidates = [
        root.join("freellmapi").join(&versioned),
        root.join("freellmapi"),
        root.join(&versioned),
        root.join("vendor"),
    ];
    candidates.into_iter().find(|path| {
        path.join("server-dist").join("index.js").is_file() && path.join("package.json").is_file()
    })
}

const MAX_ZIP: u64 = 1024 * 1024 * 1024;
#[derive(Serialize)]
pub struct PackageInfo {
    pub digest: String,
    pub matched: bool,
    pub size: u64,
}

fn inspect(path: &Path) -> Result<PackageInfo, String> {
    if path
        .extension()
        .is_none_or(|v| !v.eq_ignore_ascii_case("zip"))
        || !path.is_file()
    {
        return Err("请选择有效的离线 ZIP 文件".into());
    }
    let size = fs::metadata(path).map_err(|_| "无法读取资源包大小")?.len();
    if size == 0 || size > MAX_ZIP {
        return Err("资源包为空或超过 1 GB".into());
    }
    let mut checksum = path.as_os_str().to_owned();
    checksum.push(".sha256");
    let checksum = PathBuf::from(checksum);
    let digest = sha256_file(path)?;
    let matched = checksum.is_file();
    if matched {
        if fs::metadata(&checksum)
            .map_err(|_| "无法读取校验文件")?
            .len()
            > 4096
        {
            return Err("校验文件过大".into());
        }
        let expected = fs::read_to_string(checksum).map_err(|_| "无法读取校验文件")?;
        if !expected
            .split_whitespace()
            .next()
            .is_some_and(|s| digest.eq_ignore_ascii_case(s))
        {
            return Err("离线包与同名 .sha256 文件不匹配，已停止导入".into());
        }
    }
    Ok(PackageInfo {
        digest,
        matched,
        size,
    })
}

#[tauri::command]
pub async fn bootstrap_preview(path: String) -> Result<PackageInfo, String> {
    tauri::async_runtime::spawn_blocking(move || inspect(Path::new(&path)))
        .await
        .map_err(|_| "无法校验离线包")?
}

fn binary(root: &Path, folder: &str, name: &str) -> Option<PathBuf> {
    let exe = runtime_exe(name);
    [
        root.join("runtime").join(folder).join(&exe),
        root.join(folder).join(&exe),
        root.join(&exe),
    ]
    .into_iter()
    .find(|p| p.is_file())
}

fn verify_copy(
    archive: &Path,
    dest: &Path,
    expected: &str,
    cancel: &AtomicBool,
) -> Result<(), String> {
    let mut src = File::open(archive).map_err(|_| "无法打开离线包")?;
    let mut out = File::create(dest).map_err(|_| "无法暂存离线包")?;
    let mut buffer = [0; 64 * 1024];
    let mut hash = Sha256::new();
    let mut total = 0u64;
    loop {
        if cancel.load(Ordering::SeqCst) {
            return Err("已取消".into());
        }
        let n = src.read(&mut buffer).map_err(|_| "读取离线包失败")?;
        if n == 0 {
            break;
        }
        total += n as u64;
        if total > MAX_ZIP {
            return Err("资源包超过 1 GB".into());
        }
        hash.update(&buffer[..n]);
        out.write_all(&buffer[..n])
            .map_err(|_| "离线包暂存失败，请检查磁盘空间")?;
    }
    if total == 0 || format!("{:x}", hash.finalize()) != expected {
        return Err("所选离线包已发生变化，请重新核对".into());
    }
    Ok(())
}
fn check_platform(root: &Path) -> Result<(), String> {
    let path = root.join("whoosh-platform.txt");
    if !path.exists() {
        return Ok(());
    } // 早期离线包仍按下方逐个验证二进制。
    let expected = format!("{}-{}", std::env::consts::OS, std::env::consts::ARCH);
    if path.metadata().map_or(true, |m| m.len() > 80)
        || !fs::read_to_string(path).is_ok_and(|tag| tag.trim() == expected)
    {
        return Err(format!("资源包系统或架构不匹配，请使用 {expected} 资源包"));
    }
    Ok(())
}

pub(super) fn import_offline_archive(
    app: &AppHandle,
    archive: &Path,
    selection: Components,
    expected: &str,
    cancel: &AtomicBool,
) -> Result<(), String> {
    let temp = tempfile::tempdir().map_err(|_| "无法创建临时目录")?;
    let package = temp.path().join("package.zip");
    verify_copy(archive, &package, expected, cancel)?;
    let extracted = temp.path().join("expanded");
    unpack(&package, &extracted, cancel)?;
    let root = offline_root(&extracted);
    check_platform(&root)?;
    let mut pending = vec![];
    if let Some(pack) = find_offline_pet(&root).filter(|_| selection.pets) {
        validate_pack(&pack)?;
        pending.push((pack, pets_dir(app)?.join(PET_PACK)));
    }
    let runtime = runtime::data_root(app).ok_or("无法定位应用数据目录")?;
    for (active, folder, name) in [
        (selection.ai, "node", "node"),
        (selection.video, "bun", "bun"),
        (selection.needs_ffmpeg(), "ffmpeg", "ffmpeg"),
        (selection.needs_ffmpeg(), "ffmpeg", "ffprobe"),
    ] {
        if !active {
            continue;
        }
        if let Some(file) = binary(&root, folder, name) {
            if cancel.load(Ordering::SeqCst) {
                return Err("已取消".into());
            }
            make_executable(&file)?;
            match name {
                "node" if !runtime::node_works(&file) => return Err(runtime::MISSING_NODE.into()),
                "node" => {}
                "bun" => verify_binary(&file, &["--version"])?,
                _ => verify_binary(&file, &["-version"])?,
            }
            pending.push((file, runtime.join(folder).join(runtime_exe(name))));
        }
    }
    if let Some(vendor) = find_offline_vendor(&root).filter(|_| selection.ai) {
        pending.push((
            vendor,
            crate::freellmapi::vendor_dir(app).ok_or("无法定位本机模型目录")?,
        ));
    }
    if pending.is_empty() {
        return Err("资源包中没有所选组件。请检查勾选项和压缩包结构。".into());
    }
    install(pending, cancel)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn matches_current_platform_and_keeps_legacy_packages() {
        let folder = tempfile::tempdir().unwrap();
        let file = folder.path().join("whoosh-platform.txt");
        assert!(check_platform(folder.path()).is_ok());
        fs::write(&file, "wrong-platform").unwrap();
        assert!(check_platform(folder.path()).is_err());
        fs::write(
            &file,
            format!("{}-{}", std::env::consts::OS, std::env::consts::ARCH),
        )
        .unwrap();
        assert!(check_platform(folder.path()).is_ok());
    }

    #[test]
    fn verifies_adjacent_checksum_and_rechecks_the_bytes_before_import() {
        let root = tempfile::tempdir().unwrap();
        let zip = root.path().join("old.zip");
        let file = root.path().join("old.zip.sha256");
        let copy = root.path().join("staged.zip");
        fs::write(&zip, b"package").unwrap();
        let info = inspect(&zip).unwrap();
        assert!(!info.matched);
        fs::write(&file, format!("{}  old.zip\n", info.digest)).unwrap();
        assert!(inspect(&zip).unwrap().matched);
        let cancel = AtomicBool::new(false);
        verify_copy(&zip, &copy, &info.digest, &cancel).unwrap();
        fs::write(&zip, b"changed").unwrap();
        assert!(inspect(&zip).is_err());
        assert!(verify_copy(&zip, &copy, &info.digest, &cancel).is_err());
    }
}
