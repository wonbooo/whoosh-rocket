//! Optional Unix microphone input. This path is enabled only by a local model
//! selected by the operator. Device, executable and file names never come from IPC.
use super::{failure, SttResult};
use crate::runtime;
use std::{
    fs,
    os::unix::fs::PermissionsExt,
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Condvar, Mutex,
    },
    time::{Duration, Instant},
};
use tauri::AppHandle;

static RECORDING: Mutex<Option<(String, Arc<AtomicBool>)>> = Mutex::new(None);
static IDLE: Condvar = Condvar::new();

// The worker owns the slot until the child has exited and TempDir has removed
// the recording. Dropping the IPC future must not leave the slot occupied.
struct ActiveRecording;
impl Drop for ActiveRecording {
    fn drop(&mut self) {
        if let Ok(mut slot) = RECORDING.lock() {
            *slot = None;
            IDLE.notify_all();
        }
    }
}
pub(super) fn cancel(label: Option<&str>, shutting_down: bool) {
    let Ok(slot) = RECORDING.lock() else { return };
    let Some((owner, token)) = slot.as_ref() else {
        return;
    };
    if label.is_some_and(|name| name != owner) {
        return;
    }
    token.store(true, Ordering::Release);
    if shutting_down {
        drop(IDLE.wait_timeout_while(slot, Duration::from_millis(900), |active| active.is_some()));
    }
}
fn configured() -> Option<PathBuf> {
    std::env::var_os("WHOOSH_WHISPER_MODEL")
        .filter(|v| !v.is_empty())
        .map(PathBuf::from)
}
fn success(text: String) -> SttResult {
    SttResult {
        ok: true,
        text,
        ..Default::default()
    }
}
fn program(name: &str, env: &str) -> Option<PathBuf> {
    let path = std::env::var_os(env)
        .map(PathBuf::from)
        .or_else(|| runtime::system_tool(name))?;
    (path.is_absolute() && path.is_file()).then_some(path)
}

fn run(cmd: &mut Command, abort: &AtomicBool, limit: u64, detail: &str) -> Result<(), String> {
    let canceled = "本次语音输入已取消";
    if abort.load(Ordering::Acquire) {
        return Err(canceled.into());
    }
    let mut child = cmd
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .stdout(Stdio::null())
        .spawn()
        .map_err(|_| detail.to_owned())?;
    let deadline = Instant::now() + Duration::from_secs(limit);
    loop {
        if abort.load(Ordering::Acquire) || Instant::now() >= deadline {
            let _ = child.kill();
            let _ = child.wait();
            return Err(if abort.load(Ordering::Acquire) {
                canceled
            } else {
                "离线语音识别超时"
            }
            .into());
        }
        match child.try_wait() {
            Ok(Some(exit)) => {
                return if exit.success() {
                    Ok(())
                } else {
                    Err(detail.into())
                }
            }
            Ok(None) => std::thread::sleep(Duration::from_millis(70)),
            Err(_) => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(detail.into());
            }
        }
    }
}

fn transcribe(
    ffmpeg: &Path,
    cli: &Path,
    model: &Path,
    seconds: u64,
    abort: &AtomicBool,
) -> Result<String, String> {
    let temp = tempfile::Builder::new()
        .prefix("whoosh-speech-")
        .tempdir()
        .map_err(|_| "无法准备本机语音临时目录")?;
    fs::set_permissions(temp.path(), fs::Permissions::from_mode(0o700))
        .map_err(|_| "无法设置临时目录权限")?;
    let wave = temp.path().join("input.wav");
    let output = temp.path().join("words");
    #[cfg(target_os = "macos")]
    let (format, device) = ("avfoundation", "none:default");
    #[cfg(not(target_os = "macos"))]
    let (format, device) = ("pulse", "default");
    run(
        Command::new(ffmpeg)
            .args([
                "-nostdin",
                "-loglevel",
                "error",
                "-f",
                format,
                "-i",
                device,
                "-t",
                &seconds.to_string(),
                "-vn",
                "-ar",
                "16000",
                "-ac",
                "1",
                "-c:a",
                "pcm_s16le",
            ])
            .arg(&wave),
        abort,
        seconds + 8,
        "无法读取默认麦克风，请检查设备授权及 FFmpeg 音频输入支持",
    )?;
    let bytes = fs::metadata(&wave).map_err(|_| "未收到麦克风输入")?.len();
    if bytes <= 44 || bytes > 32_000 * (seconds + 2) {
        return Err("本次音频长度异常".into());
    }
    run(
        Command::new(cli)
            .arg("-m")
            .arg(model)
            .args(["-l", "zh", "-otxt", "-of"])
            .arg(&output)
            .arg("-f")
            .arg(wave),
        abort,
        90,
        "离线识别失败，请检查 whisper-cli 和多语言模型",
    )?;
    let caption = output.with_extension("txt");
    if fs::metadata(&caption)
        .map_err(|_| "离线识别未返回文字")?
        .len()
        > 32_768
    {
        return Err("识别结果过长".into());
    }
    let text = fs::read_to_string(caption).map_err(|_| "无法读取识别文字")?;
    let value = text.trim();
    if value.is_empty() {
        return Err("没有听到声音，请再试一次".into());
    }
    Ok(value.into())
}

