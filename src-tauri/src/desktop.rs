//! 主窗口以外的 WebView、鼠标线程和控制端口只在显式启用时创建。
use crate::{api, bootstrap, deskling_host, freellmapi, voice, with_db};
use serde::{Deserialize, Serialize};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, WebviewWindow, WebviewWindowBuilder};

pub const NAMESPACE: &str = "desktop-preferences";
const KEY: &str = "components";
pub const PETS: [&str; 3] = ["pet", "pet-2", "pet-3"];

#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Preferences {
    pub pets: bool,
    pub market: bool,
    pub pause_hidden: bool,
    pub pet_ai: bool,
}
impl Default for Preferences {
    fn default() -> Self {
        Self {
            pets: false,
            market: false,
            pause_hidden: true,
            pet_ai: false,
        }
    }
}

#[derive(Default)]
pub struct Desktop {
    settings: Mutex<Preferences>,
    operation: Mutex<()>,
    creating: Mutex<()>,
    controller: Mutex<Option<api::Controller>>,
}

#[derive(Clone, Copy, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Mode {
    pets: bool,
    market: bool,
    pet_ai: bool,
    visible: usize,
}

fn mode(p: Preferences, visible: usize) -> Mode {
    Mode {
        pets: p.pets,
        market: p.pets && p.market && (!p.pause_hidden || visible > 0),
        pet_ai: p.pets && p.pet_ai,
        visible,
    }
}
fn prefs(app: &AppHandle) -> Preferences {
    app.state::<Desktop>()
        .settings
        .lock()
        .map(|s| *s)
        .unwrap_or_default()
}
pub fn pet_ai(app: &AppHandle) -> bool {
    let p = prefs(app);
    p.pets && p.pet_ai
}
pub fn market_enabled(app: &AppHandle) -> bool {
    current_mode(app).market
}
pub fn enabled(app: &AppHandle) -> bool {
    prefs(app).pets
}

#[tauri::command]
pub fn pet_mode(app: AppHandle) -> Mode {
    current_mode(&app)
}
fn current_mode(app: &AppHandle) -> Mode {
    let visible = PETS
        .iter()
        .filter(|label| {
            app.get_webview_window(label)
                .is_some_and(|win| win.is_visible().unwrap_or(false))
        })
        .count();
    mode(prefs(app), visible)
}

pub fn broadcast(app: &AppHandle) {
    let current = current_mode(app);
    deskling_host::wake_pointers(app);
    let _ = app.emit("desktop-mode", current);
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    settings: Preferences,
    mode: Mode,
    ai_running: bool,
    control: bool,
    pet_ready: bool,
}
fn status(app: &AppHandle) -> Status {
    let control = app
        .state::<Desktop>()
        .controller
        .lock()
        .is_ok_and(|s| s.is_some());
    Status {
        settings: prefs(app),
        mode: current_mode(app),
        control,
        ai_running: app.state::<freellmapi::FreellmapiState>().status().running,
        pet_ready: bootstrap::pet_available(app),
    }
}

pub fn ensure_window(app: &AppHandle, label: &str) -> Result<WebviewWindow, String> {
    let state = app.state::<Desktop>();
    let _guard = state.creating.lock().map_err(|_| "窗口创建暂不可用")?;
    if label != "setup" && !enabled(app) {
        return Err("尚未启用桌宠".into());
    }
    if let Some(win) = app.get_webview_window(label) {
        return Ok(win);
    }
    let spec = app
        .config()
        .app
        .windows
        .iter()
        .find(|config| config.label == label && !config.create)
        .ok_or("未找到组件窗口配置")?;
    let win = WebviewWindowBuilder::from_config(app, spec)
        .and_then(|builder| builder.build())
        .map_err(|e| e.to_string())?;
    if let Err(e) = deskling_host::attach(app, &win) {
        let _ = win.destroy();
        return Err(e.to_string());
    }
    Ok(win)
}
pub fn ensure_setup(app: &AppHandle) -> Result<WebviewWindow, String> {
    ensure_window(app, "setup")
}

pub fn enter(app: &AppHandle) -> Result<(), String> {
    if !enabled(app) {
        return Err("请先在本机诊断中启用桌宠".into());
    }
    if !bootstrap::pet_available(app) {
        return bootstrap::open_setup(app);
    }
    // 历史和设置只在用户打开时创建。首次显示的上下文由宿主保留。
    ensure_window(app, "pet")?;
    if let Some(setup) = app.get_webview_window("setup") {
        let _ = setup.hide();
    }
    deskling_host::show_pets(app);
    let state = app.state::<Desktop>();
    let mut server = state
        .controller
        .lock()
        .map_err(|_| "本机控制接口状态异常")?;
    if server.is_none() {
        *server = api::start(app.clone())
    }
    Ok(())
}

