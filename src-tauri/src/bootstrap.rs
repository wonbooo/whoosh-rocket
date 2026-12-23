//! 首次启动引导：宠物素材包与便携运行时（Node / Bun / ffmpeg）都由应用内下载。
//!
//! 安装包不再内置 Lulu 的 webm 素材，也不再在安装阶段下载运行时。应用启动时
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
const NODE_VERSION: &str = "22.13.0";
const BUN_VERSION: &str = "1.4.2";

/// npm `dsh-freellmapi` tarball 的 sha256（版本见 freellmapi::VENDOR_VERSION）。
const FREELMAPI_SHA256: &str = "bf31675b30cb2afb3559f5b65bf92a20651fa7bd0586c268716dca987bb49554";

/// 下载的运行时产物格式。
/// Windows 只用到 `Zip`，`TarGz` / `Gzip` 是 macOS / Linux 的下载格式。
#[allow(dead_code)]
#[derive(Clone, Copy)]
enum ArchiveKind {
    Zip,
    /// Node 官方 macOS / Linux 包是 .tar.gz。
    TarGz,
    /// ffmpeg-static 的单独二进制是 .gz（不是 tar）。
    Gzip,
}

struct AssetSource {
    url: &'static str,
    kind: ArchiveKind,
    /// 压缩包里要取出的文件名。
    entry: &'static str,
}

struct RuntimeSources {
    node: AssetSource,
    bun: AssetSource,
    ffmpeg: AssetSource,
    ffprobe: AssetSource,
}

#[cfg(all(target_os = "windows", target_arch = "x86_64"))]
fn runtime_sources() -> RuntimeSources {
    RuntimeSources {
        node: AssetSource {
            url: "https://nodejs.org/dist/v22.13.0/node-v22.13.0-win-x64.zip",
            kind: ArchiveKind::Zip,
            entry: "node.exe",
        },
        bun: AssetSource {
            url: "https://github.com/oven-sh/bun/releases/download/bun-v1.4.2/bun-windows-x64.zip",
            kind: ArchiveKind::Zip,
            entry: "bun.exe",
        },
        ffmpeg: AssetSource {
            url: "https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip",
            kind: ArchiveKind::Zip,
            entry: "ffmpeg.exe",
        },
        // gyan 的 zip 里同时有 ffprobe；和 ffmpeg 共用同一个下载文件。
        ffprobe: AssetSource {
            url: "https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip",
            kind: ArchiveKind::Zip,
            entry: "ffprobe.exe",
        },
    }
}

#[cfg(all(target_os = "macos", target_arch = "aarch64"))]
fn runtime_sources() -> RuntimeSources {
    RuntimeSources {
        node: AssetSource {
            url: "https://nodejs.org/dist/v22.13.0/node-v22.13.0-darwin-arm64.tar.gz",
            kind: ArchiveKind::TarGz,
            entry: "node",
        },
        bun: AssetSource {
            url: "https://github.com/oven-sh/bun/releases/download/bun-v1.4.2/bun-darwin-aarch64.zip",
            kind: ArchiveKind::Zip,
            entry: "bun",
        },
        ffmpeg: AssetSource {
            url: "https://github.com/eugeneware/ffmpeg-static/releases/download/b6.1.1/ffmpeg-darwin-arm64.gz",
            kind: ArchiveKind::Gzip,
            entry: "ffmpeg",
        },
        ffprobe: AssetSource {
            url: "https://github.com/eugeneware/ffmpeg-static/releases/download/b6.1.1/ffprobe-darwin-arm64.gz",
            kind: ArchiveKind::Gzip,
            entry: "ffprobe",
        },
    }
}

