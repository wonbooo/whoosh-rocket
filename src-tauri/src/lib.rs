use std::sync::Mutex;

use chrono::{Local, NaiveDate};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let update_bundle = updates::desktop_update_bundle();
    // Let packaging checks query the real binary before any GUI, database or network access.
    #[cfg(any(target_os = "linux", target_os = "macos"))]
    if std::env::args_os()
        .nth(1)
        .is_some_and(|arg| arg == "--print-update-info")
    {
        if let Some(bundle) = update_bundle {
            println!("{} {bundle}", env!("CARGO_PKG_VERSION"));
        } else {
            println!("unsupported");
        }
        return;
    }
    // GTK 初始化之前优先 XWayland，尊重显式选择及纯 Wayland 会话。
    #[cfg(target_os = "linux")]
    if std::env::var_os("GDK_BACKEND").is_none()
        && std::env::var_os("DISPLAY").is_some_and(|v| !v.is_empty())
        && std::env::var_os("WAYLAND_DISPLAY").is_some_and(|v| !v.is_empty())
    {
        std::env::set_var("GDK_BACKEND", "x11,wayland");
    }
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            shell::restore(app)
        }))
        .manage(desktop::Desktop::default())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_dialog::init());
    let builder = if update_bundle.is_some() {
        builder
            .plugin(tauri_plugin_updater::Builder::new().build())
            .plugin(tauri_plugin_process::init())
    } else {
        builder
    };
    let builder = deskling_host::manage_state(builder);
    builder
        .setup(|app| {
            let path =
                store::database_path(&app.path().app_data_dir().map_err(|err| err.to_string())?);
            app.manage(Db(Mutex::new(store::Store::open(&path)?)));
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }
            shell::attach(app.handle());
            desktop::restore(app.handle());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            desktop::desktop_get,
            desktop::desktop_set,
            updates::desktop_update_bundle,
            desktop::desktop_action,
            desktop::pet_mode,
            get_machine_id,
            get_license_status,
            import_license,
            issue_license,
            db_get,
            db_put,
            db_delete,
            db_list,
            db_compare_exchange,
            db_commit_records,
            office::restore_office,
            office::send_office_message,
            team::team_request,
            export::save_export,
            export::show_export,
            kingdee::kingdee_credential,
            kingdee::kingdee_request,
            kingdee::kingdee_read_only,
            kingdee::kingdee_default_read_only,
            kingdee::kingdee_cancel,
            freelm::freelm_complete,
            freelm::freelm_destination,
            freelm::freelm_cancel,
            deskling_host::set_interactive_rects,
            deskling_host::set_view_metrics,
            deskling_host::get_window_position_css,
            deskling_host::move_window_css,
            deskling_host::set_window_size_css,
            deskling_host::get_desktop_geometry,
            deskling_host::quit_app,
            deskling_host::hide_window,
            deskling_host::debug_log,
            deskling_host::ai_get_settings,
            deskling_host::ai_set_settings,
            deskling_host::ai_has_key,
            deskling_host::ai_set_key,
            deskling_host::ai_history,
            deskling_host::ai_history_delete,
            deskling_host::ai_history_clear_round,
            deskling_host::ai_clear_history,
            deskling_host::ai_chat,
            deskling_host::ai_cancel,
            deskling_host::ai_test,
            deskling_host::ai_mutter,
            deskling_host::ai_models,
            deskling_host::ai_image,
            freellmapi::freellmapi_status,
            freellmapi::freellmapi_start,
            freellmapi::freellmapi_stop,
            freellmapi::freellmapi_open_console,
            todos::todos_get,
            todos::todos_save,
            environment::environment_get,
            environment::environment_get_city,
            environment::environment_set_city,
            stock::stock_search,
            system::system_stats,
            settings::settings_get,
            settings::settings_save,
            settings::settings_reset,
            settings::settings_window_focus,
            deskling_host::open_settings,
            deskling_host::open_history,
            deskling_host::history_selection,
            deskling_host::sync_pet_windows,
            voice::voice_status,
            voice::voice_start,
            voice::voice_stop,
            voice::voice_speak,
            voice::voice_voices,
            stt::stt_listen,
            foreground::foreground_get,
            pet_state::report_pet_state,
            pet_state::get_pet_states,
            pet_import::import_scan_folder,
            pet_import::import_pet,
            pet_import::imported_pets_list,
            pet_import::imported_pet_config,
            pet_manage::pet_overlay_info,
            pet_manage::pet_save_config,
            pet_manage::pet_add_actions,
            pet_manage::delete_imported_pet,
            pet_manage::pet_reset_overlay,
            runtime::runtime_status,
            bootstrap::bootstrap_status,
            bootstrap::bootstrap_start,
            bootstrap::bootstrap_cancel,
            bootstrap::bootstrap_enter,
            bootstrap::bootstrap_open,
            bootstrap::bootstrap_import,
            bootstrap::offline::bootstrap_preview,
            memory::memory_list,
            memory::memory_search,
            memory::memory_add,
            memory::memory_delete,
            memory::memory_clear,
        ])
        .build(tauri::generate_context!())
        .expect("error while running tauri application")
        .run(|app, event| {
            #[cfg(target_os = "macos")]
            if matches!(event, tauri::RunEvent::Reopen { .. }) {
                shell::restore(app);
            }
            if let tauri::RunEvent::Exit = event {
                deskling_host::shutdown(app);
            }
        });
}

