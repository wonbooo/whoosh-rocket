//! Deskling host: transparent always-on-top pet window, click-through hit testing,
//! tray, and the geometry bridge the frontend uses to place/move the pet.
//!
//! The frontend owns the pet's behavior (animation, physics, UI). Rust only owns
//! things the webview cannot do reliably: window placement, click-through, tray.

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tauri::{
    ipc::Channel,
    menu::{Menu, MenuItem},
    tray::TrayIconBuilder,
    AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, PhysicalPosition, State,
    WebviewWindow,
};


use crate::ai::{self, AiEvent, AiSettings, ChatMessage, ChatResult};
use crate::api;
use crate::bootstrap;
use crate::freellmapi::{self, FreellmapiState};
use crate::pet_state::PetRegistry;
use crate::runtime;
use crate::system;
use crate::voice;

/// 光标轮询间隔：16ms 足够在用户点到之前翻转穿透状态。
const POINTER_POLL_MS: u64 = 16;

/// 置顶/任务栏看门狗间隔：Windows 会掉 topmost，也会重建任务栏按钮。
const WATCHDOG_MS: u64 = 5_000;

/// 交互矩形：CSS 像素，相对 webview 视口左上角。
#[derive(Clone, Serialize, Deserialize)]
pub struct RectCss {
    x: f64,
    y: f64,
    w: f64,
    h: f64,
}

/// 每个宠物窗口独立的命中矩形 / DPR / AI 取消标志。
struct WindowRuntime {
    rects: Mutex<Vec<RectCss>>,
    /// WebView 自己报的 devicePixelRatio。命中换算以它为准：OS scale 在 WebView2 zoom 下会分叉。
    view_dpr: Mutex<f64>,
    ignoring: AtomicBool,
    /// 当前窗口 AI 流式请求的取消标志。
    ai_cancel: Arc<AtomicBool>,
}

impl Default for WindowRuntime {
    fn default() -> Self {
        Self {
            rects: Mutex::new(Vec::new()),
            view_dpr: Mutex::new(1.0),
            ignoring: AtomicBool::new(false),
            ai_cancel: Arc::new(AtomicBool::new(false)),
        }
    }
}

pub(crate) struct AppState {
    windows: Mutex<HashMap<String, Arc<WindowRuntime>>>,
    running: AtomicBool,
    /// 当前启用的宠物窗口数（1–3），托盘显示/隐藏据此决定。
    active_pets: Mutex<usize>,
    /// 多宠物可能同时发请求；串行化 AI 对话，避免聊天历史互相覆盖。
    chat_lock: tokio::sync::Mutex<()>,
}

impl AppState {
    fn runtime(&self, label: &str) -> Arc<WindowRuntime> {
        if let Ok(guard) = self.windows.lock() {
            if let Some(runtime) = guard.get(label) {
                return Arc::clone(runtime);
            }
        }
        let runtime = Arc::new(WindowRuntime::default());
        if let Ok(mut guard) = self.windows.lock() {
            guard.insert(label.to_string(), Arc::clone(&runtime));
        }
        runtime
    }
}

impl Default for AppState {
    fn default() -> Self {
        Self {
            windows: Mutex::new(HashMap::new()),
            running: AtomicBool::new(true),
            active_pets: Mutex::new(1),
            chat_lock: tokio::sync::Mutex::new(()),
        }
    }
}

#[derive(Serialize)]
pub struct MonitorInfo {
    name: String,
    x: i32,
    y: i32,
    w: u32,
    h: u32,
    work_x: i32,
    work_y: i32,
    work_w: u32,
    work_h: u32,
    scale: f64,
    primary: bool,
}

#[derive(Serialize)]
pub struct DesktopGeometry {
    monitors: Vec<MonitorInfo>,
    work_x: i32,
    work_y: i32,
    work_w: u32,
    work_h: u32,
    scale: f64,
    view_dpr: f64,
    cursor_x: i32,
    cursor_y: i32,
    win_x: i32,
    win_y: i32,
    win_w: u32,
    win_h: u32,
}

#[tauri::command]
pub fn set_interactive_rects(window: WebviewWindow, state: State<'_, AppState>, rects: Vec<RectCss>) {
    let runtime = state.runtime(window.label());
    if let Ok(mut guard) = runtime.rects.lock() {
        *guard = rects;
    };
}

