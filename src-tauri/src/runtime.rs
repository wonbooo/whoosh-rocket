//! 便携运行时：Node / Bun / ffmpeg / ffprobe / 素材管线。
//!
//! 安装包只携带体积很小的素材管线源码；Node / Bun / ffmpeg 由首次启动引导
//! 下载到应用数据目录（`<app_data>/runtime`）。开发时仍优先用
//! `apps/deskling/runtime`，旧版安装包资源目录里的运行时也继续兼容。

use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::process::Command;

use tauri::{AppHandle, Manager};

fn executable(name: &str) -> PathBuf {
    #[cfg(windows)]
    {
        PathBuf::from(format!("{name}.exe"))
    }
    #[cfg(not(windows))]
    {
        PathBuf::from(name)
    }
}

/// Windows 的 resource_dir 可能是 `\\?\C:\...` 的 verbatim 路径；Node 解析脚本参数时
/// 会把它误当成盘符 `C:`。给外部进程的路径统一去掉这个前缀。
pub fn normalize(path: PathBuf) -> PathBuf {
    #[cfg(windows)]
    {
        let text = path.to_string_lossy();
        if let Some(rest) = text.strip_prefix(r"\\?\UNC\") {
            return PathBuf::from(format!(r"\\{rest}"));
        }
        if let Some(rest) = text.strip_prefix("\\\\?\\") {
            return PathBuf::from(rest);
        }
    }
    path
}

fn has_runtime(root: &Path) -> bool {
    root.join("node").join(executable("node")).is_file()
        || root.join("bun").join(executable("bun")).is_file()
        || root.join("ffmpeg").join(executable("ffmpeg")).is_file()
        || root.join("pipeline").join("cli.ts").is_file()
}

#[cfg(debug_assertions)]
fn dev_root() -> PathBuf {
    std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join("runtime")
}

/// 安装包资源里的运行时（旧版安装包含 Node/Bun/ffmpeg；新版只剩 pipeline）。
fn resource_root(app: &AppHandle) -> Option<PathBuf> {
    let resources = app.path().resource_dir().ok()?;
    for bundled in [
        resources.join("runtime"),
        resources.join("resources").join("runtime"),
    ] {
        if has_runtime(&bundled) {
            return Some(normalize(bundled));
        }
    }
    None
}

/// 首次启动下载的运行时目录。
pub fn data_root(app: &AppHandle) -> Option<PathBuf> {
    let dir = app.path().app_data_dir().ok()?.join("runtime");
    Some(normalize(dir))
}

/// 按优先级列出可能的运行时根目录。
fn roots(app: &AppHandle) -> Vec<PathBuf> {
    let mut roots = Vec::new();
    let mut seen = HashSet::new();
    let mut push = |path: PathBuf| {
        let key = path.to_string_lossy().to_lowercase();
        if seen.insert(key) {
            roots.push(path);
        }
    };

    #[cfg(debug_assertions)]
    {
        let dev = dev_root();
        if has_runtime(&dev) {
            push(normalize(dev));
        }
    }

    if let Some(data) = data_root(app) {
        if has_runtime(&data) {
            push(data);
        }
    }
    if let Some(resource) = resource_root(app) {
        push(resource);
    }
    roots
}

fn find_binary(app: &AppHandle, sub: &str, name: &str) -> Option<PathBuf> {
    roots(app)
        .into_iter()
        .map(|root| root.join(sub).join(executable(name)))
        .find(|path| path.is_file())
}

/// 在一处校验手动指定、离线包、旧版安装目录及系统 Node。不可用的候选不会遮住后续版本。
pub fn node_binary(app: &AppHandle) -> Option<PathBuf> {
    let mut candidates = Vec::new();
    if let Some(path) = std::env::var_os("DESKLING_NODE") {
        candidates.push(PathBuf::from(path));
    }
    let name = executable("node");
    candidates.extend(
        roots(app)
            .into_iter()
            .map(|root| root.join("node").join(&name)),
    );
    if let Ok(resource) = app.path().resource_dir() {
        candidates.push(resource.join("nodejs").join(&name))
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            candidates.push(dir.join("nodejs").join(&name))
        }
    }
    #[cfg(windows)]
    if let Some(dir) = std::env::var_os("ProgramFiles") {
        candidates.push(PathBuf::from(dir).join("nodejs").join(&name))
    }
    candidates.extend(system_tool_candidates(&name));
    let mut seen = HashSet::new();
    candidates
        .into_iter()
        .map(normalize)
        .find(|p| p.is_absolute() && seen.insert(p.clone()) && p.is_file() && node_works(p))
}
pub const MISSING_NODE: &str =
    "未找到兼容的 Node.js（至少 22.13）。可在本机诊断中准备 AI 与语音组件，或导入可信离线资源包。";