mod ai;
mod api;
mod bootstrap;
mod deskling_host;
mod desktop;
mod environment;
mod export;
mod foreground;
mod freellmapi;
mod freelm;
mod hevc;
mod kingdee;
mod license;
mod license_keys;
mod memory;
mod office;
mod pending_requests;
mod pet_import;
mod pet_manage;
mod pet_state;
mod runtime;
mod settings;
mod shell;
mod stock;
mod store;
mod stt;
mod system;
mod team;
mod todos;
mod tools;
mod updates;
mod voice;

use tauri::Manager;

struct Db(Mutex<store::Store>);

fn with_db<T>(
    app: &tauri::AppHandle,
    body: impl FnOnce(&store::Store) -> Result<T, String>,
) -> Result<T, String> {
    let state = app
        .try_state::<Db>()
        .ok_or_else(|| "数据库还没准备好".to_string())?;
    let guard = state.0.lock().map_err(|err| err.to_string())?;
    body(&guard)
}

#[tauri::command]
async fn db_get(
    window: tauri::WebviewWindow,
    app: tauri::AppHandle,
    namespace: String,
    key: String,
) -> Result<Option<String>, String> {
    require_business(&window, &app, Some(&namespace)).await?;
    with_db(&app, |store| store.get(&namespace, &key))
}

#[tauri::command]
async fn db_put(
    window: tauri::WebviewWindow,
    app: tauri::AppHandle,
    namespace: String,
    key: String,
    value: String,
) -> Result<(), String> {
    require_business(&window, &app, Some(&namespace)).await?;
    with_db(&app, |store| store.put(&namespace, &key, &value))
}

#[tauri::command]
async fn db_delete(
    window: tauri::WebviewWindow,
    app: tauri::AppHandle,
    namespace: String,
    key: String,
) -> Result<(), String> {
    require_business(&window, &app, Some(&namespace)).await?;
    with_db(&app, |store| store.delete(&namespace, &key))
}

#[tauri::command]
async fn db_list(
    window: tauri::WebviewWindow,
    app: tauri::AppHandle,
    namespace: String,
) -> Result<Vec<(String, String)>, String> {
    require_business(&window, &app, Some(&namespace)).await?;
    with_db(&app, |store| store.namespace_entries(&namespace))
}

fn require_main(window: &tauri::WebviewWindow) -> Result<(), String> {
    if window.label() != "main" {
        return Err("仅主窗口可操作业务数据".into());
    }
    Ok(())
}

async fn require_business(
    window: &tauri::WebviewWindow,
    app: &tauri::AppHandle,
    namespace: Option<&str>,
) -> Result<(), String> {
    require_main(window)?;
    if namespace.is_some_and(|value| {
        value == license::LICENSE_NAMESPACE
            || value == desktop::NAMESPACE
            || value == kingdee::GUARD_NAMESPACE
            || value.is_empty()
    }) {
        return Err("该命名空间不开放".into());
    }
    let handle = app.clone();
    tauri::async_runtime::spawn_blocking(move || require_license(&handle))
        .await
        .map_err(|_| "无法检查授权".to_string())?
}

