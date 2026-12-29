//! 宠物管理：动作增删、导入宠物删除，以及内置宠物的用户覆盖。
//!
//! 导入宠物直接改应用数据里的包；内置宠物（如 Lulu）不修改 public 资源，
//! 而是把修改后的配置和新增动作写入 `overlays/<pack>/`，加载时优先用覆盖配置。
//! 原始动作仍复用 pipeline（Bun + ffmpeg）。

use std::collections::HashSet;
use std::fs;
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::thread;
use std::time::{SystemTime, UNIX_EPOCH};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};

use crate::pet_import::{bun_command, emit_log, pets_root, pipeline_root, valid_id};

const VIDEO_EXTENSIONS: [&str; 3] = ["mp4", "mov", "webm"];

fn now_ms() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_millis())
        .unwrap_or(0)
}

fn app_data(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map_err(|error| format!("无法定位应用数据目录：{error}"))
}

fn overlay_root(app: &AppHandle, pack: &str) -> Result<PathBuf, String> {
    Ok(app_data(app)?.join("overlays").join(pack))
}

fn public_pack_dir(pack: &str) -> Option<PathBuf> {
    let manifest = Path::new(env!("CARGO_MANIFEST_DIR"));
    let root = manifest.parent()?;
    Some(root.join("public").join("pets").join(pack))
}

fn is_builtin(pack: &str) -> bool {
    public_pack_dir(pack)
        .map(|dir| dir.join("pet.jsonc").is_file())
        .unwrap_or(false)
}

fn is_imported(app: &AppHandle, pack: &str) -> bool {
    pets_root(app)
        .map(|root| root.join(pack).join("pet.jsonc").is_file())
        .unwrap_or(false)
}

/// 宠物包的可写存储位置。
enum PackStorage {
    /// 导入宠物：配置和资源都在应用数据目录。
    Imported { config: PathBuf, anim: PathBuf },
    /// 内置宠物：配置/新增资源写在 overlays 覆盖目录，原素材只读。
    Builtin {
        config: PathBuf,
        anim: PathBuf,
        base_anim: PathBuf,
    },
}

impl PackStorage {
    fn config_path(&self) -> &Path {
        match self {
            Self::Imported { config, .. } => config,
            Self::Builtin { config, .. } => config,
        }
    }

    fn anim_dir(&self) -> &Path {
        match self {
            Self::Imported { anim, .. } => anim,
            Self::Builtin { anim, .. } => anim,
        }
    }

    fn base_anim_dir(&self) -> Option<&Path> {
        match self {
            Self::Imported { .. } => None,
            Self::Builtin { base_anim, .. } => Some(base_anim),
        }
    }
}

fn storage_for(app: &AppHandle, pack: &str) -> Result<PackStorage, String> {
    if !valid_id(pack) {
        return Err("宠物包 id 不合法".to_string());
    }
    if is_imported(app, pack) {
        let pack_dir = pets_root(app)?.join(pack);
        return Ok(PackStorage::Imported {
            config: pack_dir.join("pet.jsonc"),
            anim: pack_dir.join("anim"),
        });
    }
    if is_builtin(pack) {
        let overlay = overlay_root(app, pack)?;
        let base = public_pack_dir(pack).ok_or("找不到内置宠物目录")?;
        return Ok(PackStorage::Builtin {
            config: overlay.join("pet.jsonc"),
            anim: overlay.join("anim"),
            base_anim: base.join("anim"),
        });
    }
    Err(format!("宠物包不存在：{pack}"))
}

fn valid_config(config: &str, existing: &Path) -> Result<String, String> {
    if config.len() > 500_000 {
        return Err("配置过大".to_string());
    }
    let mut parsed: serde_json::Value =
        serde_json::from_str(config).map_err(|_| "配置不是合法 JSON".to_string())?;
    if parsed
        .get("animations")
        .and_then(|value| value.get("idle"))
        .and_then(serde_json::Value::as_array)
        .is_none_or(|idle| idle.is_empty())
    {
        return Err("配置缺少待机动画".to_string());
    }
    // 动作编辑由前端把归一化配置发回来，normalize 会丢掉 description；从旧文件补回去。
    if parsed.get("description").is_none() {
        if let Ok(old) = fs::read_to_string(existing) {
            if let Ok(old) = serde_json::from_str::<serde_json::Value>(&old) {
                if let Some(description) = old.get("description") {
                    if let Some(object) = parsed.as_object_mut() {
                        object.insert("description".to_string(), description.clone());
                    }
                }
            }
        }
    }
    serde_json::to_string_pretty(&parsed).map_err(|error| format!("序列化配置失败：{error}"))
}

fn valid_asset_name(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 200
        && !name.contains('/')
        && !name.contains('\\')
        && name != "."
        && name != ".."
}

fn read_webm_names(dir: &Path) -> Vec<String> {
    let Ok(entries) = fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut names = entries
        .filter_map(Result::ok)
        .filter(|entry| {
            entry
                .file_type()
                .map(|kind| kind.is_file())
                .unwrap_or(false)
        })
        .filter_map(|entry| {
            let name = entry.file_name().to_string_lossy().to_string();
            name.to_ascii_lowercase()
                .ends_with(".webm")
                .then(|| name[..name.len() - 5].to_string())
        })
        .collect::<Vec<_>>();
    names.sort();
    names
}