#[tauri::command]
pub fn set_view_metrics(window: WebviewWindow, state: State<'_, AppState>, dpr: f64) {
    if dpr.is_finite() && dpr > 0.1 && dpr < 8.0 {
        let runtime = state.runtime(window.label());
        if let Ok(mut guard) = runtime.view_dpr.lock() {
            *guard = dpr;
        };
    };
}

/// 窗口左上角（CSS 屏幕坐标）。拖拽和抛掷都按 CSS 坐标算，跨 DPI 不用改逻辑。
#[tauri::command]
pub fn get_window_position_css(
    window: WebviewWindow,
    state: State<'_, AppState>,
) -> Result<(f64, f64), String> {
    let runtime = state.runtime(window.label());
    let dpr = runtime.view_dpr.lock().map(|g| *g).unwrap_or(1.0);
    let p = window.inner_position().map_err(|e| e.to_string())?;
    Ok((p.x as f64 / dpr, p.y as f64 / dpr))
}

#[tauri::command]
pub fn move_window_css(
    window: WebviewWindow,
    state: State<'_, AppState>,
    x: f64,
    y: f64,
) -> Result<(), String> {
    let runtime = state.runtime(window.label());
    let dpr = runtime.view_dpr.lock().map(|g| *g).unwrap_or(1.0);
    window
        .set_position(PhysicalPosition::new(
            (x * dpr).round() as i32,
            (y * dpr).round() as i32,
        ))
        .map_err(|e| e.to_string())
}