#[tauri::command]
async fn db_commit_records(
    window: tauri::WebviewWindow,
    app: tauri::AppHandle,
    changes: Vec<store::RecordChange>,
    checks: Vec<store::NamespaceCheck>,
) -> Result<bool, String> {
    require_business(&window, &app, None).await?;
    tauri::async_runtime::spawn_blocking(move || {
        with_db(&app, |store| store.commit_records(&changes, &checks))
    })
    .await
    .map_err(|_| "本机批量保存失败".to_owned())?
}

#[tauri::command]
async fn db_compare_exchange(
    window: tauri::WebviewWindow,
    app: tauri::AppHandle,
    namespace: String,
    key: String,
    expected: Option<String>,
    value: Option<String>,
) -> Result<bool, String> {
    require_business(&window, &app, Some(&namespace)).await?;
    with_db(&app, |store| {
        store.compare_exchange(&namespace, &key, expected.as_deref(), value.as_deref())
    })
}

fn app_license_path(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(|err| err.to_string())?;
    Ok(dir.join("license.lic"))
}

fn require_license(app: &tauri::AppHandle) -> Result<(), String> {
    let machine_id = license::machine_id().map_err(|err| err.to_string())?;
    let text = current_license(app)?.ok_or_else(|| license::LicenseError::Missing.to_string())?;
    license::validate_license(&text, &machine_id, trusted_today(app)?)
        .map(|_| ())
        .map_err(|err| err.to_string())
}

/// The date license checks use, taken from NTP. A reading stays trusted for six
/// hours so brief outages still work; past that it is refreshed. With no
/// reading at all the check fails rather than trusting the system clock.
fn trusted_today(app: &tauri::AppHandle) -> Result<NaiveDate, String> {
    use std::time::{Duration, Instant};
    static LAST_FAILURE: Mutex<Option<Instant>> = Mutex::new(None);
    let mut last_failure = LAST_FAILURE.lock().map_err(|_| "校时服务不可用")?;
    let cached = cached_network_time(app);
    if cached.is_some_and(|(fetched_at, _)| network_time_is_fresh(fetched_at)) {
        return Ok(license::effective_today(cached));
    }
    if last_failure.is_some_and(|t| t.elapsed() < Duration::from_secs(2)) {
        return Err(license::LicenseError::Offline.to_string());
    }
    if let Some(fetched_at) = license::fetch_network_time() {
        *last_failure = None;
        let fetched_on = fetched_at.date_naive();
        store_network_time(app, fetched_at, fetched_on)?;
        return Ok(license::effective_today(Some((fetched_at, fetched_on))));
    }
    *last_failure = Some(Instant::now());
    Err(license::LicenseError::Offline.to_string())
}

const TIME_NAMESPACE: &str = "license";
const TIME_FETCHED_AT: &str = "networkTimeAt";
const TIME_FETCHED_ON: &str = "networkTimeDate";
const IMPORT_ATTEMPTS_KEY: &str = "importAttempts";

/// A cached network time is reusable while the local clock says it was fetched
/// within the last six hours and not in the future.
fn network_time_is_fresh(fetched_at: chrono::DateTime<chrono::Utc>) -> bool {
    let age = Local::now().naive_utc() - fetched_at.naive_utc();
    age >= chrono::TimeDelta::zero() && age <= chrono::TimeDelta::seconds(6 * 60 * 60)
}

fn cached_network_time(
    app: &tauri::AppHandle,
) -> Option<(chrono::DateTime<chrono::Utc>, NaiveDate)> {
    let at = with_db(app, |store| store.get(TIME_NAMESPACE, TIME_FETCHED_AT)).ok()??;
    let on = with_db(app, |store| store.get(TIME_NAMESPACE, TIME_FETCHED_ON)).ok()??;
    let fetched_at = chrono::DateTime::parse_from_rfc3339(&at).ok()?.to_utc();
    let fetched_on = NaiveDate::parse_from_str(&on, "%Y-%m-%d").ok()?;
    Some((fetched_at, fetched_on))
}

fn store_network_time(
    app: &tauri::AppHandle,
    fetched_at: chrono::DateTime<chrono::Utc>,
    fetched_on: NaiveDate,
) -> Result<(), String> {
    let at = fetched_at.to_rfc3339();
    let on = fetched_on.format("%Y-%m-%d").to_string();
    with_db(app, |store| {
        store.save_time(
            TIME_NAMESPACE,
            (TIME_FETCHED_AT, &at),
            (TIME_FETCHED_ON, &on),
        )
    })
    .map_err(|err| format!("校时记录写入失败：{err}"))
}