/// 内置宠物的覆盖信息：存在覆盖配置时前端优先使用，新动作从 overlay 目录加载。
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OverlayInfo {
    pub config: Option<String>,
    pub dir: String,
    pub assets: Vec<String>,
}

#[tauri::command]
pub fn pet_overlay_info(app: AppHandle, pack: String) -> OverlayInfo {
    let dir = overlay_root(&app, &pack).unwrap_or_default();
    let config = fs::read_to_string(dir.join("pet.jsonc")).ok();
    let assets = read_webm_names(&dir.join("anim"));
    OverlayInfo {
        config,
        dir: dir.to_string_lossy().to_string(),
        assets,
    }
}

fn emit_pack_changed(app: &AppHandle, pack: &str) {
    let _ = app.emit("pet-pack-changed", pack);
}

/// 保存动作配置；deleteAssets 只删导入包/覆盖目录里的文件，绝不动内置原素材。
#[tauri::command]
pub fn pet_save_config(
    app: AppHandle,
    pack: String,
    config: String,
    delete_assets: Vec<String>,
) -> Result<(), String> {
    let storage = storage_for(&app, &pack)?;
    let text = valid_config(&config, storage.config_path())?;
    if let Some(parent) = storage.config_path().parent() {
        fs::create_dir_all(parent).map_err(|error| format!("创建配置目录失败：{error}"))?;
    }
    fs::write(storage.config_path(), text).map_err(|error| format!("写入配置失败：{error}"))?;
    let anim = storage.anim_dir();
    let mov_dir = anim.parent().map(|root| root.join(crate::hevc::MOV_DIR));
    for name in delete_assets {
        if !valid_asset_name(&name) {
            continue;
        }
        let path = anim.join(format!("{name}.webm"));
        if path.is_file() {
            let _ = fs::remove_file(path);
        }
        if let Some(dir) = &mov_dir {
            let path = dir.join(format!("{name}.mov"));
            if path.is_file() {
                let _ = fs::remove_file(path);
            }
        }
    }
    emit_pack_changed(&app, &pack);
    Ok(())
}

fn run_pipeline(
    app: &AppHandle,
    work_pack: &str,
    mode: &str,
    input: &Path,
    output: &Path,
) -> Result<(), String> {
    let pipeline = pipeline_root(app)?;
    fs::create_dir_all(output).map_err(|error| format!("创建动作目录失败：{error}"))?;
    emit_log(app, "开始处理动作，准备素材管线…");
    let mut command = bun_command(app);
    crate::runtime::configure_pipeline(&mut command, app);
    command
        .current_dir(&pipeline)
        .arg("cli.ts")
        .arg("import")
        .arg("--pack")
        .arg(work_pack)
        .arg("--input")
        .arg(input)
        .arg("--out")
        .arg(output)
        .arg("--mode")
        .arg(mode)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .stdin(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000);
    }
    let mut child = command
        .spawn()
        .map_err(|error| format!("启动 Bun 素材管线失败：{error}（需要安装 Bun 与 ffmpeg）"))?;
    let stdout = child.stdout.take();
    let stderr = child.stderr.take();
    let out_handle = app.clone();
    let err_handle = app.clone();
    let out_thread = stdout.map(|stream| {
        thread::spawn(move || {
            for line in BufReader::new(stream).lines().map_while(Result::ok) {
                emit_log(&out_handle, &line);
            }
        })
    });
    let err_thread = stderr.map(|stream| {
        thread::spawn(move || {
            for line in BufReader::new(stream).lines().map_while(Result::ok) {
                emit_log(&err_handle, &line);
            }
        })
    });
    let status = child
        .wait()
        .map_err(|error| format!("等待素材管线失败：{error}"))?;
    if let Some(thread) = out_thread {
        let _ = thread.join();
    }
    if let Some(thread) = err_thread {
        let _ = thread.join();
    }
    if !status.success() {
        return Err(format!(
            "素材管线失败（退出码 {:?}），请查看日志",
            status.code()
        ));
    }
    Ok(())
}

/// 给现有宠物追加动作：处理视频后写入动画目录和配置。
///
/// 内置宠物的新动作写到 overlays/<pack>/anim，配置也写到 overlays；原 public 素材只读。
#[tauri::command]
pub async fn pet_add_actions(
    app: AppHandle,
    pack: String,
    files: Vec<String>,
    config: String,
    mode: Option<String>,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        add_actions_blocking(app, pack, files, config, mode)
    })
    .await
    .map_err(|error| format!("动作处理任务失败：{error}"))?
}