pub async fn handle(
    app: AppHandle,
    label: String,
    seconds: Option<u64>,
    action: Option<String>,
) -> SttResult {
    match action.as_deref() {
        Some("status") => {
            return SttResult {
                ok: configured().is_some(),
                ..Default::default()
            }
        }
        Some("cancel") => {
            cancel(Some(&label), false);
            return success(String::new());
        }
        Some("local") => {}
        _ => return failure("本机未设置离线语音输入，请使用系统听写或配置本地模型".into()),
    }
    let Some(model) = configured().filter(|v| v.is_absolute() && v.is_file()) else {
        return failure("请将 WHOOSH_WHISPER_MODEL 指向本机多语言模型的绝对路径".into());
    };
    let Some(cli) = program("whisper-cli", "WHOOSH_WHISPER_CLI") else {
        return failure("未找到 whisper-cli，请检查本机安装位置".into());
    };
    let Some(ffmpeg) =
        program("ffmpeg", "DESKLING_FFMPEG").or_else(|| runtime::ffmpeg_binary(&app))
    else {
        return failure("请准备支持系统麦克风输入的 FFmpeg".into());
    };
    let token = Arc::new(AtomicBool::new(false));
    {
        let Ok(mut lock) = RECORDING.lock() else {
            return failure("本机语音状态异常".into());
        };
        if lock.is_some() {
            return failure("已有进行中的本机语音输入".into());
        }
        *lock = Some((label, Arc::clone(&token)));
    }
    let seconds = seconds.unwrap_or(8).clamp(2, 30);
    let active = ActiveRecording;
    let worker_token = Arc::clone(&token);
    let task = tauri::async_runtime::spawn_blocking(move || {
        let _active = active;
        transcribe(&ffmpeg, &cli, &model, seconds, &worker_token)
    })
    .await;
    if token.load(Ordering::Acquire) {
        return failure("本次语音输入已取消".into());
    }
    match task {
        Ok(Ok(text)) => success(text),
        Ok(Err(e)) => failure(e),
        Err(_) => failure("离线语音任务已中止".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn fake(dir: &Path, name: &str, script: &str) -> PathBuf {
        let p = dir.join(name);
        fs::write(&p, format!("#!/bin/sh\nset -eu\n{script}\n")).unwrap();
        fs::set_permissions(&p, fs::Permissions::from_mode(0o700)).unwrap();
        p
    }
    #[test]
    fn closing_voice_owner_interrupts_the_worker_and_removes_audio() {
        let t = tempfile::tempdir().unwrap();
        let a = fake(
            t.path(),
            "mock-listener",
            r#"for out in "$@";do :;done
head -c 520 /dev/zero > "$out"
printf '%s' "$out" > "$0.path"
exec sleep 30"#,
        );
        let started = t.path().join("mock-listener.path");
        let token = Arc::new(AtomicBool::new(false));
        *RECORDING.lock().unwrap() = Some(("pet".into(), token.clone()));
        let worker = token.clone();
        let thread = std::thread::spawn(move || {
            let _active = ActiveRecording;
            transcribe(&a, &a, &a, 3, &worker)
        });
        for _ in 0..250 {
            if fs::metadata(&started).is_ok_and(|m| m.len() > 0) {
                break;
            }
            std::thread::sleep(Duration::from_millis(10));
        }
        cancel(Some("pet-2"), false);
        assert!(!token.load(Ordering::Acquire));
        cancel(Some("pet"), true);
        assert!(RECORDING.lock().unwrap().is_none());
        assert!(thread.join().unwrap().unwrap_err().contains("取消"));
        let wave = fs::read_to_string(started).unwrap();
        assert!(!wave.is_empty() && !Path::new(&wave).exists());
    }
    #[test]
    fn offline_voice_uses_private_temp_and_fake_devices() {
        let t = tempfile::tempdir().unwrap();
        let a = fake(
            t.path(),
            "mock input",
            r#"for out in "$@";do :;done
printf '%s' "$out" > "$0.path"
head -c 520 /dev/zero > "$out""#,
        );
        let b = fake(
            t.path(),
            "mock writer",
            r#"test "$5" = "-otxt"
test -f "$9"
printf '虚构语音\n' > "$7.txt""#,
        );
        let ok = AtomicBool::new(false);
        assert_eq!(transcribe(&a, &b, &a, 2, &ok).unwrap(), "虚构语音");
        let file = fs::read_to_string(t.path().join("mock input.path")).unwrap();
        assert!(!Path::new(&file).exists());
        ok.store(true, Ordering::Release);
        assert!(transcribe(&a, &b, &a, 2, &ok).unwrap_err().contains("取消"));
    }
}
