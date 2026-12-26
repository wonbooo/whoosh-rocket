//! 工作台拥有任务栏按钮与通知区图标。桌宠的启停只影响子菜单。
use crate::{bootstrap, deskling_host, desktop};
use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem, Submenu},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, WindowEvent, Wry,
};

struct PetMenu(Submenu<Wry>);

pub fn set_pets_enabled(app: &AppHandle, enabled: bool) {
    if let Some(menu) = app.try_state::<PetMenu>() {
        let _ = menu.0.set_enabled(enabled);
    }
}

pub fn restore(app: &AppHandle) {
    #[cfg(target_os = "macos")]
    let _ = app.show();
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.show();
        let _ = win.unminimize();
        let _ = win.set_focus();
    }
}

fn minimize(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        // 保持任务栏入口，最小化失败时也不隐藏或销毁窗口。
        if win.minimize().is_err() {
            log::warn!("主窗口最小化失败");
        }
    }
}

#[cfg(target_os = "macos")]
fn mac_menu(app: &AppHandle) -> tauri::Result<()> {
    // 保留系统编辑、窗口、服务等菜单。将 ⌘Q 交给与托盘相同的未保存工作确认。
    let menu = Menu::default(app)?;
    let application = Submenu::with_items(
        app,
        "咻咻小火箭",
        true,
        &[
            &PredefinedMenuItem::about(app, Some("关于咻咻小火箭"), None)?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::services(app, Some("服务"))?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::hide(app, Some("隐藏咻咻小火箭"))?,
            &PredefinedMenuItem::hide_others(app, Some("隐藏其他应用"))?,
            &PredefinedMenuItem::show_all(app, Some("显示全部"))?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, "mac.quit", "退出咻咻小火箭…", true, Some("Cmd+Q"))?,
        ],
    )?;
    menu.remove_at(0)?;
    menu.insert(&application, 0)?;
    app.set_menu(menu)?;
    app.on_menu_event(|app, event| {
        if event.id().as_ref() == "mac.quit" {
            dispatch(app, "main.exit");
        }
    });
    Ok(())
}

pub fn attach(app: &AppHandle) {
    #[cfg(target_os = "macos")]
    if let Err(error) = mac_menu(app) {
        log::warn!("无法初始化 macOS 菜单: {error}");
    }
    if let Some(win) = app.get_webview_window("main") {
        let handle = app.clone();
        win.on_window_event(move |event| match event {
            WindowEvent::CloseRequested { api, .. } => {
                api.prevent_close();
                minimize(&handle);
            }
            // 只有明确退出或宿主销毁窗口才清理桌宠及子进程。
            WindowEvent::Destroyed => handle.exit(0),
            _ => {}
        });
        restore(app);
    }
    if tray(app).is_err() {
        log::warn!("系统托盘不可用，可通过任务栏恢复，使用主窗口电源按钮退出");
    }
}

fn tray(app: &AppHandle) -> tauri::Result<()> {
    let item = |id: &str, label: &str| MenuItem::with_id(app, id, label, true, None::<&str>);
    let open = item("main.open", "打开咻咻小火箭")?;
    #[cfg(target_os = "macos")]
    let minimize = item("main.minimize", "最小化到程序坞")?;
    #[cfg(not(target_os = "macos"))]
    let minimize = item("main.minimize", "最小化到任务栏")?;
    let exit = item("main.exit", "彻底退出…")?;
    let show = item("pet.show", "显示宠物窗口")?;
    let hide = item("pet.hide", "隐藏宠物窗口")?;
    let all = item("pet.all", "隐藏所有助手窗口")?;
    let setup = item("pet.setup", "管理可选组件")?;
    let stop = item("pet.stop", "停用桌宠")?;
    let pets = Submenu::with_items(
        app,
        "桌宠",
        desktop::enabled(app),
        &[&show, &hide, &all, &setup, &stop],
    )?;
    let line = PredefinedMenuItem::separator(app)?;
    let menu = Menu::with_items(app, &[&open, &minimize, &pets, &line, &exit])?;
    let mut icon = TrayIconBuilder::with_id("workbench")
        .tooltip("咻咻小火箭 · 采购工作台")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_tray_icon_event(|tray, event| {
            if matches!(
                event,
                TrayIconEvent::Click {
                    button: MouseButton::Left,
                    button_state: MouseButtonState::Up,
                    ..
                }
            ) {
                restore(tray.app_handle());
            }
        })
        .on_menu_event(|app, event| dispatch(app, event.id().as_ref()));
    if let Some(image) = app.default_window_icon().cloned() {
        icon = icon.icon(image);
    }
    icon.build(app)?;
    app.manage(PetMenu(pets));
    Ok(())
}