fn add_actions_blocking(
    app: AppHandle,
    pack: String,
    files: Vec<String>,
    config: String,
    mode: Option<String>,
) -> Result<(), String> {
    if files.is_empty() {
        return Err("没有选择视频文件".to_string());
    }
    let storage = storage_for(&app, &pack)?;
    let text = valid_config(&config, storage.config_path())?;
    let mut names = HashSet::new();
    for file in &files {
        let path = Path::new(file);
        if !path.is_file() {
            return Err(format!("文件不存在：{file}"));
        }
        let extension = path
            .extension()
            .and_then(|value| value.to_str())
            .map(|value| value.to_ascii_lowercase())
            .unwrap_or_default();
        if !VIDEO_EXTENSIONS.contains(&extension.as_str()) {
            return Err(format!("不支持的视频格式：{file}"));
        }
        let stem = path
            .file_stem()
            .and_then(|value| value.to_str())
            .ok_or("文件名不是有效 UTF-8")?
            .to_string();
        if !valid_asset_name(&stem) {
            return Err(format!("动作名不合法：{stem}"));
        }
        if !names.insert(stem.clone()) {
            return Err(format!("动作名重复：{stem}"));
        }
        if storage.anim_dir().join(format!("{stem}.webm")).exists()
            || storage
                .base_anim_dir()
                .map(|dir| dir.join(format!("{stem}.webm")).exists())
                .unwrap_or(false)
        {
            return Err(format!("动作已存在：{stem}，请改文件名后再导入"));
        }
    }

    let staging =
        app_data(&app)?
            .join("import-staging")
            .join(format!("{}-{}", now_ms(), std::process::id()));
    fs::create_dir_all(&staging).map_err(|error| format!("创建临时目录失败：{error}"))?;
    let copy_result = (|| {
        for file in &files {
            let path = Path::new(file);
            let stem = path
                .file_stem()
                .and_then(|value| value.to_str())
                .ok_or("文件名不是有效 UTF-8")?;
            let extension = path
                .extension()
                .and_then(|value| value.to_str())
                .unwrap_or_default()
                .to_ascii_lowercase();
            fs::copy(path, staging.join(format!("{stem}.{extension}")))
                .map_err(|error| format!("复制 {file} 失败：{error}"))?;
        }
        Ok::<(), String>(())
    })();
    if let Err(error) = copy_result {
        let _ = fs::remove_dir_all(&staging);
        return Err(error);
    }

    let work_pack = format!("import-{}", pack.chars().take(40).collect::<String>());
    let result = (|| {
        run_pipeline(
            &app,
            &work_pack,
            mode.as_deref().unwrap_or("auto"),
            &staging,
            storage.anim_dir(),
        )?;
        if cfg!(target_os = "macos") {
            let pack_root = storage.anim_dir().parent().ok_or("动画目录无效")?;
            crate::hevc::convert_pack(
                &app,
                pack_root,
                &std::sync::atomic::AtomicBool::new(false),
                |done, total, message| {
                    if done == total || done % 10 == 0 {
                        emit_log(&app, &format!("{message}（{done}/{total}）"));
                    }
                },
            )?;
        }
        if let Some(parent) = storage.config_path().parent() {
            fs::create_dir_all(parent).map_err(|error| format!("创建配置目录失败：{error}"))?;
        }
        fs::write(storage.config_path(), text).map_err(|error| format!("写入配置失败：{error}"))?;
        Ok::<(), String>(())
    })();
    let _ = fs::remove_dir_all(&staging);
    if let Err(error) = &result {
        // 失败时清掉可能已生成的新资源，避免留下未登记的半成品。
        for name in &names {
            let path = storage.anim_dir().join(format!("{name}.webm"));
            let _ = fs::remove_file(path);
            if let Some(root) = storage.anim_dir().parent() {
                let _ =
                    fs::remove_file(root.join(crate::hevc::MOV_DIR).join(format!("{name}.mov")));
            }
        }
        return Err(error.clone());
    }
    emit_log(&app, "动作已添加，配置已更新。");
    emit_pack_changed(&app, &pack);
    Ok(())
}

/// 删除导入宠物；内置/默认宠物不可删除。
#[tauri::command]
pub fn delete_imported_pet(app: AppHandle, pack: String) -> Result<(), String> {
    if !valid_id(&pack) {
        return Err("宠物包 id 不合法".to_string());
    }
    if pack == "lulu" || is_builtin(&pack) {
        return Err("默认/内置宠物不能删除".to_string());
    }
    let dir = pets_root(&app)?.join(&pack);
    if !dir.is_dir() {
        return Err(format!("宠物不存在：{pack}"));
    }
    fs::remove_dir_all(&dir).map_err(|error| format!("删除宠物失败：{error}"))?;
    let _ = fs::remove_dir_all(overlay_root(&app, &pack)?);
    emit_pack_changed(&app, &pack);
    Ok(())
}

/// 清除内置宠物的用户覆盖，恢复原版动作。
#[tauri::command]
pub fn pet_reset_overlay(app: AppHandle, pack: String) -> Result<(), String> {
    if !is_builtin(&pack) {
        return Err("只有内置宠物有可重置的覆盖".to_string());
    }
    let dir = overlay_root(&app, &pack)?;
    if dir.exists() {
        fs::remove_dir_all(&dir).map_err(|error| format!("清除覆盖失败：{error}"))?;
    }
    emit_pack_changed(&app, &pack);
    Ok(())
}
