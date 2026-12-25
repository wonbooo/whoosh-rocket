//! 首次启动引导：宠物素材包与便携运行时（Node / Bun / ffmpeg）都由应用内下载。
//!
//! 办公模式不准备可选组件。用户打开组件管理器后按所选功能
//! 检查缺失项，在 `setup` 窗口里按顺序下载、校验、解压：
//! - 宠物素材包：GitHub Releases 的 `manifest.json` + zip，校验 sha256 后解压到
//!   应用数据目录的 `pets/lulu`；
//! - Node / Bun / ffmpeg：按平台下载官方/发行方包（Windows zip，macOS/Linux
//!   Node 用 tar.gz、ffmpeg 用 gzip），解压到应用数据目录的 `runtime`。
//!
//! 系统里已有可用版本时就跳过对应下载（Node 要求 >= 22.13）。

use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Emitter, Manager, State};

use crate::hevc;
use crate::runtime;

pub const PET_PACK: &str = "lulu";
mod archive;
mod installation;
pub mod offline;
mod sources;
use archive::*;
#[cfg(test)]
use installation::copy_dir;
use installation::install;
use offline::import_offline_archive;
#[cfg(test)]
use offline::{find_offline_pet, find_offline_vendor, offline_root};
use sources::{
    node_digest, runtime_sources, ArchiveKind, AssetSource, BUN_VERSION, FREELMAPI_SHA256,
    NODE_VERSION,
};
/// 允许通过 DESKLING_ASSET_MANIFEST 指定离线素材来源。
const MANIFEST_URL: &str =
    "https://github.com/wonbooo/mcp-toys/releases/download/pets-v1.0.0/manifest.json";

#[derive(Deserialize, Clone, Copy)]
pub struct Components {
    pets: bool,
    ai: bool,
    video: bool,
}
impl Components {
    fn needs_ffmpeg(self) -> bool {
        self.video || (self.pets && cfg!(target_os = "macos"))
    }
    fn validate(self) -> Result<(), String> {
        if self.pets || self.ai || self.video {
            Ok(())
        } else {
            Err("请至少选择一项可选功能".into())
        }
    }
}