#[cfg(all(target_os = "macos", target_arch = "x86_64"))]
fn runtime_sources() -> RuntimeSources {
    RuntimeSources {
        node: AssetSource {
            url: "https://nodejs.org/dist/v22.13.0/node-v22.13.0-darwin-x64.tar.gz",
            kind: ArchiveKind::TarGz,
            entry: "node",
        },
        bun: AssetSource {
            url: "https://github.com/oven-sh/bun/releases/download/bun-v1.4.2/bun-darwin-x64.zip",
            kind: ArchiveKind::Zip,
            entry: "bun",
        },
        ffmpeg: AssetSource {
            url: "https://github.com/eugeneware/ffmpeg-static/releases/download/b6.1.1/ffmpeg-darwin-x64.gz",
            kind: ArchiveKind::Gzip,
            entry: "ffmpeg",
        },
        ffprobe: AssetSource {
            url: "https://github.com/eugeneware/ffmpeg-static/releases/download/b6.1.1/ffprobe-darwin-x64.gz",
            kind: ArchiveKind::Gzip,
            entry: "ffprobe",
        },
    }
}

#[cfg(all(target_os = "linux", target_arch = "x86_64"))]
fn runtime_sources() -> RuntimeSources {
    RuntimeSources {
        node: AssetSource {
            url: "https://nodejs.org/dist/v22.13.0/node-v22.13.0-linux-x64.tar.gz",
            kind: ArchiveKind::TarGz,
            entry: "node",
        },
        bun: AssetSource {
            url: "https://github.com/oven-sh/bun/releases/download/bun-v1.4.2/bun-linux-x64.zip",
            kind: ArchiveKind::Zip,
            entry: "bun",
        },
        ffmpeg: AssetSource {
            url: "https://github.com/eugeneware/ffmpeg-static/releases/download/b6.1.1/ffmpeg-linux-x64.gz",
            kind: ArchiveKind::Gzip,
            entry: "ffmpeg",
        },
        ffprobe: AssetSource {
            url: "https://github.com/eugeneware/ffmpeg-static/releases/download/b6.1.1/ffprobe-linux-x64.gz",
            kind: ArchiveKind::Gzip,
            entry: "ffprobe",
        },
    }
}

#[cfg(all(target_os = "linux", target_arch = "aarch64"))]
fn runtime_sources() -> RuntimeSources {
    RuntimeSources {
        node: AssetSource {
            url: "https://nodejs.org/dist/v22.13.0/node-v22.13.0-linux-arm64.tar.gz",
            kind: ArchiveKind::TarGz,
            entry: "node",
        },
        bun: AssetSource {
            url: "https://github.com/oven-sh/bun/releases/download/bun-v1.4.2/bun-linux-aarch64.zip",
            kind: ArchiveKind::Zip,
            entry: "bun",
        },
        ffmpeg: AssetSource {
            url: "https://github.com/eugeneware/ffmpeg-static/releases/download/b6.1.1/ffmpeg-linux-arm64.gz",
            kind: ArchiveKind::Gzip,
            entry: "ffmpeg",
        },
        ffprobe: AssetSource {
            url: "https://github.com/eugeneware/ffmpeg-static/releases/download/b6.1.1/ffprobe-linux-arm64.gz",
            kind: ArchiveKind::Gzip,
            entry: "ffprobe",
        },
    }
}

#[cfg(not(any(
    all(target_os = "windows", target_arch = "x86_64"),
    all(
        target_os = "macos",
        any(target_arch = "aarch64", target_arch = "x86_64")
    ),
    all(
        target_os = "linux",
        any(target_arch = "x86_64", target_arch = "aarch64")
    ),
)))]
compile_error!("Deskling 目前只支持 Windows x64、macOS x64/arm64、Linux x64/arm64");

/// `DESKLING_ASSET_MANIFEST` 可以覆盖（本地路径或 file://，方便开发测试）。
/// 固定宠物素材的 release tag，避免和仓库里其他 release 的 `latest` 冲突。
const MANIFEST_URL: &str =
    "https://github.com/wonbooo/mcp-toys/releases/download/pets-v1.0.0/manifest.json";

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
    runtime::node_binary(app).is_some() || runtime::system_node().is_some()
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
    let node = node_ready(app);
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
            detail: detail(runtime::node_binary(app).or_else(runtime::system_node)),
            required: true,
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
            required: true,
        },
        BootstrapItem {
            id: "bun".into(),
            label: "Bun 运行时".into(),
            ready: bun,
            detail: detail(runtime::bun_binary(app).or_else(runtime::system_bun)),
            required: true,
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
            required: true,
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
            pet_dir(app)
                .map(|dir| dir.join(hevc::MOV_DIR).to_string_lossy().to_string())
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
        ready: pet && pet_mov && node && freellmapi && bun && ffmpeg,
        pet_ready: pet && pet_mov,
        running,
        items,
    }
}