/// 逻辑尺寸：DPI 变化时重设一次，窗口物理尺寸会跟着缩放，CSS 视口保持不变。
#[tauri::command]
pub fn set_window_size_css(window: WebviewWindow, w: f64, h: f64) -> Result<(), String> {
    window
        .set_size(LogicalSize::new(w, h))
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_desktop_geometry(
    window: WebviewWindow,
    state: State<'_, AppState>,
) -> Result<DesktopGeometry, String> {
    let monitors = window.available_monitors().map_err(|e| e.to_string())?;
    let primary = window.primary_monitor().ok().flatten();
    let current = window
        .current_monitor()
        .ok()
        .flatten()
        .or_else(|| primary.clone());

    let mut list = Vec::with_capacity(monitors.len());
    for m in monitors {
        let p = m.position();
        let s = m.size();
        let wa = m.work_area();
        let is_primary = primary
            .as_ref()
            .map(|pm| pm.position() == p && pm.size() == s)
            .unwrap_or(false);
        list.push(MonitorInfo {
            name: m.name().cloned().unwrap_or_default(),
            x: p.x,
            y: p.y,
            w: s.width,
            h: s.height,
            work_x: wa.position.x,
            work_y: wa.position.y,
            work_w: wa.size.width,
            work_h: wa.size.height,
            scale: m.scale_factor(),
            primary: is_primary,
        });
    }

    let (work_x, work_y, work_w, work_h, scale) = match current {
        Some(m) => {
            let wa = m.work_area();
            (
                wa.position.x,
                wa.position.y,
                wa.size.width,
                wa.size.height,
                m.scale_factor(),
            )
        }
        None => (0, 0, 0, 0, 1.0),
    };

    let runtime = state.runtime(window.label());
    let dpr = runtime.view_dpr.lock().map(|g| *g).unwrap_or(1.0);
    let win_pos = window.inner_position().map_err(|e| e.to_string())?;
    let win_size = window.inner_size().map_err(|e| e.to_string())?;
    let cursor = window
        .cursor_position()
        .unwrap_or(PhysicalPosition::new(0.0, 0.0));

    Ok(DesktopGeometry {
        monitors: list,
        work_x,
        work_y,
        work_w,
        work_h,
        scale,
        view_dpr: dpr,
        cursor_x: cursor.x.round() as i32,
        cursor_y: cursor.y.round() as i32,
        win_x: win_pos.x,
        win_y: win_pos.y,
        win_w: win_size.width,
        win_h: win_size.height,
    })
}

fn hide_pet_windows(app: &AppHandle) {
    for label in ["pet", "pet-2", "pet-3", "settings", "history", "setup"] {
        if let Some(window) = app.get_webview_window(label) {
            let _ = window.hide();
        }
    }
}

/// 桌宠不能单独退出宿主应用；完全退出由主窗口关闭触发。
#[tauri::command]
pub fn quit_app(app: AppHandle) {
    hide_pet_windows(&app);
}

// ---------- AI chat ----------

#[tauri::command]
pub fn ai_get_settings(app: AppHandle) -> AiSettings {
    ai::load_settings(&app)
}

#[tauri::command]
pub fn ai_set_settings(app: AppHandle, settings: AiSettings) -> Result<(), String> {
    ai::save_settings(&app, &settings)
}

#[tauri::command]
pub fn ai_has_key(app: AppHandle, fla: State<'_, FreellmapiState>) -> bool {
    let settings = ai::load_settings(&app);
    if ai::is_freellmapi_base(&settings.base_url) {
        // 内置路由的 Key 由 sidecar 管理，凭据管理器里的旧 Key 不算数。
        return fla.key().is_some();
    }
    ai::has_api_key()
}

#[tauri::command]
pub fn ai_set_key(key: String) -> Result<(), String> {
    ai::set_api_key(&key)
}

fn history_pack(pack: Option<String>) -> String {
    pack.unwrap_or_else(|| "lulu".to_string())
}

#[tauri::command]
pub fn ai_history(app: AppHandle, pack: Option<String>) -> Vec<ChatMessage> {
    ai::load_history(&app, &history_pack(pack))
}

#[tauri::command]
pub fn ai_history_delete(
    app: AppHandle,
    index: usize,
    pack: Option<String>,
) -> Result<Vec<ChatMessage>, String> {
    let pack = history_pack(pack);
    let mut history = ai::load_history(&app, &pack);
    if index >= history.len() {
        return Err("消息不存在".into());
    }
    history.remove(index);
    ai::save_history_public(&app, &pack, &history)?;
    ai::prune_images_public(&app);
    Ok(history)
}

/// 删除一条消息所在的整轮（用户 + 紧随其后的助手回复）。
#[tauri::command]
pub fn ai_history_clear_round(
    app: AppHandle,
    index: usize,
    pack: Option<String>,
) -> Result<Vec<ChatMessage>, String> {
    let pack = history_pack(pack);
    let mut history = ai::load_history(&app, &pack);
    if index >= history.len() {
        return Err("消息不存在".into());
    }
    let mut start = index;
    while start > 0 && history[start].role != "user" {
        start -= 1;
    }
    if history[start].role != "user" {
        history.remove(index);
    } else {
        let end = if start + 1 < history.len() && history[start + 1].role == "assistant" {
            start + 2
        } else {
            start + 1
        };
        history.drain(start..end);
    }
    ai::save_history_public(&app, &pack, &history)?;
    ai::prune_images_public(&app);
    Ok(history)
}

#[tauri::command]
pub fn ai_clear_history(app: AppHandle, pack: Option<String>) -> Result<(), String> {
    match pack {
        Some(pack) => ai::clear_history(&app, &pack),
        None => ai::clear_all_histories(&app),
    }
}

#[tauri::command]
pub fn ai_cancel(window: WebviewWindow, state: State<'_, AppState>) {
    state
        .runtime(window.label())
        .ai_cancel
        .store(true, Ordering::Relaxed);
}

#[tauri::command]
pub async fn ai_test(app: AppHandle, fla: State<'_, FreellmapiState>) -> Result<String, String> {
    let key = fla.key();
    drop(fla);
    ai::test(&app, key).await
}

#[tauri::command]
pub async fn ai_mutter(
    app: AppHandle,
    fla: State<'_, FreellmapiState>,
    system: String,
    context: String,
) -> Result<String, String> {
    let key = fla.key();
    drop(fla);
    ai::mutter(&app, system, context, key).await
}

#[tauri::command]
pub async fn ai_models(app: AppHandle, fla: State<'_, FreellmapiState>) -> Result<Vec<String>, String> {
    let key = fla.key();
    drop(fla);
    ai::list_models(&app, key).await
}

#[tauri::command]
pub fn ai_image(app: AppHandle, name: String) -> Result<String, String> {
    ai::read_image(&app, &name)
}

#[tauri::command]
pub async fn ai_chat(
    window: WebviewWindow,
    app: AppHandle,
    state: State<'_, AppState>,
    fla: State<'_, FreellmapiState>,
    on_event: Channel<AiEvent>,
    pack: String,
    message: String,
    system: String,
    memory_rounds: usize,
    images: Vec<String>,
    history_images: bool,
    max_history_images: usize,
    tools_enabled: bool,
) -> Result<ChatResult, String> {
    let embedded_key = fla.key();
    drop(fla);
    let _guard = state.chat_lock.lock().await;
    ai::chat(
        &app,
        &pack,
        on_event,
        message,
        system,
        memory_rounds,
        images,
        history_images,
        max_history_images,
        tools_enabled,
        embedded_key,
        state.runtime(window.label()).ai_cancel.clone(),
    )
    .await
}

#[tauri::command]
pub fn hide_window(window: WebviewWindow) {
    let _ = window.hide();
}

/// 设置页保存 extras 后调用：按数量显示 pet-2 / pet-3，多出来的隐藏。
/// 预创建的透明副宠物窗口在 WebView2 还没完全就绪时，Tauri 的 show() 可能只改内部状态；
/// 用 Win32 ShowWindow 再补一次，确保原生窗口真的出现。
#[cfg(windows)]
fn force_show(window: &WebviewWindow) {
    use windows::Win32::UI::WindowsAndMessaging::{ShowWindow, SW_SHOW};
    if let Ok(hwnd) = window.hwnd() {
        let raw = hwnd.0 as *mut core::ffi::c_void;
        if !raw.is_null() {
            unsafe {
                let _ = ShowWindow(windows::Win32::Foundation::HWND(raw), SW_SHOW);
            }
        }
    }
}

#[cfg(not(windows))]
fn force_show(_window: &WebviewWindow) {}

#[tauri::command]
pub fn sync_pet_windows(app: AppHandle, state: State<'_, AppState>, count: usize) {
    let count = count.clamp(0, 2);
    if let Ok(mut guard) = state.active_pets.lock() {
        *guard = count + 1;
    }
    for (index, label) in ["pet-2", "pet-3"].iter().enumerate() {
        let active = index < count;
        if !active {
            app.state::<PetRegistry>().remove(label);
        }
        if let Some(window) = app.get_webview_window(label) {
            if active {
                let _ = window.show();
                force_show(&window);
            } else {
                let _ = window.hide();
            }
        }
        // 即使窗口暂时没就绪，也通知前端停止/恢复运动上报与互撞。
        // 带上 target，前端再过滤一次，避免事件系统把 pet-3 的事件广播到 pet-2。
        let _ = app.emit_to(
            *label,
            "pet-active",
            serde_json::json!({ "target": *label, "active": active }),
        );
    }
}

/// 设置页是 tauri.conf.json 里预创建的隐藏窗口；第一次打开时显示，之后复用。
#[tauri::command]
pub fn open_settings(app: AppHandle) -> Result<(), String> {
    let window = app
        .get_webview_window("settings")
        .ok_or("设置窗口没有创建（检查 tauri.conf.json）")?;
    window.show().map_err(|e| e.to_string())?;
    window.set_focus().map_err(|e| e.to_string())?;
    Ok(())
}

/// 完整聊天记录窗口，同样是预创建的隐藏窗口。
#[tauri::command]
pub fn open_history(
    app: AppHandle,
    pack: Option<String>,
    pet_name: Option<String>,
) -> Result<(), String> {
    let window = app
        .get_webview_window("history")
        .ok_or("聊天记录窗口没有创建（检查 tauri.conf.json）")?;
    let pack = pack.unwrap_or_else(|| "lulu".to_string());
    let _ = app.emit_to(
        "history",
        "history-pack",
        serde_json::json!({ "pack": pack, "name": pet_name }),
    );
    window.show().map_err(|e| e.to_string())?;
    window.set_focus().map_err(|e| e.to_string())?;
    Ok(())
}

/// 前端调试探针：写 stdout 与 src-tauri/probe.log。只在开发期调用。
#[tauri::command]
pub fn debug_log(line: String) {
    println!("[deskling] {line}");
    let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("probe.log");
    if let Ok(mut f) = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(path)
    {
        use std::io::Write as _;
        let _ = writeln!(f, "{line}");
    }
}

fn any_hit(rects: &[RectCss], cursor: (i32, i32), origin: (i32, i32), dpr: f64) -> bool {
    let (cx, cy) = cursor;
    rects.iter().any(|r| {
        let x0 = origin.0 + (r.x * dpr).round() as i32;
        let y0 = origin.1 + (r.y * dpr).round() as i32;
        let x1 = x0 + (r.w * dpr).round() as i32;
        let y1 = y0 + (r.h * dpr).round() as i32;
        cx >= x0 && cx < x1 && cy >= y0 && cy < y1
    })
}

/// 光标轮询线程读取全局光标位置。
///
/// 不能用 `WebviewWindow::cursor_position()`：它会在后台线程里 clone Tao 的
/// `EventLoopRunner`（`Rc`），而 `Rc` 只能留在主线程；高频轮询会把引用计数
/// 弄坏，最终在 `alloc::rc::RcInnerPtr::inc_strong` 的 UB 检查处 `ud2`。
/// Windows 用 `GetCursorPos`，macOS 用 `CGEventGetLocation`，Linux 用 X11
/// `XQueryPointer`（Wayland 会话在 main 里优先切到 XWayland）。
#[cfg(windows)]
fn pointer_cursor_position(_scale: f64) -> Option<(i32, i32)> {
    use windows::Win32::Foundation::POINT;
    use windows::Win32::UI::WindowsAndMessaging::GetCursorPos;
    let mut point = POINT::default();
    unsafe { GetCursorPos(&mut point).ok()? };
    Some((point.x, point.y))
}

/// macOS 的全局光标是屏幕点坐标（左上原点）；Tao 的窗口位置是物理像素，
/// 需要乘窗口所在屏幕的缩放比例。
#[cfg(target_os = "macos")]
fn pointer_cursor_position(scale: f64) -> Option<(i32, i32)> {
    use core_graphics::event::CGEvent;
    use core_graphics::event_source::{CGEventSource, CGEventSourceStateID};
    let source = CGEventSource::new(CGEventSourceStateID::HIDSystemState).ok()?;
    let event = CGEvent::new(source).ok()?;
    let point = event.location();
    Some((
        (point.x * scale).round() as i32,
        (point.y * scale).round() as i32,
    ))
}

/// Linux：X11 根窗口坐标就是物理像素；每条宠物线程复用一条 X 连接。
#[cfg(all(unix, not(target_os = "macos")))]
fn pointer_cursor_position(_scale: f64) -> Option<(i32, i32)> {
    use std::cell::RefCell;
    use x11_dl::xlib;

    thread_local! {
        static XLIB: Option<xlib::Xlib> = xlib::Xlib::open().ok();
        static DISPLAY: RefCell<Option<*mut xlib::Display>> = const { RefCell::new(None) };
    }

    XLIB.with(|xlib| {
        let xlib = xlib.as_ref()?;
        DISPLAY.with(|cell| {
            let mut guard = cell.borrow_mut();
            let display = match *guard {
                Some(display) => display,
                None => {
                    let display = unsafe { (xlib.XOpenDisplay)(std::ptr::null()) };
                    if display.is_null() {
                        return None;
                    }
                    *guard = Some(display);
                    display
                }
            };
            let root = unsafe { (xlib.XDefaultRootWindow)(display) };
            let mut root_return: u64 = 0;
            let mut child_return: u64 = 0;
            let mut root_x: i32 = 0;
            let mut root_y: i32 = 0;
            let mut win_x: i32 = 0;
            let mut win_y: i32 = 0;
            let mut mask: u32 = 0;
            let ok = unsafe {
                (xlib.XQueryPointer)(
                    display,
                    root,
                    &mut root_return,
                    &mut child_return,
                    &mut root_x,
                    &mut root_y,
                    &mut win_x,
                    &mut win_y,
                    &mut mask,
                )
            };
            (ok != 0).then_some((root_x, root_y))
        })
    })
}

/// Linux 的 GTK 窗口在 show 之前还没有底层 GdkWindow；Tao 处理
/// `CursorIgnoreEvents` 时会 `window().unwrap()`，对隐藏窗口调用会直接 abort。
/// 因此 Linux 上只对“可见且稳定 500ms”的窗口改输入形状。
#[cfg(target_os = "linux")]
fn cursor_shape_ready(window: &WebviewWindow, since: &mut Option<Instant>) -> bool {
    if !window.is_visible().unwrap_or(false) {
        *since = None;
        return false;
    }
    since.get_or_insert_with(Instant::now).elapsed() >= Duration::from_millis(500)
}

#[cfg(not(target_os = "linux"))]
fn cursor_shape_ready(_window: &WebviewWindow, _since: &mut Option<Instant>) -> bool {
    true
}

/// 16ms 光标轮询：进入任一交互矩形 -> 接收鼠标；否则整窗穿透。
/// 同时每 5s 重申置顶与跳过任务栏，防止 Windows 自己掉状态。
fn spawn_pointer_loop(window: WebviewWindow, app: AppHandle) {
    let label = window.label().to_string();
    std::thread::spawn(move || {
        let mut last_inside: Option<bool> = None;
        let mut last_watchdog = Instant::now();
        let mut shape_since: Option<Instant> = None;
        loop {
            let state = app.state::<AppState>();
            if !state.running.load(Ordering::Relaxed) {
                break;
            }
            let runtime = state.runtime(&label);
            let dpr = runtime.view_dpr.lock().map(|g| *g).unwrap_or(1.0);
            let origin = window
                .inner_position()
                .or_else(|_| window.outer_position())
                .unwrap_or(PhysicalPosition::new(0, 0));
            let rects = runtime
                .rects
                .lock()
                .map(|g| (*g).clone())
                .unwrap_or_default();
            let shape_ready = cursor_shape_ready(&window, &mut shape_since);
            match pointer_cursor_position(dpr) {
                None => {
                    // 没有全局光标（例如原生 Wayland）：保持窗口可交互，避免整窗穿透。
                    if shape_ready && last_inside != Some(true) {
                        let _ = window.set_ignore_cursor_events(false);
                        runtime.ignoring.store(false, Ordering::Relaxed);
                        last_inside = Some(true);
                    }
                    if !shape_ready {
                        last_inside = None;
                    }
                }
                Some(cursor) => {
                    if shape_ready {
                        let inside = any_hit(&rects, cursor, (origin.x, origin.y), dpr);
                        if last_inside != Some(inside) {
                            let _ = window.set_ignore_cursor_events(!inside);
                            runtime.ignoring.store(!inside, Ordering::Relaxed);
                            last_inside = Some(inside);
                        }
                    } else {
                        last_inside = None;
                    }
                }
            }
            if shape_ready && last_watchdog.elapsed() >= Duration::from_millis(WATCHDOG_MS) {
                last_watchdog = Instant::now();
                let _ = window.set_always_on_top(true);
                let _ = window.set_skip_taskbar(true);
            }
            std::thread::sleep(Duration::from_millis(POINTER_POLL_MS));
        }
    });
}

/// 首次显示前先落到当前屏右下角（24px 边距）。前端拿到配置后会按同样的锚点再校正一次。
fn initial_anchor(window: &WebviewWindow) -> tauri::Result<()> {
    let monitor = window
        .current_monitor()?
        .or_else(|| window.primary_monitor().ok().flatten());
    if let Some(m) = monitor {
        let scale = m.scale_factor();
        let work = m.work_area();
        let size = window.outer_size()?.to_logical::<f64>(scale);
        let right = (work.position.x + work.size.width as i32) as f64 / scale;
        let bottom = (work.position.y + work.size.height as i32) as f64 / scale;
        let x = right - size.width - 24.0;
        let y = bottom - size.height - 24.0;
        window.set_position(LogicalPosition::new(x, y))?;
    }
    Ok(())
}

fn build_tray(app: &tauri::App) -> tauri::Result<()> {
    let show = MenuItem::with_id(app, "show", "显示桌宠", true, None::<&str>)?;
    let hide = MenuItem::with_id(app, "hide", "隐藏桌宠", true, None::<&str>)?;
    let setup = MenuItem::with_id(app, "setup", "准备素材 / 运行环境", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "隐藏桌宠", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&show, &hide, &setup, &quit])?;
    let mut builder = TrayIconBuilder::with_id("main")
        .menu(&menu)
        .show_menu_on_left_click(true)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "show" => {
                if !bootstrap::pet_ready(app) {
                    let _ = bootstrap::open_setup(app);
                    return;
                }
                let count = app
                    .state::<AppState>()
                    .active_pets
                    .lock()
                    .map(|guard| *guard)
                    .unwrap_or(1);
                for (index, label) in ["pet", "pet-2", "pet-3"].iter().enumerate() {
                    if index >= count {
                        break;
                    }
                    if let Some(win) = app.get_webview_window(label) {
                        let _ = win.show();
                    }
                }
                if let Some(win) = app.get_webview_window("pet") {
                    let _ = win.set_focus();
                }
            }
            "hide" => {
                for label in ["pet", "pet-2", "pet-3"] {
                    if let Some(win) = app.get_webview_window(label) {
                        let _ = win.hide();
                    }
                }
            }
            "setup" => {
                let _ = bootstrap::open_setup(app);
            }
            "quit" => hide_pet_windows(app),
            _ => {}
        });
    if let Some(icon) = app.default_window_icon().cloned() {
        builder = builder.icon(icon);
    }
    builder.build(app)?;
    Ok(())
}

