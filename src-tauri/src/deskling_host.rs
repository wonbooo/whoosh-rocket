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
use crate::bootstrap;
use crate::desktop;
use crate::freellmapi::{self, FreellmapiState};
use crate::pet_state::PetRegistry;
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
    visible: AtomicBool,
    stopped: AtomicBool,
    worker: Mutex<Option<std::thread::Thread>>,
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
            visible: AtomicBool::new(false),
            stopped: AtomicBool::new(false),
            worker: Mutex::new(None),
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
        let mut windows = self.windows.lock().unwrap_or_else(|err| err.into_inner());
        Arc::clone(windows.entry(label.to_string()).or_default())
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
pub fn set_interactive_rects(
    window: WebviewWindow,
    state: State<'_, AppState>,
    rects: Vec<RectCss>,
) {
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

pub fn hide_all(app: &AppHandle) {
    for label in ["pet", "pet-2", "pet-3", "settings", "history", "setup"] {
        if let Some(window) = app.get_webview_window(label) {
            let _ = window.hide();
        }
    }
}

/// 桌宠不能单独退出宿主应用；完全退出由主窗口关闭触发。
#[tauri::command]
pub fn quit_app(app: AppHandle) {
    hide_all(&app);
    desktop::broadcast(&app);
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
pub fn ai_has_key(app: AppHandle) -> bool {
    let settings = ai::load_settings(&app);
    if ai::is_freellmapi_base(&settings.base_url) {
        // 内置路由的 Key 由 sidecar 管理，凭据管理器里的旧 Key 不算数。
        return desktop::pet_ai(&app) && crate::freellmapi::vendor_ready(&app);
    }
    ai::has_api_key(&settings.base_url)
}

#[tauri::command]
pub fn ai_set_key(app: AppHandle, base_url: String, key: String) -> Result<(), String> {
    let current = ai::load_settings(&app);
    if ai::normalized_base(&current.base_url)? != ai::normalized_base(&base_url)? {
        return Err("模型地址已变化，请核对后重新保存".into());
    }
    ai::set_api_key(&base_url, &key)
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

async fn assistant_key(app: &AppHandle) -> Result<Option<String>, String> {
    if !desktop::pet_ai(app) {
        return Err("请先在主窗口的本机诊断中启用桌宠 AI".into());
    }
    if ai::is_freellmapi_base(&ai::load_settings(app).base_url) {
        let key = freellmapi::ensure_key(app).await?;
        if !desktop::pet_ai(app) {
            return Err("已停用桌宠 AI".into());
        }
        return Ok(Some(key));
    }
    Ok(None)
}

#[tauri::command]
pub async fn ai_test(app: AppHandle) -> Result<String, String> {
    let key = assistant_key(&app).await?;
    ai::test(&app, key).await
}

#[tauri::command]
pub async fn ai_mutter(app: AppHandle, system: String, context: String) -> Result<String, String> {
    let key = assistant_key(&app).await?;
    ai::mutter(&app, system, context, key).await
}

#[tauri::command]
pub async fn ai_models(app: AppHandle) -> Result<Vec<String>, String> {
    let key = assistant_key(&app).await?;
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
    on_event: Channel<AiEvent>,
    request: ai::ChatRequest,
) -> Result<ChatResult, String> {
    let embedded_key = assistant_key(&app).await?;
    let _guard = state.chat_lock.lock().await;
    if !desktop::pet_ai(&app) {
        return Err("已停用桌宠 AI".into());
    }
    ai::chat(
        &app,
        request,
        on_event,
        embedded_key,
        state.runtime(window.label()).ai_cancel.clone(),
    )
    .await
}

#[tauri::command]
pub fn hide_window(window: WebviewWindow) {
    let _ = window.hide();
    desktop::broadcast(window.app_handle());
}

/// 设置页保存 extras 后调用：按数量显示 pet-2 / pet-3，多出来的隐藏。
/// 预创建的透明副宠物窗口在 WebView2 还没完全就绪时，Tauri 的 show() 可能只改内部状态；
/// 用 Win32 ShowWindow 再补一次，确保原生窗口真的出现。
#[cfg(windows)]
fn force_show(window: &WebviewWindow) {
    use windows::Win32::UI::WindowsAndMessaging::{ShowWindow, SW_SHOW};
    if let Ok(hwnd) = window.hwnd() {
        let raw = hwnd.0;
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
pub async fn sync_pet_windows(
    window: WebviewWindow,
    app: AppHandle,
    state: State<'_, AppState>,
    count: usize,
) -> Result<(), String> {
    if window.label() != "pet" || !desktop::enabled(&app) {
        return Err("仅主桌宠窗口可变更窗口数量".into());
    }
    let count = count.min(2);
    let visible = window.is_visible().unwrap_or(false);
    if let Ok(mut guard) = state.active_pets.lock() {
        *guard = count + 1
    }
    for (index, label) in ["pet-2", "pet-3"].iter().enumerate() {
        let active = index < count;
        if !active {
            app.state::<PetRegistry>().remove(label);
        }
        if active {
            desktop::ensure_window(&app, label)?;
        }
        if let Some(window) = app.get_webview_window(label) {
            if active && visible {
                let _ = window.show();
                force_show(&window);
            } else if !active {
                let _ = window.destroy();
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
    desktop::broadcast(&app);
    Ok(())
}

#[tauri::command]
pub async fn open_settings(app: AppHandle) -> Result<(), String> {
    let window = desktop::ensure_window(&app, "settings")?;
    window.show().map_err(|e| e.to_string())?;
    window.set_focus().map_err(|e| e.to_string())
}

#[derive(Clone, Serialize)]
pub struct HistorySelection {
    pack: String,
    name: Option<String>,
    revision: u64,
}

#[derive(Default)]
struct HistorySlot(Mutex<Option<HistorySelection>>);

#[tauri::command]
pub fn history_selection(app: AppHandle) -> Result<Option<HistorySelection>, String> {
    Ok(app
        .state::<HistorySlot>()
        .0
        .lock()
        .map_err(|_| "无法读取聊天对象")?
        .clone())
}

#[tauri::command]
pub async fn open_history(
    app: AppHandle,
    pack: Option<String>,
    pet_name: Option<String>,
) -> Result<(), String> {
    let slot = app.state::<HistorySlot>();
    let selection = {
        let mut current = slot.0.lock().map_err(|_| "无法选择聊天对象")?;
        let next = HistorySelection {
            pack: history_pack(pack),
            name: pet_name,
            revision: current
                .as_ref()
                .map_or(1, |old| old.revision.saturating_add(1)),
        };
        *current = Some(next.clone());
        next
    };
    let window = desktop::ensure_window(&app, "history")?;
    let _ = app.emit_to("history", "history-pack", selection);
    window.show().map_err(|e| e.to_string())?;
    window.set_focus().map_err(|e| e.to_string())
}

/// 前端调试探针：写 stdout 与 src-tauri/probe.log。只在开发期调用。
#[tauri::command]
pub fn debug_log(line: String) {
    if !cfg!(debug_assertions) {
        return;
    }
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
pub fn wake_pointers(app: &AppHandle) {
    let state = app.state::<AppState>();
    for label in desktop::PETS {
        if let Some(window) = app.get_webview_window(label) {
            let runtime = state.runtime(label);
            runtime
                .visible
                .store(window.is_visible().unwrap_or(false), Ordering::Release);
            if let Ok(thread) = runtime.worker.lock() {
                if let Some(t) = thread.as_ref() {
                    t.unpark()
                }
            };
        }
    }
}
fn stop_one(runtime: &WindowRuntime) {
    runtime.stopped.store(true, Ordering::Release);
    runtime.ai_cancel.store(true, Ordering::Release);
    if let Ok(thread) = runtime.worker.lock() {
        if let Some(t) = thread.as_ref() {
            t.unpark()
        }
    }
}
pub fn stop_pointers(app: &AppHandle) {
    let state = app.state::<AppState>();
    if let Ok(mut all) = state.windows.lock() {
        for (_, rt) in all.drain() {
            stop_one(&rt)
        }
    }
    if let Ok(mut guard) = state.active_pets.lock() {
        *guard = 1;
    }
    let _ = app.remove_tray_by_id("deskling");
}
fn spawn_pointer_loop(window: WebviewWindow, app: AppHandle) {
    let runtime = app.state::<AppState>().runtime(window.label());
    let watcher = Arc::clone(&runtime);
    window.on_window_event(move |event| {
        if matches!(event, tauri::WindowEvent::Destroyed) {
            stop_one(&watcher)
        }
    });
    std::thread::spawn(move || {
        if let Ok(mut worker) = runtime.worker.lock() {
            *worker = Some(std::thread::current())
        }
        let mut last_inside: Option<bool> = None;
        let mut last_watchdog = Instant::now();
        let mut shape_since: Option<Instant> = None;
        loop {
            let state = app.state::<AppState>();
            if !state.running.load(Ordering::Relaxed) {
                break;
            }
            if runtime.stopped.load(Ordering::Acquire) {
                break;
            }
            if !runtime.visible.load(Ordering::Acquire) {
                last_inside = None;
                std::thread::park();
                continue;
            }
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

pub fn show_pets(app: &AppHandle) {
    let count = app
        .state::<AppState>()
        .active_pets
        .lock()
        .map(|v| *v)
        .unwrap_or(1);
    for label in desktop::PETS.into_iter().take(count) {
        if let Some(win) = app.get_webview_window(label) {
            let _ = win.show();
            force_show(&win);
        }
    }
    desktop::broadcast(app);
}

fn build_tray(app: &AppHandle) -> tauri::Result<()> {
    let show = MenuItem::with_id(app, "show", "显示宠物窗口", true, None::<&str>)?;
    let hide = MenuItem::with_id(app, "hide", "隐藏宠物窗口", true, None::<&str>)?;
    let all = MenuItem::with_id(app, "all", "隐藏所有助手窗口", true, None::<&str>)?;
    let setup = MenuItem::with_id(app, "setup", "管理可选组件", true, None::<&str>)?;
    let stop = MenuItem::with_id(app, "stop", "停用桌宠", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&show, &hide, &all, &setup, &stop])?;
    let mut builder = TrayIconBuilder::with_id("deskling")
        .menu(&menu)
        .show_menu_on_left_click(true)
        .on_menu_event(|app, event| {
            match event.id().as_ref() {
                "show" => show_pets(app),
                "hide" => {
                    for label in desktop::PETS {
                        if let Some(win) = app.get_webview_window(label) {
                            let _ = win.hide();
                        }
                    }
                }
                "all" => hide_all(app),
                "setup" => {
                    let app = app.clone();
                    tauri::async_runtime::spawn_blocking(move || {
                        let _ = bootstrap::open_setup(&app);
                    });
                }
                "stop" => desktop::stop_from_tray(app),
                _ => {}
            }
            desktop::broadcast(app);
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
        .manage(HistorySlot::default())
        .manage(FreellmapiState::default())
        .manage(bootstrap::BootstrapState::default())
        .manage(system::SystemState::default())
        .manage(voice::VoiceState::default())
        .manage(PetRegistry::default())
}

/// 动态创建的窗口关闭时只隐藏，停用时由宿主统一销毁。
pub fn attach(app: &AppHandle, win: &WebviewWindow) -> tauri::Result<()> {
    let handle = win.clone();
    win.on_window_event(move |event| {
        if let tauri::WindowEvent::CloseRequested { api, .. } = event {
            api.prevent_close();
            let _ = handle.hide();
            desktop::broadcast(handle.app_handle());
        }
    });
    if desktop::PETS.contains(&win.label()) {
        if win.label() == "pet" && build_tray(app).is_err() {
            log::warn!("桌宠托盘不可用")
        }
        #[cfg(target_os = "macos")]
        let _ = win.set_visible_on_all_workspaces(true);
        initial_anchor(win)?;
        #[cfg(not(target_os = "linux"))]
        let _ = win.set_ignore_cursor_events(true);
        if let Ok(mut all) = app.state::<AppState>().windows.lock() {
            all.remove(win.label());
        }
        spawn_pointer_loop(win.clone(), app.clone());
    }
    Ok(())
}

pub fn shutdown(app: &AppHandle) {
    desktop::stop_control(app);
    stop_pointers(app);
    freellmapi::stop(&app.state::<FreellmapiState>());
    voice::shutdown(&app.state::<voice::VoiceState>());
    app.state::<AppState>()
        .running
        .store(false, Ordering::Relaxed);
}
