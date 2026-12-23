//! 宠物导入：扫描用户选择的视频文件夹，调用素材管线转成播放资源，
//! 把配置与 webm 存到应用数据目录，再登记成可选的宠物包。
//!
//! 原始视频处理复用 `pipeline/`（Bun + ffmpeg），因此开发/运行环境需要 Bun 与 ffmpeg。
//! 资源通过 Tauri asset 协议读取（scope 见 tauri.conf.json）。

use std::fs;
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::thread;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager};

const VIDEO_EXTENSIONS: [&str; 3] = ["mp4", "mov", "webm"];

/// 扫描到的一个视频文件。
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportFile {
    /// 文件名（含扩展名）。
    pub file: String,
    /// 去掉扩展名后的动画名。
    pub name: String,
    /// 小写扩展名，不带点。
    pub extension: String,
}

/// 已导入的宠物包。
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportedPet {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub description: String,
    /// 宠物包绝对目录。
    pub dir: String,
}

pub(crate) fn valid_id(id: &str) -> bool {
    let mut chars = id.chars();
    let Some(first) = chars.next() else {
        return false;
    };
    if !first.is_ascii_alphanumeric() || id.len() > 64 {
        return false;
    }
    chars.all(|ch| ch.is_ascii_alphanumeric() || ch == '_' || ch == '-')
}

pub(crate) fn pets_root(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("无法定位应用数据目录：{error}"))?
        .join("pets");
    fs::create_dir_all(&dir).map_err(|error| format!("创建宠物目录失败：{error}"))?;
    Ok(dir)
}

pub(crate) fn pipeline_root(app: &AppHandle) -> Result<PathBuf, String> {
    if let Some(dir) = crate::runtime::pipeline_dir(app) {
        return Ok(dir);
    }
    let manifest = Path::new(env!("CARGO_MANIFEST_DIR"));
    let root = manifest.parent().ok_or("无法定位应用根目录")?.to_path_buf();
    if !root.join("pipeline").join("cli.ts").is_file() {
        return Err(
            "找不到素材管线 pipeline/cli.ts；安装包资源不完整，请重新安装 Deskling".to_string(),
        );
    }
    Ok(root.join("pipeline"))
}

fn validate_folder(folder: &str) -> Result<PathBuf, String> {
    let path = PathBuf::from(folder);
    if !path.is_dir() {
        return Err(format!("文件夹不存在：{folder}"));
    }
    Ok(path)
}

/** 找 Bun：优先应用内下载的版本，再找 BUN 环境变量和系统安装。 */
pub(crate) fn bun_command(app: &AppHandle) -> Command {
    if let Some(bun) = crate::runtime::bun_binary(app) {
        return Command::new(bun);
    }
    if let Ok(bun) = std::env::var("BUN") {
        if !bun.trim().is_empty() {
            return Command::new(bun);
        }
    }
    if let Some(bun) = crate::runtime::system_bun() {
        return Command::new(bun);
    }
    #[cfg(windows)]
    {
        let mut command = Command::new("cmd");
        command.args(["/C", "bun"]);
        return command;
    }
    #[cfg(not(windows))]
    {
        Command::new("bun")
    }
}

pub(crate) fn emit_log(app: &AppHandle, line: &str) {
    let line = line.trim();
    if line.is_empty() {
        return;
    }
    let _ = app.emit_to(
        "settings",
        "pet-import",
        serde_json::json!({ "kind": "log", "line": line.chars().take(500).collect::<String>() }),
    );
}

/// 去掉 JSONC 的 `//` 与 `/* */` 注释（字符串里的不动），用于只读元数据。
/// 前端有同款 parseJsonc；这里只需足够解析 `name` / `description`。
fn strip_jsonc_comments(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut chars = text.chars().peekable();
    let mut in_string = false;
    let mut escaped = false;
    while let Some(ch) = chars.next() {
        if in_string {
            out.push(ch);
            if escaped {
                escaped = false;
            } else if ch == '\\' {
                escaped = true;
            } else if ch == '"' {
                in_string = false;
            }
            continue;
        }
        if ch == '"' {
            in_string = true;
            out.push(ch);
            continue;
        }
        if ch == '/' {
            match chars.peek() {
                Some('/') => {
                    for next in chars.by_ref() {
                        if next == '\n' {
                            out.push('\n');
                            break;
                        }
                    }
                }
                Some('*') => {
                    chars.next();
                    let mut prev = '\0';
                    for next in chars.by_ref() {
                        if prev == '*' && next == '/' {
                            break;
                        }
                        prev = next;
                    }
                }
                _ => out.push(ch),
            }
            continue;
        }
        out.push(ch);
    }
    out
}