pub fn stop_control(app: &AppHandle) {
    if let Ok(mut server) = app.state::<Desktop>().controller.lock() {
        server.take();
    }
}
fn stop_pets(app: &AppHandle) {
    crate::stt::cancel_local(None, false);
    let state = app.state::<Desktop>();
    // 停用可能与设置、历史或额外宠物的首次建窗并发。
    let _guard = state.creating.lock().ok();
    stop_control(app);
    deskling_host::stop_pointers(app);
    voice::shutdown(&app.state::<voice::VoiceState>());
    for label in ["pet", "pet-2", "pet-3", "history", "settings"] {
        if let Some(win) = app.get_webview_window(label) {
            let _ = win.destroy();
        }
        app.state::<crate::pet_state::PetRegistry>().remove(label);
    }
}

fn apply(app: &AppHandle, settings: Preferences, restore: bool) -> Result<Status, String> {
    let state = app.state::<Desktop>();
    let _guard = state.operation.lock().map_err(|_| "组件状态繁忙")?;
    let previous = prefs(app);
    if !restore {
        let raw = serde_json::to_string(&settings).map_err(|e| e.to_string())?;
        with_db(app, |store| store.put(NAMESPACE, KEY, &raw))?;
    }
    *state.settings.lock().map_err(|_| "组件配置不可用")? = settings;
    crate::shell::set_pets_enabled(app, settings.pets);
    if !settings.pets {
        if previous.pets {
            stop_pets(app);
        }
    } else if !previous.pets || restore {
        // 启动失败仍保留启用选择，用户可重试或关闭，办公窗口始终独立可用。
        if let Err(error) = enter(app) {
            broadcast(app);
            return Err(error);
        }
    }
    broadcast(app);
    Ok(status(app))
}

pub fn restore(app: &AppHandle) {
    let Ok(Some(raw)) = with_db(app, |store| store.get(NAMESPACE, KEY)) else {
        return;
    };
    let Ok(settings) = serde_json::from_str::<Preferences>(&raw) else {
        return;
    };
    if !settings.pets {
        if let Ok(mut p) = app.state::<Desktop>().settings.lock() {
            *p = settings
        }
        return;
    }
    let handle = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        if let Err(e) = apply(&handle, settings, true) {
            log::warn!("无法启用桌宠：{e}")
        }
    });
}
pub fn stop_from_tray(app: &AppHandle) {
    let handle = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let settings = Preferences {
            pets: false,
            ..prefs(&handle)
        };
        if let Err(e) = apply(&handle, settings, false) {
            log::warn!("无法停用桌宠：{e}")
        }
    });
}

#[tauri::command]
pub async fn desktop_get(window: WebviewWindow, app: AppHandle) -> Result<Status, String> {
    super::require_business(&window, &app, None).await?;
    Ok(status(&app))
}
#[tauri::command]
pub async fn desktop_set(
    window: WebviewWindow,
    app: AppHandle,
    settings: Preferences,
) -> Result<Status, String> {
    super::require_business(&window, &app, None).await?;
    tauri::async_runtime::spawn_blocking(move || apply(&app, settings, false))
        .await
        .map_err(|_| "无法切换组件状态")?
}
#[tauri::command]
pub async fn desktop_action(
    window: WebviewWindow,
    app: AppHandle,
    action: String,
) -> Result<Status, String> {
    super::require_business(&window, &app, None).await?;
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Desktop>();
        let _guard = state.operation.lock().map_err(|_| "组件状态繁忙")?;
        match action.as_str() {
            "prepare" => bootstrap::open_setup(&app)?,
            "show" => enter(&app)?,
            "hide" => deskling_host::hide_all(&app),
            "stop-ai" => freellmapi::stop(&app.state::<freellmapi::FreellmapiState>()),
            _ => return Err("不支持的组件操作".to_string()),
        }
        broadcast(&app);
        Ok(status(&app))
    })
    .await
    .map_err(|_| "组件操作失败")?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn office_does_not_activate_pets_or_market() {
        let p = Preferences::default();
        assert!(!mode(p, 1).pets && !mode(p, 1).market && !mode(p, 1).pet_ai);
        assert!(
            !mode(
                Preferences {
                    market: true,
                    pet_ai: true,
                    ..p
                },
                1
            )
            .market
        );
    }
    #[test]
    fn hidden_policy_roundtrips_and_resumes() {
        let p = Preferences {
            pets: true,
            market: true,
            ..Default::default()
        };
        let saved: Preferences = serde_json::from_str(&serde_json::to_string(&p).unwrap()).unwrap();
        assert_eq!(p, saved);
        assert!(!mode(p, 0).market);
        assert!(mode(p, 2).market);
        assert!(
            mode(
                Preferences {
                    pause_hidden: false,
                    ..p
                },
                0
            )
            .market
        );
    }
}