pub(crate) fn manage_state(builder: tauri::Builder<tauri::Wry>) -> tauri::Builder<tauri::Wry> {
    builder
        .manage(AppState::default())
        .manage(FreellmapiState::default())
        .manage(bootstrap::BootstrapState::default())
        .manage(system::SystemState::default())
        .manage(voice::VoiceState::default())
        .manage(PetRegistry::default())
}

/// 预创建桌宠窗口、托盘和穿透轮询，但先不显示；等主窗口启动完成后再亮出来。
pub fn prepare(app: &tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    #[cfg(target_os = "macos")]
    {
        for label in ["pet", "pet-2", "pet-3"] {
            if let Some(window) = app.get_webview_window(label) {
                let _ = window.set_visible_on_all_workspaces(true);
            }
        }
    }
    let window = app
        .get_webview_window("pet")
        .ok_or("pet window not found in tauri config")?;
    if let Err(error) = build_tray(app) {
        eprintln!("[deskling] 托盘图标不可用：{error}");
    }
    api::start(app.handle().clone());
    for label in ["settings", "history"] {
        if let Some(win) = app.get_webview_window(label) {
            let handle = win.clone();
            win.on_window_event(move |event| {
                if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    let _ = handle.hide();
                }
            });
        }
    }
    if let Some(win) = app.get_webview_window("setup") {
        let handle = win.clone();
        win.on_window_event(move |event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let app = handle.app_handle();
                if bootstrap::pet_ready(app) {
                    bootstrap::show_pet(app);
                }
            }
        });
    }
    for label in ["pet", "pet-2", "pet-3"] {
        if let Some(extra) = app.get_webview_window(label) {
            let handle = extra.clone();
            extra.on_window_event(move |event| {
                if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    let _ = handle.hide();
                }
            });
            let _ = extra.hide();
            initial_anchor(&extra)?;
            #[cfg(not(target_os = "linux"))]
            let _ = extra.set_ignore_cursor_events(true);
            spawn_pointer_loop(extra.clone(), app.handle().clone());
        }
    }
    initial_anchor(&window)?;
    Ok(())
}

/// 主窗口已经显示后再启动桌宠；素材未就绪时先打开引导窗口。
pub fn start_after_host_ready(app: &AppHandle) {
    let bootstrap_status = bootstrap::status(app);
    if bootstrap_status.ready {
        bootstrap::show_pet(app);
    } else if let Err(error) = bootstrap::open_setup(app) {
        eprintln!("[bootstrap] 无法打开首启窗口：{error}");
        bootstrap::show_pet(app);
    }
    if runtime::node_binary(app).is_some() || runtime::system_node().is_some() {
        freellmapi::start(app.clone());
    }
}

pub fn shutdown(app: &AppHandle) {
    hide_pet_windows(app);
    freellmapi::stop(&app.state::<FreellmapiState>());
    voice::shutdown(&app.state::<voice::VoiceState>());
    app.state::<AppState>()
        .running
        .store(false, Ordering::Relaxed);
}