#[derive(Clone, Default)]
pub struct BootstrapState {
    running: Arc<AtomicBool>,
    cancel: Arc<AtomicBool>,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct BootstrapItem {
    pub id: String,
    pub label: String,
    pub ready: bool,
    pub detail: Option<String>,
    pub required: bool,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct BootstrapStatus {
    pub ready: bool,
    pub pet_ready: bool,
    pub running: bool,
    pub items: Vec<BootstrapItem>,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct BootstrapProgress {
    pub item: String,
    pub label: String,
    /// download | extract | done | error
    pub phase: String,
    pub received: u64,
    pub total: Option<u64>,
    pub percent: Option<f64>,
    pub message: Option<String>,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct BootstrapDone {
    pub ok: bool,
    pub cancelled: bool,
    pub errors: Vec<String>,
    pub status: BootstrapStatus,
}

#[derive(Deserialize, Clone)]
struct PackEntry {
    id: String,
    #[serde(default)]
    version: String,
    url: String,
    #[serde(default)]
    sha256: Option<String>,
    #[serde(default)]
    size: Option<u64>,
}

#[derive(Deserialize)]
struct Manifest {
    packs: Vec<PackEntry>,
}

pub fn pets_dir(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map(|dir| dir.join("pets"))
        .map_err(|error| format!("无法定位应用数据目录：{error}"))
}

/// 下载目录里的宠物包（首启装好的或用户手动放进来的）。
pub fn downloaded_pet_dir(app: &AppHandle) -> Option<PathBuf> {
    pets_dir(app)
        .ok()
        .map(|dir| dir.join(PET_PACK))
        .filter(|dir| dir.join("pet.jsonc").is_file())
}

/// 宠物包目录：优先下载目录，开发模式下回落到 public/pets。
pub fn pet_dir(app: &AppHandle) -> Option<PathBuf> {
    if let Some(dir) = downloaded_pet_dir(app) {
        return Some(dir);
    }
    #[cfg(debug_assertions)]
    {
        // 开发目录里如果放了素材（不提交仓库），`bun run dev` 就不用先下载。
        let dev = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("public")
            .join("pets")
            .join(PET_PACK);
        if dev.join("pet.jsonc").is_file() {
            return Some(dev);
        }
    }
    None
}

pub fn pet_available(app: &AppHandle) -> bool {
    pet_ready(app) && pet_mov_ready(app)
}
pub fn pet_ready(app: &AppHandle) -> bool {
    pet_dir(app).is_some()
}

/// macOS 上所有 WebM 都要有对应的 HEVC mov，宠物才会透明显示。
fn pet_mov_ready(app: &AppHandle) -> bool {
    if !cfg!(target_os = "macos") {
        return true;
    }
    let Some(pack) = pet_dir(app) else {
        return false;
    };
    let anim = pack.join("anim");
    let mov = pack.join(hevc::MOV_DIR);
    let Ok(entries) = fs::read_dir(&anim) else {
        return false;
    };
    let mut total = 0;
    for entry in entries.flatten() {
        let path = entry.path();
        if path
            .extension()
            .is_none_or(|extension| !extension.eq_ignore_ascii_case("webm"))
        {
            continue;
        }
        total += 1;
        let Some(stem) = path.file_stem().and_then(|value| value.to_str()) else {
            return false;
        };
        let target = mov.join(format!("{stem}.mov"));
        let Ok(meta) = fs::metadata(&target) else {
            return false;
        };
        if !meta.is_file() || meta.len() == 0 {
            return false;
        }
    }
    total > 0
}

fn node_ready(app: &AppHandle) -> bool {
    runtime::node_binary(app).is_some()
}

fn bun_ready(app: &AppHandle) -> bool {
    runtime::bun_binary(app).is_some() || runtime::system_bun().is_some()
}

fn ffmpeg_ready(app: &AppHandle) -> bool {
    (runtime::ffmpeg_binary(app).is_some() && runtime::ffprobe_binary(app).is_some())
        || runtime::system_ffmpeg().is_some()
}

fn pipeline_ready(app: &AppHandle) -> bool {
    runtime::pipeline_dir(app).is_some()
}

fn detail(path: Option<PathBuf>) -> Option<String> {
    path.map(|path| path.to_string_lossy().to_string())
}

pub fn status(app: &AppHandle) -> BootstrapStatus {
    let pet = pet_ready(app);
    let node_path = runtime::node_binary(app);
    let node = node_path.is_some();
    let freellmapi = crate::freellmapi::vendor_ready(app);
    let bun = bun_ready(app);
    let ffmpeg = ffmpeg_ready(app);
    let pipeline = pipeline_ready(app);
    let pet_mov = pet_mov_ready(app);

    let pet_detail = if pet {
        pets_dir(app)
            .ok()
            .map(|dir| dir.join(PET_PACK))
            .filter(|dir| dir.join("pet.jsonc").is_file())
            .map(|dir| dir.to_string_lossy().to_string())
            .or_else(|| Some("开发目录内置素材".to_string()))
    } else {
        None
    };

    let mut items = vec![
        BootstrapItem {
            id: "pets".into(),
            label: "宠物素材包（Lulu）".into(),
            ready: pet,
            detail: pet_detail,
            required: true,
        },
        BootstrapItem {
            id: "node".into(),
            label: "Node 运行时".into(),
            ready: node,
            detail: detail(node_path),
            required: false,
        },
        BootstrapItem {
            id: "freellmapi".into(),
            label: "FreeLLMAPI 路由器".into(),
            ready: freellmapi,
            detail: if freellmapi {
                detail(crate::freellmapi::vendor_dir(app))
            } else {
                None
            },
            required: false,
        },
        BootstrapItem {
            id: "bun".into(),
            label: "Bun 运行时".into(),
            ready: bun,
            detail: detail(runtime::bun_binary(app).or_else(runtime::system_bun)),
            required: false,
        },
        BootstrapItem {
            id: "ffmpeg".into(),
            label: "ffmpeg / ffprobe".into(),
            ready: ffmpeg,
            detail: detail(
                runtime::ffmpeg_binary(app)
                    .or_else(runtime::system_ffmpeg)
                    .or_else(|| runtime::ffprobe_binary(app)),
            ),
            required: false,
        },
        BootstrapItem {
            id: "pipeline".into(),
            label: "素材管线".into(),
            ready: pipeline,
            detail: detail(runtime::pipeline_dir(app))
                .or_else(|| Some("缺失，请重新安装应用".into())),
            required: false,
        },
    ];

    if cfg!(target_os = "macos") {
        let mov_detail = if pet_mov {
            pet_dir(app).map(|dir| dir.join(hevc::MOV_DIR).to_string_lossy().to_string())
        } else {
            Some("首次需要把 WebM 转成 HEVC，约几分钟".to_string())
        };
        items.insert(
            1,
            BootstrapItem {
                id: "pets-mov".into(),
                label: "macOS 透明动画".into(),
                ready: pet_mov,
                detail: mov_detail,
                required: true,
            },
        );
    }

    let running = app
        .try_state::<BootstrapState>()
        .map(|state| state.running.load(Ordering::SeqCst))
        .unwrap_or(false);

    BootstrapStatus {
        // 素材管线随安装包提供、不参与下载；缺失时不让首启流程卡死。
        ready: pet && pet_mov,
        pet_ready: pet && pet_mov,
        running,
        items,
    }
}

#[tauri::command]
pub async fn bootstrap_status(app: AppHandle) -> Result<BootstrapStatus, String> {
    tauri::async_runtime::spawn_blocking(move || status(&app))
        .await
        .map_err(|_| "无法检查组件状态".into())
}

#[tauri::command]
pub fn bootstrap_start(
    app: AppHandle,
    state: State<'_, BootstrapState>,
    selection: Components,
) -> Result<(), String> {
    selection.validate()?;
    if state.running.swap(true, Ordering::SeqCst) {
        return Ok(());
    }
    state.cancel.store(false, Ordering::SeqCst);
    let running = state.running.clone();
    let cancel = state.cancel.clone();
    tauri::async_runtime::spawn(async move {
        let mut done = run(&app, cancel, selection).await;
        done.status.running = false;
        running.store(false, Ordering::SeqCst);
        let _ = app.emit("bootstrap-done", done);
    });
    Ok(())
}

#[tauri::command]
pub fn bootstrap_cancel(state: State<'_, BootstrapState>) {
    state.cancel.store(true, Ordering::SeqCst);
}

#[tauri::command]
pub async fn bootstrap_enter(app: AppHandle) -> Result<(), String> {
    if !pet_ready(&app) || !pet_mov_ready(&app) {
        return Err("宠物素材还没准备好".into());
    }
    crate::desktop::enter(&app)
}

#[tauri::command]
pub async fn bootstrap_open(app: AppHandle) -> Result<(), String> {
    open_setup(&app)
}

/// 从离线 zip 导入首次启动资源，网络不好时不必再下载。
#[tauri::command]
pub async fn bootstrap_import(
    app: AppHandle,
    state: State<'_, BootstrapState>,
    path: String,
    digest: String,
    selection: Components,
) -> Result<BootstrapStatus, String> {
    selection.validate()?;
    if state.running.swap(true, Ordering::SeqCst) {
        return Err("正在准备资源，请稍后再导入".into());
    }
    state.cancel.store(false, Ordering::SeqCst);
    let result = tauri::async_runtime::spawn_blocking({
        let app = app.clone();
        let cancel = state.cancel.clone();
        move || import_offline_archive(&app, Path::new(&path), selection, &digest, &cancel)
    })
    .await
    .map_err(|error| format!("导入任务失败：{error}"));
    state.running.store(false, Ordering::SeqCst);
    result??;
    let next = bootstrap_status(app.clone()).await?;
    let _ = app.emit(
        "bootstrap-done",
        serde_json::json!({"status":next,"cancelled":false,"errors":[]}),
    );
    Ok(next)
}

pub fn open_setup(app: &AppHandle) -> Result<(), String> {
    let window = crate::desktop::ensure_setup(app)?;
    window.show().map_err(|e| e.to_string())?;
    window.set_focus().map_err(|e| e.to_string())?;
    let _ = app.emit_to("setup", "bootstrap-opened", ());
    Ok(())
}

async fn run(app: &AppHandle, cancel: Arc<AtomicBool>, selection: Components) -> BootstrapDone {
    let client = match reqwest::Client::builder()
        .user_agent(format!("Deskling/{}", env!("CARGO_PKG_VERSION")))
        .connect_timeout(Duration::from_secs(30))
        .read_timeout(Duration::from_secs(60))
        .redirect(reqwest::redirect::Policy::limited(10))
        .build()
    {
        Ok(client) => client,
        Err(error) => {
            return BootstrapDone {
                ok: false,
                cancelled: false,
                errors: vec![format!("初始化下载器失败：{error}")],
                status: status(app),
            };
        }
    };

    let mut errors = Vec::new();

    if selection.pets && !pet_ready(app) {
        if let Err(error) = install_pet(app, &client, &cancel).await {
            errors.push(format!("宠物素材包：{error}"));
        }
    }
    if selection.ai && !cancel.load(Ordering::SeqCst) && !node_ready(app) {
        if let Err(error) = install_node(app, &client, &cancel).await {
            errors.push(format!("Node：{error}"));
        }
    }
    if selection.ai && !cancel.load(Ordering::SeqCst) && !crate::freellmapi::vendor_ready(app) {
        if let Err(error) = install_freellmapi(app, &client, &cancel).await {
            errors.push(format!("FreeLLMAPI：{error}"));
        }
    }
    if selection.video && !cancel.load(Ordering::SeqCst) && !bun_ready(app) {
        if let Err(error) = install_bun(app, &client, &cancel).await {
            errors.push(format!("Bun：{error}"));
        }
    }
    if selection.needs_ffmpeg() && !cancel.load(Ordering::SeqCst) && !ffmpeg_ready(app) {
        if let Err(error) = install_ffmpeg(app, &client, &cancel).await {
            errors.push(format!("ffmpeg：{error}"));
        }
    }

    // WKWebView 不支持 WebM alpha；ffmpeg 就绪后把宠物动画转成 HEVC mov。
    if selection.pets
        && cfg!(target_os = "macos")
        && !cancel.load(Ordering::SeqCst)
        && pet_ready(app)
        && !pet_mov_ready(app)
        && ffmpeg_ready(app)
    {
        let label = "macOS 透明动画";
        if let Some(dir) = pet_dir(app) {
            emit_progress(
                app,
                "pets-mov",
                label,
                "extract",
                0,
                None,
                Some("正在把 WebM 转成 HEVC，首次需要几分钟…".into()),
            );
            let handle = app.clone();
            let stop = cancel.clone();
            let result = tauri::async_runtime::spawn_blocking(move || {
                hevc::convert_pack(&handle, &dir, &stop, |done, total, message| {
                    emit_progress(
                        &handle,
                        "pets-mov",
                        label,
                        "extract",
                        done,
                        Some(total),
                        Some(message.to_string()),
                    );
                })
            })
            .await;
            match result {
                Ok(Ok(())) => emit_progress(app, "pets-mov", label, "done", 0, None, None),
                Ok(Err(error)) => {
                    emit_progress(
                        app,
                        "pets-mov",
                        label,
                        "error",
                        0,
                        None,
                        Some(error.clone()),
                    );
                    errors.push(format!("macOS 透明动画：{error}"));
                }
                Err(error) => {
                    let message = format!("转换任务失败：{error}");
                    emit_progress(
                        app,
                        "pets-mov",
                        label,
                        "error",
                        0,
                        None,
                        Some(message.clone()),
                    );
                    errors.push(message);
                }
            }
        }
    }

    let cancelled = cancel.load(Ordering::SeqCst);
    let current = status(app);

    BootstrapDone {
        ok: errors.is_empty(),
        cancelled,
        errors,
        status: current,
    }
}

fn emit_progress(
    app: &AppHandle,
    item: &str,
    label: &str,
    phase: &str,
    received: u64,
    total: Option<u64>,
    message: Option<String>,
) {
    let percent = total
        .filter(|total| *total > 0)
        .map(|total| (received as f64 / total as f64 * 1000.0).round() / 10.0);
    let _ = app.emit(
        "bootstrap-progress",
        BootstrapProgress {
            item: item.to_string(),
            label: label.to_string(),
            phase: phase.to_string(),
            received,
            total,
            percent,
            message,
        },
    );
}

fn local_path(value: &str) -> Option<PathBuf> {
    if let Some(rest) = value.strip_prefix("file://") {
        let trimmed = rest.strip_prefix('/').unwrap_or(rest);
        let path = PathBuf::from(trimmed);
        if path.is_file() {
            return Some(path);
        }
    }
    let path = PathBuf::from(value);
    (path.is_absolute() && path.is_file()).then_some(path)
}

/// 清单里的 `url` 支持相对路径（相对于清单所在目录）。发布脚本默认写相对路径，
/// 这样清单和素材包放在哪个仓库、哪个 Release 下都能对上。
fn resolve_asset_url(manifest_url: &str, entry_url: &str) -> String {
    let entry_url = entry_url.trim();
    if entry_url.contains("://") || Path::new(entry_url).is_absolute() {
        return entry_url.to_string();
    }
    reqwest::Url::parse(manifest_url)
        .ok()
        .and_then(|base| base.join(entry_url).ok())
        .map(|url| url.to_string())
        .unwrap_or_else(|| entry_url.to_string())
}

/// 清单里的绝对地址失效（比如仓库改名或素材搬了位置）时，再试同一 Release 下的同名文件。
/// 下载后仍会校验 sha256，内容不对不会装进去。
fn fallback_asset_url(manifest_url: &str, entry_url: &str) -> Option<String> {
    let entry = reqwest::Url::parse(entry_url).ok()?;
    if !matches!(entry.scheme(), "http" | "https") {
        return None;
    }
    let name = entry.path_segments()?.next_back()?.to_string();
    if name.is_empty() {
        return None;
    }
    let candidate = reqwest::Url::parse(manifest_url).ok()?.join(&name).ok()?;
    (candidate != entry).then(|| candidate.to_string())
}

async fn fetch_bytes(client: &reqwest::Client, url: &str) -> Result<Vec<u8>, String> {
    if let Some(path) = local_path(url) {
        return fs::read(path).map_err(|error| format!("读取清单失败：{error}"));
    }
    let response = client
        .get(url)
        .send()
        .await
        .map_err(|error| format!("读取清单失败：{error}"))?;
    if !response.status().is_success() {
        let hint = if response.status() == reqwest::StatusCode::NOT_FOUND {
            "（素材仓库或 Release 还没发布）"
        } else {
            ""
        };
        return Err(format!("读取清单失败：HTTP {}{hint}", response.status()));
    }
    response
        .bytes()
        .await
        .map(|bytes| bytes.to_vec())
        .map_err(|error| format!("读取清单失败：{error}"))
}

async fn download_to(
    app: &AppHandle,
    client: &reqwest::Client,
    item: &str,
    label: &str,
    url: &str,
    dest: &Path,
    cancel: &AtomicBool,
) -> Result<(), String> {
    if let Some(parent) = dest.parent() {
        fs::create_dir_all(parent).map_err(|error| format!("创建下载目录失败：{error}"))?;
    }

    if let Some(path) = local_path(url) {
        fs::copy(&path, dest).map_err(|error| format!("复制本地文件失败：{error}"))?;
        let size = fs::metadata(dest).map(|meta| meta.len()).unwrap_or(0);
        emit_progress(app, item, label, "download", size, Some(size), None);
        return Ok(());
    }

    let mut last_error = String::new();
    for attempt in 1..=3u32 {
        match download_http(app, client, item, label, url, dest, cancel).await {
            Ok(()) => return Ok(()),
            Err(error) => {
                if cancel.load(Ordering::SeqCst) {
                    return Err("已取消".into());
                }
                // HTTP 4xx/5xx 重试没有意义（比如素材地址写错），交给上层走备用地址。
                if error.starts_with("下载失败：HTTP ") {
                    return Err(error);
                }
                last_error = error;
                if attempt < 3 {
                    let _ = fs::remove_file(dest);
                    emit_progress(
                        app,
                        item,
                        label,
                        "download",
                        0,
                        None,
                        Some(format!("下载中断，正在重试（{}/3）…", attempt + 1)),
                    );
                    tokio::time::sleep(Duration::from_secs(2)).await;
                }
            }
        }
    }
    let _ = fs::remove_file(dest);
    Err(format!("{last_error}（已尝试 3 次）"))
}

async fn download_http(
    app: &AppHandle,
    client: &reqwest::Client,
    item: &str,
    label: &str,
    url: &str,
    dest: &Path,
    cancel: &AtomicBool,
) -> Result<(), String> {
    let response = client
        .get(url)
        .send()
        .await
        .map_err(|error| format!("下载失败：{error}"))?;
    if !response.status().is_success() {
        return Err(format!("下载失败：HTTP {}", response.status()));
    }

    const LIMIT: u64 = 1024 * 1024 * 1024;
    let total = response.content_length();
    if total.is_some_and(|len| len > LIMIT) {
        return Err("组件下载超过 1 GB".into());
    }
    let mut file = File::create(dest).map_err(|error| format!("创建文件失败：{error}"))?;
    let mut stream = response.bytes_stream();
    let mut received = 0u64;
    let mut last_emit = Instant::now() - Duration::from_secs(1);
    emit_progress(app, item, label, "download", 0, total, None);

    while let Some(chunk) = stream.next().await {
        if cancel.load(Ordering::SeqCst) {
            return Err("已取消".into());
        }
        let chunk = chunk.map_err(|error| format!("下载中断：{error}"))?;
        if received + chunk.len() as u64 > LIMIT {
            return Err("组件下载超过 1 GB".into());
        }
        file.write_all(&chunk)
            .map_err(|error| format!("写入文件失败：{error}"))?;
        received += chunk.len() as u64;
        if last_emit.elapsed() >= Duration::from_millis(250) {
            last_emit = Instant::now();
            emit_progress(app, item, label, "download", received, total, None);
        }
    }
    file.flush()
        .map_err(|error| format!("写入文件失败：{error}"))?;
    emit_progress(app, item, label, "download", received, total, None);
    Ok(())
}

async fn install_node(
    app: &AppHandle,
    client: &reqwest::Client,
    cancel: &AtomicBool,
) -> Result<(), String> {
    let label = format!("Node {NODE_VERSION}");
    let source = runtime_sources().node;
    let temp = std::env::temp_dir().join(format!("deskling-node-{}", rand::random::<u64>()));
    fs::create_dir_all(&temp).map_err(|error| format!("创建临时目录失败：{error}"))?;
    let archive_path = temp.join("node-download");
    let result = async {
        download_to(
            app,
            client,
            "node",
            &label,
            source.url,
            &archive_path,
            cancel,
        )
        .await?;
        if sha256_file(&archive_path)? != node_digest(source.url)? {
            return Err("Node 压缩包校验失败，未安装".into());
        }
        if cancel.load(Ordering::SeqCst) {
            return Err("已取消".into());
        }
        emit_progress(
            app,
            "node",
            &label,
            "extract",
            0,
            None,
            Some("正在解压 Node…".into()),
        );
        let root = runtime::data_root(app).ok_or("无法定位应用数据目录")?;
        let dest = root.join("node");
        fs::create_dir_all(&dest).map_err(|error| format!("创建 Node 目录失败：{error}"))?;
        let next = temp.join(runtime_exe("node"));
        extract_source(&archive_path, &source, &next)?;
        if !runtime::node_works(&next) {
            return Err(runtime::MISSING_NODE.into());
        }
        install(vec![(next, dest.join(runtime_exe("node")))], cancel)?;
        Ok::<(), String>(())
    }
    .await;
    let _ = fs::remove_dir_all(&temp);
    match &result {
        Ok(()) => emit_progress(app, "node", &label, "done", 0, None, None),
        Err(error) => emit_progress(app, "node", &label, "error", 0, None, Some(error.clone())),
    }
    result
}

fn verify_archive(path: &Path, source: &AssetSource) -> Result<(), String> {
    if sha256_file(path)? != sources::tool_digest(source.url)? {
        return Err(format!("{} 下载文件校验失败，未安装", source.entry));
    }
    Ok(())
}

async fn install_bun(
    app: &AppHandle,
    client: &reqwest::Client,
    cancel: &AtomicBool,
) -> Result<(), String> {
    let label = format!("Bun {BUN_VERSION}");
    let source = runtime_sources().bun;
    let temp = std::env::temp_dir().join(format!("deskling-bun-{}", rand::random::<u64>()));
    fs::create_dir_all(&temp).map_err(|error| format!("创建临时目录失败：{error}"))?;
    let archive_path = temp.join("bun-download");
    let result = async {
        download_to(
            app,
            client,
            "bun",
            &label,
            source.url,
            &archive_path,
            cancel,
        )
        .await?;
        verify_archive(&archive_path, &source)?;
        emit_progress(
            app,
            "bun",
            &label,
            "extract",
            0,
            None,
            Some("正在解压 Bun…".into()),
        );
        let root = runtime::data_root(app).ok_or("无法定位应用数据目录")?;
        let dest = root.join("bun");
        fs::create_dir_all(&dest).map_err(|error| format!("创建 Bun 目录失败：{error}"))?;
        let next = temp.join(runtime_exe("bun"));
        extract_source(&archive_path, &source, &next)?;
        verify_binary(&next, &["--version"])?;
        install(vec![(next, dest.join(runtime_exe("bun")))], cancel)?;
        Ok::<(), String>(())
    }
    .await;
    let _ = fs::remove_dir_all(&temp);
    match &result {
        Ok(()) => emit_progress(app, "bun", &label, "done", 0, None, None),
        Err(error) => emit_progress(app, "bun", &label, "error", 0, None, Some(error.clone())),
    }
    result
}

async fn install_ffmpeg(
    app: &AppHandle,
    client: &reqwest::Client,
    cancel: &AtomicBool,
) -> Result<(), String> {
    let label = "ffmpeg / ffprobe".to_string();
    let sources = runtime_sources();
    let temp = std::env::temp_dir().join(format!("deskling-ffmpeg-{}", rand::random::<u64>()));
    fs::create_dir_all(&temp).map_err(|error| format!("创建临时目录失败：{error}"))?;
    let ffmpeg_archive = temp.join("ffmpeg-download");
    let ffprobe_archive = temp.join("ffprobe-download");
    let result = async {
        download_to(
            app,
            client,
            "ffmpeg",
            &label,
            sources.ffmpeg.url,
            &ffmpeg_archive,
            cancel,
        )
        .await?;
        verify_archive(&ffmpeg_archive, &sources.ffmpeg)?;
        emit_progress(
            app,
            "ffmpeg",
            &label,
            "extract",
            0,
            None,
            Some("正在解压 ffmpeg…".into()),
        );
        let root = runtime::data_root(app).ok_or("无法定位应用数据目录")?;
        let dest = root.join("ffmpeg");
        fs::create_dir_all(&dest).map_err(|error| format!("创建 ffmpeg 目录失败：{error}"))?;
        extract_source(
            &ffmpeg_archive,
            &sources.ffmpeg,
            &temp.join(runtime_exe("ffmpeg")),
        )?;
        let probe_archive = if sources.ffprobe.url == sources.ffmpeg.url {
            &ffmpeg_archive
        } else {
            download_to(
                app,
                client,
                "ffmpeg",
                &label,
                sources.ffprobe.url,
                &ffprobe_archive,
                cancel,
            )
            .await?;
            verify_archive(&ffprobe_archive, &sources.ffprobe)?;
            &ffprobe_archive
        };
        extract_source(
            probe_archive,
            &sources.ffprobe,
            &temp.join(runtime_exe("ffprobe")),
        )?;
        let mut pending = vec![];
        for name in ["ffmpeg", "ffprobe"] {
            let file = temp.join(runtime_exe(name));
            verify_binary(&file, &["-version"])?;
            pending.push((file, dest.join(runtime_exe(name))));
        }
        install(pending, cancel)?;
        Ok::<(), String>(())
    }
    .await;
    let _ = fs::remove_dir_all(&temp);
    match &result {
        Ok(()) => emit_progress(app, "ffmpeg", &label, "done", 0, None, None),
        Err(error) => emit_progress(app, "ffmpeg", &label, "error", 0, None, Some(error.clone())),
    }
    result
}

#[cfg(windows)]
fn runtime_exe(name: &str) -> String {
    format!("{name}.exe")
}

#[cfg(not(windows))]
fn runtime_exe(name: &str) -> String {
    name.to_string()
}

async fn install_pet(
    app: &AppHandle,
    client: &reqwest::Client,
    cancel: &AtomicBool,
) -> Result<(), String> {
    let label = "宠物素材包（Lulu）".to_string();
    let manifest_url = std::env::var("DESKLING_ASSET_MANIFEST")
        .ok()
        .filter(|value| !value.trim().is_empty())
        .unwrap_or_else(|| MANIFEST_URL.to_string());

    emit_progress(
        app,
        "pets",
        &label,
        "download",
        0,
        None,
        Some("正在读取素材清单…".into()),
    );
    let bytes = fetch_bytes(client, &manifest_url).await?;
    let manifest: Manifest =
        serde_json::from_slice(&bytes).map_err(|error| format!("素材清单解析失败：{error}"))?;
    let entry = manifest
        .packs
        .into_iter()
        .find(|pack| pack.id == PET_PACK)
        .ok_or("素材清单里没有 lulu 宠物包")?;

    let temp = std::env::temp_dir().join(format!("deskling-pet-{}", rand::random::<u64>()));
    fs::create_dir_all(&temp).map_err(|error| format!("创建临时目录失败：{error}"))?;
    let zip_path = temp.join(format!("{PET_PACK}.zip"));

    let result = async {
        let asset_url = resolve_asset_url(&manifest_url, &entry.url);
        if let Err(error) =
            download_to(app, client, "pets", &label, &asset_url, &zip_path, cancel).await
        {
            if cancel.load(Ordering::SeqCst) {
                return Err(error);
            }
            let Some(fallback) = fallback_asset_url(&manifest_url, &asset_url) else {
                return Err(error);
            };
            emit_progress(
                app,
                "pets",
                &label,
                "download",
                0,
                None,
                Some("清单里的素材地址不可用，正在尝试同一 Release 内的同名文件…".into()),
            );
            download_to(app, client, "pets", &label, &fallback, &zip_path, cancel)
                .await
                .map_err(|fallback_error| format!("{error}；备用地址也失败：{fallback_error}"))?;
        }

        let actual_size = fs::metadata(&zip_path)
            .map_err(|error| format!("读取下载文件失败：{error}"))?
            .len();
        if let Some(expected) = entry.size {
            if actual_size != expected {
                return Err(format!(
                    "素材包大小不匹配（期望 {expected}，实际 {actual_size}）"
                ));
            }
        }
        if let Some(expected) = entry.sha256.as_deref() {
            emit_progress(
                app,
                "pets",
                &label,
                "extract",
                0,
                None,
                Some("正在校验素材包…".into()),
            );
            let actual = sha256_file(&zip_path)?;
            if !actual.eq_ignore_ascii_case(expected.trim()) {
                return Err(format!(
                    "素材包 sha256 不匹配（期望 {expected}，实际 {actual}）"
                ));
            }
        }

        emit_progress(
            app,
            "pets",
            &label,
            "extract",
            0,
            None,
            Some("正在解压素材包…".into()),
        );
        let pets = pets_dir(app)?;
        let staging = pets.join(format!(".staging-{PET_PACK}"));
        if staging.exists() {
            fs::remove_dir_all(&staging).map_err(|error| format!("清理旧临时目录失败：{error}"))?;
        }
        fs::create_dir_all(&staging).map_err(|error| format!("创建临时目录失败：{error}"))?;
        unpack(&zip_path, &staging, cancel)?;

        let pack_root = find_pack_root(&staging)?;
        validate_pack(&pack_root)?;

        let target = pets.join(PET_PACK);
        if !entry.version.trim().is_empty() {
            fs::write(pack_root.join(".deskling-version"), entry.version.trim())
                .map_err(|_| "写入素材版本失败")?;
        }
        install(vec![(pack_root, target)], cancel)?;
        let _ = fs::remove_dir_all(&staging);
        Ok::<(), String>(())
    }
    .await;

    let _ = fs::remove_dir_all(&temp);
    match &result {
        Ok(()) => emit_progress(app, "pets", &label, "done", 0, None, None),
        Err(error) => emit_progress(app, "pets", &label, "error", 0, None, Some(error.clone())),
    }
    result
}

async fn install_freellmapi(
    app: &AppHandle,
    client: &reqwest::Client,
    cancel: &AtomicBool,
) -> Result<(), String> {
    let version = crate::freellmapi::VENDOR_VERSION;
    let label = format!("FreeLLMAPI {version}");
    let base = crate::freellmapi::base_dir(app).ok_or("无法定位应用数据目录")?;
    fs::create_dir_all(&base).map_err(|error| format!("创建 FreeLLMAPI 目录失败：{error}"))?;
    let stage = base.join(format!(".stage-{}", rand::random::<u64>()));
    fs::create_dir_all(&stage).map_err(|error| format!("创建临时目录失败：{error}"))?;
    let archive_path = stage.join("dsh-freellmapi.tgz");

    let result = async {
        let urls = if let Ok(url) = std::env::var("DESKLING_FREELMAPI_URL") {
            vec![url]
        } else {
            vec![
                format!(
                    "https://registry.npmjs.org/dsh-freellmapi/-/dsh-freellmapi-{version}.tgz"
                ),
                format!(
                    "https://registry.npmmirror.com/dsh-freellmapi/-/dsh-freellmapi-{version}.tgz"
                ),
            ]
        };
        let mut last_error = String::new();
        let mut downloaded = false;
        for url in &urls {
            match download_to(
                app,
                client,
                "freellmapi",
                &label,
                url,
                &archive_path,
                cancel,
            )
            .await
            {
                Ok(()) => {
                    downloaded = true;
                    break;
                }
                Err(error) => {
                    if cancel.load(Ordering::SeqCst) {
                        return Err(error);
                    }
                    last_error = error;
                }
            }
        }
        if !downloaded {
            return Err(format!("下载失败：{last_error}"));
        }

        emit_progress(
            app,
            "freellmapi",
            &label,
            "extract",
            0,
            None,
            Some("正在校验 FreeLLMAPI…".into()),
        );
        let actual = sha256_file(&archive_path)?;
        if !actual.eq_ignore_ascii_case(FREELMAPI_SHA256) {
            return Err(format!(
                "FreeLLMAPI sha256 不匹配（期望 {FREELMAPI_SHA256}，实际 {actual}）"
            ));
        }

        emit_progress(
            app,
            "freellmapi",
            &label,
            "extract",
            0,
            None,
            Some("正在解压 FreeLLMAPI…".into()),
        );
        let unpacked = stage.join("unpacked");
        fs::create_dir_all(&unpacked).map_err(|error| format!("创建临时目录失败：{error}"))?;
        extract_freellmapi_tarball(&archive_path, &unpacked)?;

        let staged_vendor = unpacked.join("package").join("vendor");
        fs::write(
            staged_vendor.join("package.json"),
            "{\n  \"name\": \"deskling-freellmapi-vendor\",\n  \"private\": true,\n  \"type\": \"module\"\n}\n",
        )
        .map_err(|error| format!("写入 FreeLLMAPI package.json 失败：{error}"))?;
        let wrapper_license = unpacked.join("package").join("LICENSE");
        if wrapper_license.is_file() {
            let _ = fs::copy(wrapper_license, staged_vendor.join("LICENSE.dsh-freellmapi"));
        }
        fs::write(staged_vendor.join(".deskling-version"), version)
            .map_err(|error| format!("写入 FreeLLMAPI 版本失败：{error}"))?;

        let vendor = crate::freellmapi::vendor_dir(app).ok_or("无法定位 FreeLLMAPI 目录")?;
        install(vec![(staged_vendor,vendor)],cancel)?;
        cleanup_old_vendors(&base, version);
        Ok::<(), String>(())
    }
    .await;

    let _ = fs::remove_dir_all(&stage);
    match &result {
        Ok(()) => emit_progress(app, "freellmapi", &label, "done", 0, None, None),
        Err(error) => emit_progress(
            app,
            "freellmapi",
            &label,
            "error",
            0,
            None,
            Some(error.clone()),
        ),
    }
    result
}

/// 从 npm tarball 里解出 `package/vendor/` 和 `package/LICENSE`。
fn extract_freellmapi_tarball(archive_path: &Path, dest: &Path) -> Result<(), String> {
    let file = File::open(archive_path).map_err(|error| format!("打开压缩包失败：{error}"))?;
    let decoder = flate2::read::GzDecoder::new(file);
    let mut archive = tar::Archive::new(decoder);
    let entries = archive
        .entries()
        .map_err(|error| format!("读取压缩包失败：{error}"))?;
    let mut found = false;
    for entry in entries {
        let mut entry = entry.map_err(|error| format!("读取压缩包条目失败：{error}"))?;
        if !entry.header().entry_type().is_file() {
            continue;
        }
        let path = entry
            .path()
            .map_err(|error| format!("读取压缩包路径失败：{error}"))?;
        let name = path.to_string_lossy().replace('\\', "/");
        let keep = name == "package/LICENSE" || name.starts_with("package/vendor/");
        if !keep {
            continue;
        }
        let Some(relative) = safe_zip_entry(&name) else {
            continue;
        };
        let out = dest.join(relative);
        if let Some(parent) = out.parent() {
            fs::create_dir_all(parent).map_err(|error| format!("创建目录失败：{error}"))?;
        }
        let mut file = File::create(&out).map_err(|error| format!("写入文件失败：{error}"))?;
        std::io::copy(&mut entry, &mut file).map_err(|error| format!("解压文件失败：{error}"))?;
        found = true;
    }
    if !found || !dest.join("package/vendor/server-dist/index.js").is_file() {
        return Err("FreeLLMAPI 包结构不完整（缺少 vendor/server-dist/index.js）".into());
    }
    Ok(())
}

fn cleanup_old_vendors(base: &Path, keep: &str) {
    let keep_name = format!("vendor-{keep}");
    if let Ok(entries) = fs::read_dir(base) {
        for entry in entries.flatten() {
            let name = entry.file_name();
            let name = name.to_string_lossy().to_string();
            if name.starts_with("vendor-") && name != keep_name {
                let _ = fs::remove_dir_all(entry.path());
            }
        }
    }
}

fn find_pack_root(root: &Path) -> Result<PathBuf, String> {
    if root.join("pet.jsonc").is_file() {
        return Ok(root.to_path_buf());
    }
    let mut candidates = Vec::new();
    if let Ok(entries) = fs::read_dir(root) {
        for entry in entries.flatten() {
            if entry.file_type().map(|kind| kind.is_dir()).unwrap_or(false) {
                let path = entry.path();
                if path.join("pet.jsonc").is_file() {
                    candidates.push(path);
                }
            }
        }
    }
    match candidates.len() {
        1 => Ok(candidates.remove(0)),
        _ => Err("素材包结构不正确：找不到 pet.jsonc".into()),
    }
}

fn validate_pack(root: &Path) -> Result<(), String> {
    if !root.join("pet.jsonc").is_file() {
        return Err("素材包缺少 pet.jsonc".into());
    }
    let anim = root.join("anim");
    let has_webm = fs::read_dir(&anim)
        .map(|entries| {
            entries.flatten().any(|entry| {
                entry
                    .path()
                    .extension()
                    .map(|ext| ext.eq_ignore_ascii_case("webm"))
                    .unwrap_or(false)
            })
        })
        .unwrap_or(false);
    if !has_webm {
        return Err("素材包里没有 anim/*.webm".into());
    }
    Ok(())
}

#[cfg(test)]
mod tests;