fn dispatch(app: &AppHandle, action: &str) {
    match action {
        "main.open" => restore(app),
        "main.minimize" => minimize(app),
        "main.exit" => {
            restore(app);
            if let Some(win) = app.get_webview_window("main") {
                let _ = win.emit_to("main", "whoosh-exit-requested", ());
            }
        }
        _ if !desktop::enabled(app) => {}
        "pet.show" => deskling_host::show_pets(app),
        "pet.hide" => {
            crate::stt::cancel_local(None, false);
            for label in desktop::PETS {
                if let Some(win) = app.get_webview_window(label) {
                    let _ = win.hide();
                }
            }
            desktop::broadcast(app)
        }
        "pet.all" => {
            deskling_host::hide_all(app);
            desktop::broadcast(app)
        }
        "pet.setup" => {
            let app = app.clone();
            tauri::async_runtime::spawn_blocking(move || {
                let _ = bootstrap::open_setup(&app);
            });
        }
        "pet.stop" => desktop::stop_from_tray(app),
        _ => {}
    }
}

/// 使用独立的空白 WebView 和临时目录验证主窗口关窗行为，不初始化账套或业务数据库。
#[cfg(all(any(windows, target_os = "linux"), test))]
#[test]
#[ignore = "needs WebView2 or a Linux graphical session with a window manager"]
fn main_close_minimizes_and_explicit_exit_destroys() {
    use std::{sync::mpsc, thread, time::Duration};
    use tauri::{Listener, WebviewUrl, WebviewWindowBuilder};
    #[cfg(windows)]
    use windows::Win32::UI::WindowsAndMessaging::{
        GetWindowLongW, PostMessageW, GWL_EXSTYLE, WM_CLOSE, WS_EX_TOOLWINDOW,
    };
    let data = tempfile::tempdir().unwrap();
    let mut ctx = tauri::generate_context!();
    ctx.config_mut().identifier = "com.whoosh.windowtest".to_owned();
    ctx.config_mut().app.windows.clear();
    let app = tauri::Builder::default()
        .any_thread()
        .manage(desktop::Desktop::default())
        .build(ctx)
        .unwrap();
    let handle = app.handle().clone();
    let win = WebviewWindowBuilder::new(
        &handle,
        "main",
        WebviewUrl::External("about:blank".parse().unwrap()),
    )
    .title("咻咻 · 任务栏测试")
    .data_directory(data.path().to_path_buf())
    .inner_size(320.0, 160.0)
    .visible(false)
    .focused(false)
    .skip_taskbar(false)
    .build()
    .unwrap();
    attach(&handle);
    let (send, received) = mpsc::channel();
    win.listen("whoosh-exit-requested", move |_| {
        let _ = send.send(());
    });
    let worker = thread::spawn(move || {
        let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            let wait_for = |minimized| {
                for _ in 0..100 {
                    if win.is_minimized().unwrap() == minimized && win.is_visible().unwrap() {
                        return;
                    }
                    thread::sleep(Duration::from_millis(25));
                }
                panic!("window did not reach minimized = {minimized}");
            };
            wait_for(false);
            #[cfg(windows)]
            let hwnd = windows::Win32::Foundation::HWND(win.hwnd().unwrap().0);
            // Only address the empty window created by this test.
            #[cfg(windows)]
            unsafe {
                assert_eq!(
                    GetWindowLongW(hwnd, GWL_EXSTYLE) as u32 & WS_EX_TOOLWINDOW.0,
                    0
                );
                PostMessageW(Some(hwnd), WM_CLOSE, Default::default(), Default::default()).unwrap();
            }
            #[cfg(target_os = "linux")]
            win.close().unwrap();
            wait_for(true);
            dispatch(&handle, "main.open");
            wait_for(false);
            win.close().unwrap();
            wait_for(true);
            dispatch(&handle, "main.exit");
            wait_for(false);
            received.recv_timeout(Duration::from_secs(3)).unwrap();
            #[cfg(windows)]
            assert_eq!(win.hwnd().unwrap().0, hwnd.0);
            win.destroy().unwrap();
        }));
        if result.is_err() {
            handle.exit(1);
        }
        result
    });
    let code = app.run_return(|_, _| {});
    worker.join().unwrap().unwrap();
    assert_eq!(code, 0);
}