pub fn bun_binary(app: &AppHandle) -> Option<PathBuf> {
    if let Ok(path) = std::env::var("BUN") {
        if !path.trim().is_empty() {
            return Some(PathBuf::from(path));
        }
    }
    find_binary(app, "bun", "bun")
}

pub fn ffmpeg_binary(app: &AppHandle) -> Option<PathBuf> {
    if let Ok(path) = std::env::var("FFMPEG_PATH") {
        if !path.trim().is_empty() {
            return Some(PathBuf::from(path));
        }
    }
    find_binary(app, "ffmpeg", "ffmpeg")
}

pub fn ffprobe_binary(app: &AppHandle) -> Option<PathBuf> {
    if let Ok(path) = std::env::var("FFPROBE_PATH") {
        if !path.trim().is_empty() {
            return Some(PathBuf::from(path));
        }
    }
    find_binary(app, "ffmpeg", "ffprobe")
}

/// 随包素材管线目录（含 cli.ts）；优先安装包资源，其次下载目录。
pub fn pipeline_dir(app: &AppHandle) -> Option<PathBuf> {
    let mut candidates = Vec::new();
    #[cfg(debug_assertions)]
    {
        // 开发模式直接跑源码里的 pipeline/，不要求先 prepare:runtime。
        candidates.push(dev_root().join("pipeline"));
        if let Some(root) = Path::new(env!("CARGO_MANIFEST_DIR")).parent() {
            candidates.push(root.join("pipeline"));
        }
    }
    if let Some(resource) = resource_root(app) {
        candidates.push(resource.join("pipeline"));
    }
    if let Some(data) = data_root(app) {
        candidates.push(data.join("pipeline"));
    }

    candidates
        .into_iter()
        .find(|path| path.join("cli.ts").is_file())
}

pub fn pipeline_work_root(app: &AppHandle) -> Option<PathBuf> {
    app.path()
        .app_data_dir()
        .ok()
        .map(|dir| dir.join("pipeline-work"))
}

/// 给素材管线进程注入随包二进制和可写工作目录。
pub fn configure_pipeline(command: &mut Command, app: &AppHandle) {
    if let Some(path) = ffmpeg_binary(app).or_else(system_ffmpeg) {
        command.env("FFMPEG_PATH", path);
    }
    if let Some(path) = ffprobe_binary(app).or_else(|| system_tool(executable("ffprobe"))) {
        command.env("FFPROBE_PATH", path);
    }
    if let Some(work) = pipeline_work_root(app) {
        command.env("DESKLING_PIPELINE_WORK", work);
    }
}

/// 从 GUI 进程启动控制台程序时不要弹窗；状态探测会频繁调用。
#[cfg(windows)]
pub(crate) fn no_window(command: &mut Command) {
    use std::os::windows::process::CommandExt;
    command.creation_flags(0x0800_0000);
}

#[cfg(not(windows))]
pub(crate) fn no_window(_command: &mut Command) {}

/// PATH 和常见安装位置；macOS 从 Finder 启动时 PATH 往往只有系统目录。
fn candidate_dirs() -> Vec<PathBuf> {
    let mut dirs: Vec<PathBuf> = std::env::var_os("PATH")
        .map(|value| std::env::split_paths(&value).collect())
        .unwrap_or_default();
    #[cfg(target_os = "macos")]
    {
        for dir in ["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin"] {
            dirs.push(PathBuf::from(dir));
        }
    }
    #[cfg(target_os = "linux")]
    {
        for dir in ["/usr/local/bin", "/usr/bin", "/bin"] {
            dirs.push(PathBuf::from(dir));
        }
    }
    if let Some(home) = std::env::var_os("HOME").or_else(|| std::env::var_os("USERPROFILE")) {
        let home = PathBuf::from(home);
        for sub in [".bun/bin", ".local/bin", ".volta/bin"] {
            dirs.push(home.join(sub));
        }
        // nvm 的 Node 通常不在 GUI 进程的 PATH 里。
        if let Ok(entries) = std::fs::read_dir(home.join(".nvm").join("versions").join("node")) {
            dirs.extend(entries.flatten().map(|entry| entry.path().join("bin")));
        }
    }
    dirs
}

fn system_tool_candidates(name: impl AsRef<Path>) -> Vec<PathBuf> {
    let name = name.as_ref();
    candidate_dirs()
        .into_iter()
        .map(|dir| dir.join(name))
        .filter(|candidate| candidate.is_file())
        .collect()
}

/// 在 PATH 和常见安装位置里找系统命令。
/// 不用 `where` / `which` 子进程：GUI 启动时 PATH 可能很短，而且 Windows 上会闪控制台。
pub(crate) fn system_tool(name: impl AsRef<Path>) -> Option<PathBuf> {
    system_tool_candidates(name).into_iter().next()
}

