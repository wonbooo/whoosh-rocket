//! 桌宠语音输入。Windows 用系统听写，Unix 可选本地 FFmpeg 和 whisper-cli。

#[cfg(not(windows))]
mod local;
#[cfg(windows)]
use std::io::Read;
#[cfg(windows)]
use std::path::PathBuf;
#[cfg(windows)]
use std::process::{Command, Stdio};
#[cfg(windows)]
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::AppHandle;
#[cfg(windows)]
use tauri::Manager;

#[derive(Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct SttResult {
    pub ok: bool,
    pub text: String,
    pub error: String,
    pub confidence: f64,
}

#[cfg(windows)]
fn script_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dev = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../voice/stt.ps1");
    if dev.is_file() {
        return Ok(dev);
    }
    let resource = app
        .path()
        .resource_dir()
        .map_err(|e| format!("无法定位资源目录：{e}"))?
        .join("voice/stt.ps1");
    if resource.is_file() {
        return Ok(resource);
    }
    Err("找不到 voice/stt.ps1（语音输入未安装）".into())
}

fn failure(message: String) -> SttResult {
    SttResult {
        ok: false,
        text: String::new(),
        error: message,
        confidence: 0.0,
    }
}

pub fn cancel_local(_label: Option<&str>, _exiting: bool) {
    #[cfg(not(windows))]
    local::cancel(_label, _exiting);
}

#[tauri::command]
pub async fn stt_listen(
    app: AppHandle,
    window: tauri::WebviewWindow,
    seconds: Option<u64>,
    action: Option<String>,
) -> SttResult {
    #[cfg(not(windows))]
    {
        if action.as_deref() == Some("local") && !window.is_visible().unwrap_or(false) {
            return failure("请打开桌宠窗口后使用语音输入".into());
        }
        local::handle(app, window.label().to_owned(), seconds, action).await
    }
    #[cfg(windows)]
    {
        let _ = window;
        if action.is_some() {
            return SttResult::default();
        }
        let seconds = seconds.unwrap_or(8).clamp(2, 30);
        tauri::async_runtime::spawn_blocking(move || {
            let script = match script_path(&app) {
                Ok(path) => path,
                Err(error) => return failure(error),
            };
            let mut command = Command::new("powershell.exe");
            command
                .args([
                    "-NoProfile",
                    "-NonInteractive",
                    "-ExecutionPolicy",
                    "Bypass",
                    "-File",
                ])
                .arg(&script)
                .args(["-Seconds", &seconds.to_string()])
                .stdin(Stdio::null())
                .stdout(Stdio::piped())
                .stderr(Stdio::piped());
            #[cfg(windows)]
            {
                use std::os::windows::process::CommandExt;
                command.creation_flags(0x0800_0000);
            }
            let mut child = match command.spawn() {
                Ok(child) => child,
                Err(error) => return failure(format!("启动语音识别失败：{error}")),
            };
            // PowerShell 启动 + 8 秒聆听；多给一些余量。
            let deadline = std::time::Instant::now() + Duration::from_secs(seconds + 8);
            loop {
                match child.try_wait() {
                    Ok(Some(_)) => break,
                    Ok(None) => {
                        if std::time::Instant::now() >= deadline {
                            let _ = child.kill();
                            let _ = child.wait();
                            return failure("语音识别超时".into());
                        }
                        std::thread::sleep(Duration::from_millis(100));
                    }
                    Err(error) => {
                        let _ = child.kill();
                        return failure(format!("语音识别进程异常：{error}"));
                    }
                }
            }
            let mut stdout = String::new();
            if let Some(mut pipe) = child.stdout.take() {
                let _ = pipe.read_to_string(&mut stdout);
            }
            let mut stderr = String::new();
            if let Some(mut pipe) = child.stderr.take() {
                let _ = pipe.read_to_string(&mut stderr);
            }
            let stdout = stdout.trim().to_string();
            if stdout.is_empty() {
                let stderr = stderr.trim().to_string();
                return failure(if stderr.is_empty() {
                    "语音识别没有返回结果".into()
                } else {
                    stderr.chars().take(300).collect()
                });
            }
            match serde_json::from_str::<SttResult>(&stdout) {
                Ok(result) => result,
                Err(_) => failure(format!(
                    "语音识别结果无法解析：{}",
                    stdout.chars().take(200).collect::<String>()
                )),
            }
        })
        .await
        .unwrap_or_else(|error| failure(format!("语音识别任务失败：{error}")))
    }
}