fn current_license(app: &tauri::AppHandle) -> Result<Option<String>, String> {
    let stored = with_db(app, |store| {
        store.get(license::LICENSE_NAMESPACE, license::LICENSE_KEY)
    })?;
    if stored.is_some() {
        return Ok(stored);
    }
    let path = app_license_path(app)?;
    let legacy = std::fs::read_to_string(&path).ok();
    if let Some(text) = legacy.as_deref() {
        with_db(app, |store| {
            store.put(
                license::LICENSE_NAMESPACE,
                license::LICENSE_KEY,
                text.trim(),
            )
        })?;
        std::fs::remove_file(&path).ok();
    }
    Ok(legacy)
}

#[tauri::command]
fn get_machine_id(window: tauri::WebviewWindow) -> Result<String, String> {
    require_main(&window)?;
    license::machine_id().map_err(|err| err.to_string())
}

#[tauri::command]
async fn get_license_status(
    window: tauri::WebviewWindow,
    app: tauri::AppHandle,
) -> Result<license::LicenseStatus, String> {
    require_main(&window)?;
    tauri::async_runtime::spawn_blocking(move || license_status(app))
        .await
        .map_err(|_| "授权检查失败".to_string())?
}
fn license_status(app: tauri::AppHandle) -> Result<license::LicenseStatus, String> {
    let machine_id = license::machine_id().map_err(|err| err.to_string())?;
    let text = current_license(&app)?;
    let key = license::verifying_key().map_err(|err| err.to_string())?;
    Ok(license::status_from_text(
        text.as_deref(),
        &machine_id,
        if text.is_some() {
            trusted_today(&app)?
        } else {
            license::today()
        },
        &key,
    ))
}

#[tauri::command]
async fn import_license(
    window: tauri::WebviewWindow,
    app: tauri::AppHandle,
    content: String,
) -> Result<license::LicenseStatus, String> {
    require_main(&window)?;
    tauri::async_runtime::spawn_blocking(move || import_checked(app, content))
        .await
        .map_err(|_| "授权导入失败".to_string())?
}
fn import_checked(
    app: tauri::AppHandle,
    content: String,
) -> Result<license::LicenseStatus, String> {
    let machine_id = license::machine_id().map_err(|err| err.to_string())?;
    static IMPORT: Mutex<()> = Mutex::new(());
    let _guard = IMPORT.lock().map_err(|_| "授权操作失败")?;
    let today = trusted_today(&app)?;
    let attempts = import_attempts(&app)?;
    if license::attempts_for_today(attempts.as_deref(), today) >= license::IMPORT_ATTEMPT_LIMIT {
        return Err(license::LicenseError::Locked.to_string());
    }
    if let Err(err) = license::validate_license(&content, &machine_id, today) {
        let (_, stored) = license::record_attempt(attempts.as_deref(), today);
        let _ = with_db(&app, |store| {
            store.put(license::LICENSE_NAMESPACE, IMPORT_ATTEMPTS_KEY, &stored)
        });
        return Err(err.to_string());
    }
    let _ = with_db(&app, |store| {
        store.delete(license::LICENSE_NAMESPACE, IMPORT_ATTEMPTS_KEY)
    });
    let text = content.trim().to_string();
    with_db(&app, |store| {
        store.put(license::LICENSE_NAMESPACE, license::LICENSE_KEY, &text)
    })?;
    let key = license::verifying_key().map_err(|err| err.to_string())?;
    Ok(license::status_from_text(
        Some(&text),
        &machine_id,
        today,
        &key,
    ))
}

fn import_attempts(app: &tauri::AppHandle) -> Result<Option<String>, String> {
    with_db(app, |store| {
        store.get(license::LICENSE_NAMESPACE, IMPORT_ATTEMPTS_KEY)
    })
}

#[tauri::command]
fn issue_license(
    window: tauri::WebviewWindow,
    password: String,
    machine_id: String,
) -> Result<String, String> {
    require_main(&window)?;
    license::issue_license_text(&password, &machine_id, license::today())
        .map_err(|err| err.to_string())
}