fn parse_major_minor(raw: &str) -> Option<(u32, u32)> {
    let text = raw.trim().trim_start_matches('v');
    let mut parts = text.split('.');
    let major = parts.next()?.parse().ok()?;
    let minor = parts.next().unwrap_or("0").parse().ok()?;
    Some((major, minor))
}

pub(crate) fn node_works(path: &Path) -> bool {
    let mut command = Command::new(path);
    command.arg("--version");
    no_window(&mut command);
    let Ok(output) = command.output() else {
        return false;
    };
    if !output.status.success() {
        return false;
    }
    let version = String::from_utf8_lossy(&output.stdout);
    supported_node(&version)
}

fn supported_node(version: &str) -> bool {
    parse_major_minor(version).is_some_and(|v| v >= (22, 13))
}

#[cfg(test)]
mod node_tests {
    use super::{supported_node, valid_helper};

    #[test]
    fn rejects_empty_and_non_executable_media_helpers() {
        let dir = tempfile::tempdir().unwrap();
        let helper = dir.path().join("hevc-alpha");
        assert!(!valid_helper(dir.path()));
        assert!(!valid_helper(&helper));
        std::fs::write(&helper, []).unwrap();
        assert!(!valid_helper(&helper));
        std::fs::write(&helper, b"test").unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&helper, std::fs::Permissions::from_mode(0o600)).unwrap();
            assert!(!valid_helper(&helper));
            std::fs::set_permissions(&helper, std::fs::Permissions::from_mode(0o700)).unwrap();
        }
        assert!(valid_helper(&helper));
    }

    #[test]
    fn checks_compatible_versions() {
        for v in ["", "none", "v20.8.0", "v22.12.5"] {
            assert!(!supported_node(v))
        }
        for v in ["v22.13.0", "v24.19.0", "v24.22.0\r\n"] {
            assert!(supported_node(v))
        }
    }
}

pub fn system_bun() -> Option<PathBuf> {
    if let Some(path) = system_tool(executable("bun")) {
        return Some(path);
    }
    // bun 的 npm 包不会把真实二进制放进 PATH（Windows 上只有 bun.cmd shim）。
    #[cfg(windows)]
    if let Ok(appdata) = std::env::var("APPDATA") {
        let path = Path::new(&appdata)
            .join("npm")
            .join("node_modules")
            .join("bun")
            .join("bin")
            .join("bun.exe");
        if path.is_file() {
            return Some(path);
        }
    }
    None
}

pub fn system_ffmpeg() -> Option<PathBuf> {
    match (
        system_tool(executable("ffmpeg")),
        system_tool(executable("ffprobe")),
    ) {
        (Some(_), Some(_)) => system_tool(executable("ffmpeg")),
        _ => None,
    }
}

pub fn system_ffprobe() -> Option<PathBuf> {
    system_tool(executable("ffprobe"))
}

/// macOS 的 HEVC-with-Alpha 编码器（随安装包提供）。
/// 其他平台只放了占位文件，返回 None，避免误执行。
pub fn hevc_helper(app: &AppHandle) -> Option<PathBuf> {
    if !cfg!(target_os = "macos") {
        return None;
    }
    if let Ok(path) = std::env::var("DESKLING_HEVC_ALPHA") {
        let path = PathBuf::from(path);
        if valid_helper(&path) {
            return Some(path);
        }
    }
    roots(app)
        .into_iter()
        .map(|root| root.join("hevc-alpha"))
        .find(|path| valid_helper(path))
}

fn valid_helper(path: &Path) -> bool {
    let Ok(meta) = path.metadata() else {
        return false;
    };
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        if meta.permissions().mode() & 0o111 == 0 {
            return false;
        }
    }
    meta.is_file() && meta.len() > 0
}

/// 设置页/首启引导用的运行时状态。
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RuntimeStatus {
    pub bundled: bool,
    pub ready: bool,
    pub node: Option<String>,
    pub bun: Option<String>,
    pub ffmpeg: Option<String>,
    pub ffprobe: Option<String>,
    pub pipeline: bool,
}

#[tauri::command]
pub fn runtime_status(app: AppHandle) -> RuntimeStatus {
    let path = |value: Option<PathBuf>| value.map(|path| path.to_string_lossy().to_string());
    let node = path(node_binary(&app));
    let bun = path(bun_binary(&app).or_else(system_bun));
    let ffmpeg = path(ffmpeg_binary(&app).or_else(system_ffmpeg));
    let ffprobe = path(ffprobe_binary(&app).or_else(|| system_tool(executable("ffprobe"))));
    let pipeline = pipeline_dir(&app).is_some();
    RuntimeStatus {
        bundled: !roots(&app).is_empty(),
        ready: node.is_some() && bun.is_some() && ffmpeg.is_some() && ffprobe.is_some() && pipeline,
        node,
        bun,
        ffmpeg,
        ffprobe,
        pipeline,
    }
}
