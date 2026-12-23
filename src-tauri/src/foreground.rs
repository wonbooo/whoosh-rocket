//! 前台应用感知：只读当前前台窗口的进程名/标题，用来做本地反应。
//! 不上传、不落盘；只有设置里打开「感知前台应用」时前端才会轮询。

use serde::Serialize;

#[derive(Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ForegroundInfo {
    pub process: String,
    pub title: String,
    pub pid: u32,
}

#[tauri::command]
pub fn foreground_get() -> ForegroundInfo {
    #[cfg(windows)]
    {
        windows_foreground()
    }
    #[cfg(not(windows))]
    {
        ForegroundInfo::default()
    }
}

#[cfg(windows)]
fn windows_foreground() -> ForegroundInfo {
    use windows::core::PWSTR;
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::Threading::{
        OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32,
        PROCESS_QUERY_LIMITED_INFORMATION,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        GetForegroundWindow, GetWindowTextW, GetWindowThreadProcessId,
    };

    let mut info = ForegroundInfo::default();
    unsafe {
        let hwnd = GetForegroundWindow();
        if hwnd.0.is_null() {
            return info;
        }
        let mut pid = 0u32;
        GetWindowThreadProcessId(hwnd, Some(&mut pid));
        info.pid = pid;

        let mut title_buf = [0u16; 512];
        let title_len = GetWindowTextW(hwnd, &mut title_buf);
        if title_len > 0 {
            let len = (title_len as usize).min(title_buf.len());
            info.title = String::from_utf16_lossy(&title_buf[..len])
                .trim()
                .chars()
                .take(300)
                .collect();
        }

        if pid > 0 {
            if let Ok(handle) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) {
                let mut path_buf = [0u16; 1024];
                let mut size = path_buf.len() as u32;
                if QueryFullProcessImageNameW(
                    handle,
                    PROCESS_NAME_WIN32,
                    PWSTR(path_buf.as_mut_ptr()),
                    &mut size,
                )
                .is_ok()
                {
                    let path = String::from_utf16_lossy(&path_buf[..size as usize]);
                    let base = path
                        .rsplit(['\\', '/'])
                        .next()
                        .unwrap_or(path.as_str())
                        .trim_end_matches(".exe")
                        .trim_end_matches(".EXE")
                        .to_string();
                    info.process = base;
                }
                let _ = CloseHandle(handle);
            }
        }
    }
    info
}