#[tauri::command]
pub fn bootstrap_status(app: AppHandle) -> BootstrapStatus {
    status(&app)
}

#[tauri::command]
pub fn bootstrap_start(app: AppHandle, state: State<'_, BootstrapState>) -> Result<(), String> {
    if state.running.swap(true, Ordering::SeqCst) {
        return Ok(());
    }
    state.cancel.store(false, Ordering::SeqCst);
    let running = state.running.clone();
    let cancel = state.cancel.clone();
    tauri::async_runtime::spawn(async move {
        let done = run(&app, cancel).await;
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
pub fn bootstrap_enter(app: AppHandle) -> Result<(), String> {
    if !pet_ready(&app) || !pet_mov_ready(&app) {
        return Err("宠物素材还没准备好".into());
    }
    show_pet(&app);
    Ok(())
}

#[tauri::command]
pub fn bootstrap_open(app: AppHandle) -> Result<(), String> {
    open_setup(&app).map_err(|error| error.to_string())
}

/// 从离线 zip 导入首次启动资源，网络不好时不必再下载。
#[tauri::command]
pub async fn bootstrap_import(
    app: AppHandle,
    state: State<'_, BootstrapState>,
    path: String,
) -> Result<BootstrapStatus, String> {
    if state.running.swap(true, Ordering::SeqCst) {
        return Err("正在准备资源，请稍后再导入".into());
    }
    let result = tauri::async_runtime::spawn_blocking({
        let app = app.clone();
        move || import_offline_archive(&app, Path::new(&path))
    })
    .await
    .map_err(|error| format!("导入任务失败：{error}"))?;
    state.running.store(false, Ordering::SeqCst);
    result?;
    if node_ready(&app) {
        crate::freellmapi::start(app.clone());
    }
    Ok(status(&app))
}

pub fn open_setup(app: &AppHandle) -> tauri::Result<()> {
    if let Some(window) = app.get_webview_window("setup") {
        window.show()?;
        window.set_focus()?;
        // 窗口常驻不销毁；重新打开时让前端重新拉一次状态并继续未完成的下载。
        let _ = app.emit_to("setup", "bootstrap-opened", ());
    }
    Ok(())
}

/// 显示宠物窗口；首次显示前重新加载，让它读取刚下载好的素材。
pub fn show_pet(app: &AppHandle) {
    for label in ["pet", "pet-2", "pet-3"] {
        if let Some(window) = app.get_webview_window(label) {
            if !window.is_visible().unwrap_or(false) {
                let _ = window.eval("window.location.reload()");
            }
            if label == "pet" {
                let _ = window.show();
            }
        }
    }
    if let Some(window) = app.get_webview_window("setup") {
        let _ = window.hide();
    }
}

async fn run(app: &AppHandle, cancel: Arc<AtomicBool>) -> BootstrapDone {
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

    if !pet_ready(app) {
        if let Err(error) = install_pet(app, &client, &cancel).await {
            errors.push(format!("宠物素材包：{error}"));
        }
    }
    if !cancel.load(Ordering::SeqCst) && !node_ready(app) {
        if let Err(error) = install_node(app, &client, &cancel).await {
            errors.push(format!("Node：{error}"));
        }
    }
    if !cancel.load(Ordering::SeqCst) && !crate::freellmapi::vendor_ready(app) {
        if let Err(error) = install_freellmapi(app, &client, &cancel).await {
            errors.push(format!("FreeLLMAPI：{error}"));
        }
    }
    // Node 就绪后立即拉起内置 FreeLLMAPI sidecar，不必等 ffmpeg 下载完。
    // 路由器 payload 缺失时 start 会把错误记进状态，聊天里会提示。
    if node_ready(app) {
        crate::freellmapi::start(app.clone());
    }
    if !cancel.load(Ordering::SeqCst) && !bun_ready(app) {
        if let Err(error) = install_bun(app, &client, &cancel).await {
            errors.push(format!("Bun：{error}"));
        }
    }
    if !cancel.load(Ordering::SeqCst) && !ffmpeg_ready(app) {
        if let Err(error) = install_ffmpeg(app, &client, &cancel).await {
            errors.push(format!("ffmpeg：{error}"));
        }
    }

    // WKWebView 不支持 WebM alpha；ffmpeg 就绪后把宠物动画转成 HEVC mov。
    if cfg!(target_os = "macos")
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
                    emit_progress(app, "pets-mov", label, "error", 0, None, Some(error.clone()));
                    errors.push(format!("macOS 透明动画：{error}"));
                }
                Err(error) => {
                    let message = format!("转换任务失败：{error}");
                    emit_progress(app, "pets-mov", label, "error", 0, None, Some(message.clone()));
                    errors.push(message);
                }
            }
        }
    }

    let cancelled = cancel.load(Ordering::SeqCst);
    let current = status(app);
    if current.ready && !cancelled {
        show_pet(app);
    }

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
    let name = entry.path_segments()?.last()?.to_string();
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

    let total = response.content_length();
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