fn read_config(app: &AppHandle, pack: &str) -> Option<(String, String)> {
    let path = pets_root(app).ok()?.join(pack).join("pet.jsonc");
    let text = fs::read_to_string(path).ok()?;
    let value: serde_json::Value = serde_json::from_str(&strip_jsonc_comments(&text)).ok()?;
    let name = value
        .get("name")
        .and_then(serde_json::Value::as_str)
        .unwrap_or(pack)
        .to_string();
    let description = value
        .get("description")
        .and_then(serde_json::Value::as_str)
        .unwrap_or("")
        .to_string();
    Some((name, description))
}

/// 读取文件夹顶层的视频文件，供设置页生成角色映射。
#[tauri::command]
pub fn import_scan_folder(app: AppHandle, folder: String) -> Result<Vec<ImportFile>, String> {
    let path = validate_folder(&folder)?;
    // 允许导入向导用 asset 协议直接预览用户选中的视频（只放开这一层）。
    let _ = app.asset_protocol_scope().allow_directory(&path, false);
    let mut files = Vec::new();
    for entry in fs::read_dir(&path).map_err(|error| format!("读取文件夹失败：{error}"))? {
        let entry = entry.map_err(|error| error.to_string())?;
        if !entry
            .file_type()
            .map(|kind| kind.is_file())
            .unwrap_or(false)
        {
            continue;
        }
        let file = entry.file_name().to_string_lossy().to_string();
        let extension = Path::new(&file)
            .extension()
            .and_then(|ext| ext.to_str())
            .map(|ext| ext.to_ascii_lowercase())
            .unwrap_or_default();
        if !VIDEO_EXTENSIONS.contains(&extension.as_str()) {
            continue;
        }
        let name = Path::new(&file)
            .file_stem()
            .and_then(|stem| stem.to_str())
            .unwrap_or(&file)
            .to_string();
        files.push(ImportFile {
            file,
            name,
            extension,
        });
    }
    files.sort_by(|a, b| a.file.cmp(&b.file));
    if files.is_empty() {
        return Err("文件夹里没有 mp4 / mov / webm 视频".to_string());
    }
    Ok(files)
}

/// 已导入的宠物包列表，按名称排序。
#[tauri::command]
pub fn imported_pets_list(app: AppHandle) -> Vec<ImportedPet> {
    let Ok(root) = pets_root(&app) else {
        return Vec::new();
    };
    let Ok(entries) = fs::read_dir(root) else {
        return Vec::new();
    };
    let mut pets = Vec::new();
    for entry in entries.flatten() {
        let Ok(kind) = entry.file_type() else {
            continue;
        };
        if !kind.is_dir() {
            continue;
        }
        let id = entry.file_name().to_string_lossy().to_string();
        if !valid_id(&id) {
            continue;
        }
        let Some((name, description)) = read_config(&app, &id) else {
            continue;
        };
        pets.push(ImportedPet {
            id,
            name,
            description,
            dir: entry.path().to_string_lossy().to_string(),
        });
    }
    pets.sort_by(|a, b| a.name.cmp(&b.name));
    pets
}

/// 读取导入宠物包的配置文本。
#[tauri::command]
pub fn imported_pet_config(app: AppHandle, pack: String) -> Result<String, String> {
    if !valid_id(&pack) {
        return Err("宠物包 id 不合法".to_string());
    }
    let path = pets_root(&app)?.join(&pack).join("pet.jsonc");
    fs::read_to_string(&path).map_err(|error| format!("读取导入宠物配置失败：{error}"))
}

/// 导入一只宠物：扫描、扣像/归一化/转码、写配置，最后返回新宠物包。
///
/// 处理时间可能较长；进度通过 `pet-import` 事件发到设置窗口。
#[tauri::command]
pub async fn import_pet(
    app: AppHandle,
    folder: String,
    id: String,
    name: String,
    description: Option<String>,
    config: String,
) -> Result<ImportedPet, String> {
    let handle = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        import_blocking(handle, folder, id, name, description, config)
    })
    .await
    .map_err(|error| format!("导入任务失败：{error}"))?
}