fn sha256_file(path: &Path) -> Result<String, String> {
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
fn safe_zip_entry(name: &str) -> Option<PathBuf> {
    let normalized = name.replace('\\', "/");
    let path = Path::new(&normalized);
    if path.is_absolute() {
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

fn extract_all(zip_path: &Path, dest: &Path) -> Result<(), String> {
    let file = File::open(zip_path).map_err(|error| format!("打开压缩包失败：{error}"))?;
    let mut archive =
        zip::ZipArchive::new(file).map_err(|error| format!("读取压缩包失败：{error}"))?;
    for index in 0..archive.len() {
        let mut entry = archive
            .by_index(index)
            .map_err(|error| format!("读取压缩包条目失败：{error}"))?;
        let Some(relative) = safe_zip_entry(entry.name()) else {
            continue;
        };
        let out = dest.join(relative);
        if entry.is_dir() {
            fs::create_dir_all(&out).map_err(|error| format!("创建目录失败：{error}"))?;
            continue;
        }
        if let Some(parent) = out.parent() {
            fs::create_dir_all(parent).map_err(|error| format!("创建目录失败：{error}"))?;
        }
        let mut target = File::create(&out).map_err(|error| format!("写入文件失败：{error}"))?;
        std::io::copy(&mut entry, &mut target).map_err(|error| format!("解压文件失败：{error}"))?;
    }
    Ok(())
}

/// 从 zip 里按文件名取出需要的文件（压缩包内部目录层级不固定）。
/// 第三项表示找不到时是否算失败。
fn extract_named(zip_path: &Path, wanted: &[(&str, PathBuf, bool)]) -> Result<(), String> {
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
            .rsplit(|ch| ch == '/' || ch == '\\')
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
fn extract_tar_gz_named(archive_path: &Path, name: &str, target: &Path) -> Result<(), String> {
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
fn gunzip_to(archive_path: &Path, target: &Path) -> Result<(), String> {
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
fn make_executable(path: &Path) -> Result<(), String> {
    use std::os::unix::fs::PermissionsExt;
    let mut permissions = fs::metadata(path)
        .map_err(|error| format!("读取文件权限失败：{error}"))?
        .permissions();
    permissions.set_mode(0o755);
    fs::set_permissions(path, permissions).map_err(|error| format!("设置执行权限失败：{error}"))
}

#[cfg(not(unix))]
fn make_executable(_path: &Path) -> Result<(), String> {
    Ok(())
}

/// 按来源格式解出单个二进制并补执行权限。
fn extract_source(archive_path: &Path, source: &AssetSource, target: &Path) -> Result<(), String> {
    match source.kind {
        ArchiveKind::Zip => {
            extract_named(archive_path, &[(source.entry, target.to_path_buf(), true)])?
        }
        ArchiveKind::TarGz => extract_tar_gz_named(archive_path, source.entry, target)?,
        ArchiveKind::Gzip => gunzip_to(archive_path, target)?,
    }
    make_executable(target)
}

fn verify_binary(path: &Path, args: &[&str]) -> Result<(), String> {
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
        extract_source(&archive_path, &source, &dest.join(runtime_exe("node")))?;
        verify_binary(&dest.join(runtime_exe("node")), &["--version"])?;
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
        extract_source(&archive_path, &source, &dest.join(runtime_exe("bun")))?;
        verify_binary(&dest.join(runtime_exe("bun")), &["--version"])?;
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
            &dest.join(runtime_exe("ffmpeg")),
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
            &ffprobe_archive
        };
        extract_source(
            probe_archive,
            &sources.ffprobe,
            &dest.join(runtime_exe("ffprobe")),
        )?;
        verify_binary(&dest.join(runtime_exe("ffmpeg")), &["-version"])?;
        verify_binary(&dest.join(runtime_exe("ffprobe")), &["-version"])?;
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
        extract_all(&zip_path, &staging)?;

        let pack_root = find_pack_root(&staging)?;
        validate_pack(&pack_root)?;

        let target = pets.join(PET_PACK);
        if !target.exists() {
            fs::rename(&pack_root, &target).map_err(|error| format!("移动素材包失败：{error}"))?;
        }
        if !entry.version.trim().is_empty() {
            let _ = fs::write(target.join(".deskling-version"), entry.version.trim());
        }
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
        if vendor.exists() {
            fs::remove_dir_all(&vendor)
                .map_err(|error| format!("清理旧 FreeLLMAPI 失败：{error}"))?;
        }
        fs::rename(&staged_vendor, &vendor)
            .map_err(|error| format!("安装 FreeLLMAPI 失败：{error}"))?;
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
        std::io::copy(&mut entry, &mut file)
            .map_err(|error| format!("解压文件失败：{error}"))?;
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

fn copy_dir(src: &Path, dest: &Path) -> Result<(), String> {
    fs::create_dir_all(dest).map_err(|error| format!("创建目录失败：{error}"))?;
    for entry in fs::read_dir(src).map_err(|error| format!("读取目录失败：{error}"))? {
        let entry = entry.map_err(|error| format!("读取目录失败：{error}"))?;
        let from = entry.path();
        let to = dest.join(entry.file_name());
        if from.is_dir() {
            copy_dir(&from, &to)?;
        } else {
            if let Some(parent) = to.parent() {
                fs::create_dir_all(parent).map_err(|error| format!("创建目录失败：{error}"))?;
            }
            fs::copy(&from, &to).map_err(|error| format!("复制文件失败：{error}"))?;
        }
    }
    Ok(())
}

fn replace_dir(src: &Path, dest: &Path) -> Result<(), String> {
    if dest.exists() {
        fs::remove_dir_all(dest).map_err(|error| format!("清理旧目录失败：{error}"))?;
    }
    copy_dir(src, dest)
}

fn offline_root(extracted: &Path) -> PathBuf {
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

fn find_offline_pet(root: &Path) -> Option<PathBuf> {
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

fn find_offline_vendor(root: &Path) -> Option<PathBuf> {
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

fn import_runtime_binary(root: &Path, dest_root: &Path, folder: &str, name: &str) -> Result<bool, String> {
    let exe = runtime_exe(name);
    let candidates = [
        root.join("runtime").join(folder).join(&exe),
        root.join(folder).join(&exe),
        root.join(&exe),
    ];
    let Some(source) = candidates.into_iter().find(|path| path.is_file()) else {
        return Ok(false);
    };
    let dest_dir = dest_root.join(folder);
    fs::create_dir_all(&dest_dir).map_err(|error| format!("创建运行时目录失败：{error}"))?;
    let dest = dest_dir.join(&exe);
    fs::copy(&source, &dest).map_err(|error| format!("复制 {exe} 失败：{error}"))?;
    Ok(true)
}

fn import_offline_archive(app: &AppHandle, archive: &Path) -> Result<(), String> {
    if !archive.is_file() {
        return Err("找不到要导入的资源包".into());
    }
    let temp = std::env::temp_dir().join(format!("deskling-import-{}", rand::random::<u64>()));
    fs::create_dir_all(&temp).map_err(|error| format!("创建临时目录失败：{error}"))?;
    let result = (|| {
        extract_all(archive, &temp)?;
        let root = offline_root(&temp);
        let mut imported = 0usize;

        if let Some(pack) = find_offline_pet(&root) {
            validate_pack(&pack)?;
            let pets = pets_dir(app)?;
            fs::create_dir_all(&pets).map_err(|error| format!("创建宠物目录失败：{error}"))?;
            replace_dir(&pack, &pets.join(PET_PACK))?;
            imported += 1;
        }

        if let Some(runtime_root) = runtime::data_root(app) {
            if import_runtime_binary(&root, &runtime_root, "node", "node")? {
                let node = runtime_root.join("node").join(runtime_exe("node"));
                verify_binary(&node, &["--version"])?;
                imported += 1;
            }
            if import_runtime_binary(&root, &runtime_root, "bun", "bun")? {
                let bun = runtime_root.join("bun").join(runtime_exe("bun"));
                verify_binary(&bun, &["--version"])?;
                imported += 1;
            }
            let ffmpeg_copied = import_runtime_binary(&root, &runtime_root, "ffmpeg", "ffmpeg")?;
            let ffprobe_copied = import_runtime_binary(&root, &runtime_root, "ffmpeg", "ffprobe")?;
            if ffmpeg_copied || ffprobe_copied {
                if ffmpeg_copied {
                    verify_binary(
                        &runtime_root.join("ffmpeg").join(runtime_exe("ffmpeg")),
                        &["-version"],
                    )?;
                }
                if ffprobe_copied {
                    verify_binary(
                        &runtime_root.join("ffmpeg").join(runtime_exe("ffprobe")),
                        &["-version"],
                    )?;
                }
                imported += 1;
            }
        }

        if let Some(vendor_src) = find_offline_vendor(&root) {
            let vendor = crate::freellmapi::vendor_dir(app).ok_or("无法定位 FreeLLMAPI 目录")?;
            replace_dir(&vendor_src, &vendor)?;
            imported += 1;
        }

        if imported == 0 {
            return Err(
                "资源包里没有可导入的内容。请选择包含宠物素材、Node、Bun、ffmpeg 或 FreeLLMAPI 的 zip。"
                    .into(),
            );
        }
        Ok(())
    })();
    let _ = fs::remove_dir_all(&temp);
    result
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
mod tests {
    use super::*;
    use std::io::Write;

    fn scratch(name: &str) -> PathBuf {
        let dir =
            std::env::temp_dir().join(format!("deskling-test-{name}-{}", rand::random::<u64>()));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn write_zip(path: &Path, files: &[(&str, &[u8])]) {
        let file = File::create(path).unwrap();
        let mut writer = zip::ZipWriter::new(file);
        let options = zip::write::SimpleFileOptions::default();
        for (name, bytes) in files {
            writer.start_file(*name, options).unwrap();
            writer.write_all(bytes).unwrap();
        }
        writer.finish().unwrap();
    }

    #[test]
    fn extracts_pack_with_chinese_names() {
        let root = scratch("extract");
        let zip_path = root.join("pack.zip");
        write_zip(
            &zip_path,
            &[("pet.jsonc", b"{}"), ("anim/写代码.webm", b"x")],
        );
        let dest = root.join("out");
        extract_all(&zip_path, &dest).unwrap();
        assert!(dest.join("pet.jsonc").is_file());
        assert!(dest.join("anim/写代码.webm").is_file());
        assert_eq!(find_pack_root(&dest).unwrap(), dest);
        validate_pack(&dest).unwrap();
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn normalizes_backslash_zip_entries() {
        let entry = safe_zip_entry("anim\\写代码.webm").unwrap();
        assert_eq!(entry, PathBuf::from("anim").join("写代码.webm"));
        assert!(safe_zip_entry("../evil").is_none());
        assert!(safe_zip_entry("/abs").is_none());

        let root = scratch("backslash");
        let zip_path = root.join("pack.zip");
        write_zip(&zip_path, &[("pet.jsonc", b"{}"), ("anim\\a.webm", b"x")]);
        let dest = root.join("out");
        extract_all(&zip_path, &dest).unwrap();
        assert!(dest.join("anim").join("a.webm").is_file());
        validate_pack(&dest).unwrap();
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn finds_pack_root_in_single_subdirectory() {
        let root = scratch("subdir");
        fs::create_dir_all(root.join("lulu/anim")).unwrap();
        fs::write(root.join("lulu/pet.jsonc"), "{}").unwrap();
        fs::write(root.join("lulu/anim/a.webm"), "x").unwrap();
        let found = find_pack_root(&root).unwrap();
        assert_eq!(found, root.join("lulu"));
        validate_pack(&found).unwrap();
        assert!(find_pack_root(&root.join("lulu/anim")).is_err());
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn extracts_named_files_from_nested_zip() {
        let root = scratch("named");
        let zip_path = root.join("node.zip");
        write_zip(
            &zip_path,
            &[
                ("node-v22.13.0-win-x64/node.exe", b"exe"),
                ("node-v22.13.0-win-x64/LICENSE", b"license"),
            ],
        );
        let dest = root.join("out");
        extract_named(
            &zip_path,
            &[
                ("node.exe", dest.join("node.exe"), true),
                ("LICENSE", dest.join("LICENSE.txt"), false),
                ("missing.txt", dest.join("missing.txt"), false),
            ],
        )
        .unwrap();
        assert_eq!(fs::read(dest.join("node.exe")).unwrap(), b"exe");
        assert_eq!(fs::read(dest.join("LICENSE.txt")).unwrap(), b"license");
        assert!(!dest.join("missing.txt").exists());
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn runtime_sources_match_platform() {
        let sources = runtime_sources();
        for url in [
            sources.node.url,
            sources.bun.url,
            sources.ffmpeg.url,
            sources.ffprobe.url,
        ] {
            assert!(url.starts_with("https://"), "{url}");
        }
        assert_eq!(sources.node.entry, runtime_exe("node"));
        assert_eq!(sources.bun.entry, runtime_exe("bun"));
        assert_eq!(sources.ffmpeg.entry, runtime_exe("ffmpeg"));
        assert_eq!(sources.ffprobe.entry, runtime_exe("ffprobe"));
    }

    #[test]
    fn extracts_node_from_tar_gz() {
        let root = scratch("tar");
        let archive_path = root.join("node.tar.gz");
        let file = File::create(&archive_path).unwrap();
        let encoder = flate2::write::GzEncoder::new(file, flate2::Compression::default());
        let mut builder = tar::Builder::new(encoder);
        for (name, bytes) in [
            ("node-v22.13.0-linux-x64/bin/node", &b"node-binary"[..]),
            ("node-v22.13.0-linux-x64/LICENSE", &b"license"[..]),
        ] {
            let mut header = tar::Header::new_gnu();
            header.set_size(bytes.len() as u64);
            header.set_mode(0o755);
            header.set_cksum();
            builder.append_data(&mut header, name, bytes).unwrap();
        }
        let encoder = builder.into_inner().unwrap();
        encoder.finish().unwrap();

        let dest = root.join("out").join("node");
        extract_tar_gz_named(&archive_path, "node", &dest).unwrap();
        assert_eq!(fs::read(dest).unwrap(), b"node-binary");
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn extracts_single_binary_from_gzip() {
        let root = scratch("gz");
        let archive_path = root.join("ffmpeg.gz");
        let mut encoder = flate2::write::GzEncoder::new(
            File::create(&archive_path).unwrap(),
            flate2::Compression::default(),
        );
        encoder.write_all(b"ffmpeg-binary").unwrap();
        encoder.finish().unwrap();

        let dest = root.join("out").join("ffmpeg");
        gunzip_to(&archive_path, &dest).unwrap();
        assert_eq!(fs::read(dest).unwrap(), b"ffmpeg-binary");
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn extracts_freellmapi_vendor() {
        let root = scratch("freellmapi");
        let archive_path = root.join("fla.tgz");
        let encoder = flate2::write::GzEncoder::new(
            File::create(&archive_path).unwrap(),
            flate2::Compression::default(),
        );
        let mut builder = tar::Builder::new(encoder);
        for (name, bytes) in [
            ("package/vendor/server-dist/index.js", &b"server"[..]),
            ("package/vendor/node_modules/a/index.js", &b"dep"[..]),
            ("package/vendor/LICENSE", &b"mit"[..]),
            ("package/vendor/client-dist/index.html", &b"ui"[..]),
            ("package/LICENSE", &b"wrapper"[..]),
            ("package/lib/index.js", &b"ignored"[..]),
        ] {
            let mut header = tar::Header::new_gnu();
            header.set_size(bytes.len() as u64);
            header.set_mode(0o644);
            header.set_cksum();
            builder.append_data(&mut header, name, bytes).unwrap();
        }
        let encoder = builder.into_inner().unwrap();
        encoder.finish().unwrap();

        let dest = root.join("out");
        fs::create_dir_all(&dest).unwrap();
        extract_freellmapi_tarball(&archive_path, &dest).unwrap();
        assert!(dest.join("package/vendor/server-dist/index.js").is_file());
        assert!(dest.join("package/vendor/node_modules/a/index.js").is_file());
        assert!(dest.join("package/vendor/LICENSE").is_file());
        assert!(dest.join("package/LICENSE").is_file());
        assert!(dest.join("package/vendor/client-dist/index.html").is_file());
        assert!(!dest.join("package/lib").exists());
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn sha256_hex_is_stable() {
        let root = scratch("sha");
        let file = root.join("a.bin");
        fs::write(&file, b"abc").unwrap();
        assert_eq!(
            sha256_file(&file).unwrap(),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn resolves_relative_asset_urls_against_manifest() {
        assert_eq!(
            resolve_asset_url(
                "https://github.com/o/r/releases/download/pets-v1.0.0/manifest.json",
                "lulu-1.0.0.zip"
            ),
            "https://github.com/o/r/releases/download/pets-v1.0.0/lulu-1.0.0.zip"
        );
        let absolute = "https://example.com/a.zip";
        assert_eq!(
            resolve_asset_url("https://github.com/o/r/manifest.json", absolute),
            absolute
        );
    }

    #[test]
    fn falls_back_to_manifest_directory_for_broken_urls() {
        assert_eq!(
            fallback_asset_url(
                "https://github.com/o/r/releases/download/pets-v1.0.0/manifest.json",
                "https://github.com/missing/r/releases/download/pets-v1.0.0/lulu-1.0.0.zip"
            )
            .as_deref(),
            Some("https://github.com/o/r/releases/download/pets-v1.0.0/lulu-1.0.0.zip")
        );
        assert_eq!(
            fallback_asset_url(
                "https://github.com/o/r/releases/download/pets-v1.0.0/manifest.json",
                "https://github.com/o/r/releases/download/pets-v1.0.0/lulu-1.0.0.zip"
            ),
            None
        );
        assert_eq!(
            fallback_asset_url("C:\\assets\\manifest.json", "https://example.com/a.zip"),
            None
        );
    }

    #[test]
    fn finds_offline_pack_layout() {
        let root = scratch("offline-layout");
        fs::create_dir_all(root.join("pets/lulu/anim")).unwrap();
        fs::write(root.join("pets/lulu/pet.jsonc"), "{}").unwrap();
        fs::write(root.join("pets/lulu/anim/a.webm"), "x").unwrap();
        fs::create_dir_all(root.join("runtime/node")).unwrap();
        fs::write(root.join("runtime/node/node.exe"), "n").unwrap();
        fs::create_dir_all(root.join("freellmapi/vendor-1.2.12/server-dist")).unwrap();
        fs::write(
            root.join("freellmapi/vendor-1.2.12/server-dist/index.js"),
            "ok",
        )
        .unwrap();
        fs::write(root.join("freellmapi/vendor-1.2.12/package.json"), "{}").unwrap();

        assert_eq!(offline_root(&root), root);
        assert_eq!(
            find_offline_pet(&root).unwrap(),
            root.join("pets").join("lulu")
        );
        assert_eq!(
            find_offline_vendor(&root).unwrap(),
            root.join("freellmapi").join("vendor-1.2.12")
        );

        let wrapped = scratch("offline-wrap");
        copy_dir(&root, &wrapped.join("bundle")).unwrap();
        assert_eq!(offline_root(&wrapped), wrapped.join("bundle"));
        let _ = fs::remove_dir_all(&root);
        let _ = fs::remove_dir_all(&wrapped);
    }
}