fn import_blocking(
    app: AppHandle,
    folder: String,
    id: String,
    name: String,
    description: Option<String>,
    config: String,
) -> Result<ImportedPet, String> {
    if !valid_id(&id) {
        return Err("宠物包 id 只能包含字母、数字、下划线和短横线，且不能以符号开头".to_string());
    }
    let name = name.trim().chars().take(40).collect::<String>();
    if name.is_empty() {
        return Err("宠物名字不能为空".to_string());
    }
    if config.len() > 200_000 {
        return Err("生成的配置过大".to_string());
    }
    let parsed: serde_json::Value =
        serde_json::from_str(&config).map_err(|_| "生成的配置不是合法 JSON".to_string())?;
    if parsed
        .get("animations")
        .and_then(|value| value.get("idle"))
        .and_then(serde_json::Value::as_array)
        .is_none_or(|idle| idle.is_empty())
    {
        return Err("生成的配置缺少待机动画".to_string());
    }
    let mut parsed = parsed;
    if let Some(description) = description.as_deref() {
        let description = description.trim().chars().take(200).collect::<String>();
        if !description.is_empty() {
            if let Some(object) = parsed.as_object_mut() {
                object.insert(
                    "description".to_string(),
                    serde_json::Value::String(description),
                );
            }
        }
    }
    let config = serde_json::to_string_pretty(&parsed)
        .map_err(|error| format!("序列化宠物配置失败：{error}"))?;

    let folder = validate_folder(&folder)?;
    let root = pets_root(&app)?;
    let pack_dir = root.join(&id);
    if pack_dir.exists() {
        return Err(format!("宠物包 {id} 已存在，请换一个 id"));
    }
    let anim_dir = pack_dir.join("anim");
    fs::create_dir_all(&anim_dir).map_err(|error| format!("创建宠物目录失败：{error}"))?;

    let result = (|| {
        let pipeline = pipeline_root(&app)?;
        // 用 import- 前缀隔离管线工作区，避免覆盖 lulu 等现有包的 source/step。
        let work_pack = format!("import-{}", id.chars().take(50).collect::<String>());
        emit_log(&app, "开始导入，准备素材管线…");
        let mut command = bun_command(&app);
        crate::runtime::configure_pipeline(&mut command, &app);
        command
            .current_dir(&pipeline)
            .arg("cli.ts")
            .arg("import")
            .arg("--pack")
            .arg(&work_pack)
            .arg("--input")
            .arg(&folder)
            .arg("--out")
            .arg(&anim_dir)
            .arg("--force")
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .stdin(Stdio::null());
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            // CREATE_NO_WINDOW：不要为导入子进程弹控制台。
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
        // 中间素材只用于本次导入；播放变体已经复制到 anim/，工作区可以删掉。
        if let Some(work) = crate::runtime::pipeline_work_root(&app) {
            let _ = fs::remove_dir_all(work.join(&work_pack));
        }
        if !status.success() {
            return Err(format!(
                "素材管线失败（退出码 {:?}），请查看导入日志",
                status.code()
            ));
        }
        let outputs = fs::read_dir(&anim_dir)
            .map_err(|error| error.to_string())?
            .filter_map(Result::ok)
            .filter(|entry| {
                entry
                    .file_name()
                    .to_string_lossy()
                    .to_ascii_lowercase()
                    .ends_with(".webm")
            })
            .count();
        if outputs == 0 {
            return Err("素材管线没有产出 webm".to_string());
        }
        if cfg!(target_os = "macos") {
            emit_log(&app, "macOS：正在生成 HEVC 透明动画…");
            crate::hevc::convert_pack(
                &app,
                &pack_dir,
                &std::sync::atomic::AtomicBool::new(false),
                |done, total, message| {
                    if done == total || done % 10 == 0 {
                        emit_log(&app, &format!("{message}（{done}/{total}）"));
                    }
                },
            )?;
        }
        emit_log(&app, &format!("转码完成：{outputs} 个动画，写入配置…"));
        fs::write(pack_dir.join("pet.jsonc"), config)
            .map_err(|error| format!("写入宠物配置失败：{error}"))?;
        Ok(ImportedPet {
            id: id.clone(),
            name,
            description: description.unwrap_or_default(),
            dir: pack_dir.to_string_lossy().to_string(),
        })
    })();

    if result.is_err() {
        let _ = fs::remove_dir_all(&pack_dir);
    }
    result
}

#[cfg(test)]
mod tests {
    use super::strip_jsonc_comments;

    #[test]
    fn strips_comments_but_keeps_strings() {
        let text = r#"// head
{
  "name": "Lulu", // trailing
  "description": "http://example.com // not a comment",
  "note": "a /* b */ c",
  /* block */
  "n": 1
}"#;
        let value: serde_json::Value = serde_json::from_str(&strip_jsonc_comments(text)).unwrap();
        assert_eq!(value["name"], "Lulu");
        assert_eq!(value["description"], "http://example.com // not a comment");
        assert_eq!(value["note"], "a /* b */ c");
        assert_eq!(value["n"], 1);
    }

    #[test]
    fn keeps_escaped_quotes_inside_strings() {
        let text = r#"{"name": "Lulu \"the\" pet", "n": 1}"#;
        let value: serde_json::Value = serde_json::from_str(&strip_jsonc_comments(text)).unwrap();
        assert_eq!(value["name"], "Lulu \"the\" pet");
    }
}
