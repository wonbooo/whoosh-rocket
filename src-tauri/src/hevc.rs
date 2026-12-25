//! macOS 的 WKWebView 不支持 VP9-alpha WebM：透明区域会被解码成黑底。
//! 这里把已经下载的 WebM 逐帧解码成 BGRA，再用随安装包的 Swift 编码器
//! （AVFoundation `hevcWithAlpha`）写成 HEVC-with-Alpha `.mov`。
//!
//! 播放端仍然使用原来的 `<video>` / A-B 双缓冲，只是 macOS 上换一个目录
//! 和扩展名，不改变动画逻辑。

use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};

use serde::Deserialize;
use tauri::AppHandle;

use crate::runtime;

/// 和 `anim/` 并排的 HEVC 动画目录。
pub const MOV_DIR: &str = "anim-mac";

#[derive(Deserialize)]
struct Probe {
    #[serde(default)]
    streams: Vec<Stream>,
}

#[derive(Deserialize)]
struct Stream {
    #[serde(default)]
    width: u32,
    #[serde(default)]
    height: u32,
    #[serde(default)]
    avg_frame_rate: String,
    #[serde(default)]
    r_frame_rate: String,
}

fn parse_rate(raw: &str) -> Option<f64> {
    let (numerator, denominator) = raw.split_once('/')?;
    let numerator: f64 = numerator.trim().parse().ok()?;
    let denominator: f64 = denominator.trim().parse().ok()?;
    if !numerator.is_finite() || !denominator.is_finite() || numerator <= 0.0 || denominator <= 0.0
    {
        return None;
    }
    Some(numerator / denominator)
}

/// 读取宽高和帧率；编码器只接受整数帧率，四舍五入到 1–60。
fn probe(ffprobe: &Path, source: &Path) -> Result<(u32, u32, u32), String> {
    let output = Command::new(ffprobe)
        .args([
            "-v",
            "error",
            "-select_streams",
            "v:0",
            "-show_entries",
            "stream=width,height,avg_frame_rate,r_frame_rate",
            "-of",
            "json",
        ])
        .arg(source)
        .output()
        .map_err(|error| format!("启动 ffprobe 失败：{error}"))?;
    if !output.status.success() {
        return Err(format!(
            "ffprobe 读取 {} 失败：{}",
            source.display(),
            String::from_utf8_lossy(&output.stderr).trim()
        ));
    }
    let probe: Probe = serde_json::from_slice(&output.stdout)
        .map_err(|error| format!("解析 ffprobe 输出失败：{error}"))?;
    let stream = probe.streams.into_iter().next().ok_or("视频里没有画面流")?;
    if stream.width == 0 || stream.height == 0 {
        return Err("视频宽高为 0".into());
    }
    let rate = parse_rate(&stream.avg_frame_rate)
        .or_else(|| parse_rate(&stream.r_frame_rate))
        .unwrap_or(24.0);
    let fps = rate.round().clamp(1.0, 60.0) as u32;
    Ok((stream.width, stream.height, fps))
}

fn is_webm(path: &Path) -> bool {
    path.extension()
        .is_some_and(|extension| extension.eq_ignore_ascii_case("webm"))
}

fn stem(path: &Path) -> String {
    path.file_stem()
        .map(|value| value.to_string_lossy().to_string())
        .unwrap_or_default()
}

/// 已有的 mov 比 webm 新时才跳过，素材包更新后会重新转换。
fn fresh(target: &Path, source: &Path) -> bool {
    let (Ok(target_meta), Ok(source_meta)) = (fs::metadata(target), fs::metadata(source)) else {
        return false;
    };
    if !target_meta.is_file() || target_meta.len() == 0 {
        return false;
    }
    match (target_meta.modified(), source_meta.modified()) {
        (Ok(target_time), Ok(source_time)) => target_time >= source_time,
        _ => true,
    }
}

/// ffmpeg 解码 → Swift 编码器。两边的 stderr 都要消费，避免管道堵死。
fn encode_one(
    ffmpeg: &Path,
    helper: &Path,
    source: &Path,
    target: &Path,
    width: u32,
    height: u32,
    fps: u32,
) -> Result<(), String> {
    let temp = target.with_extension("tmp.mov");
    let _ = fs::remove_file(&temp);

    let mut decoder = Command::new(ffmpeg);
    decoder
        .args([
            "-hide_banner",
            "-loglevel",
            "error",
            "-c:v",
            "libvpx-vp9",
            "-i",
        ])
        .arg(source)
        .args(["-an", "-f", "rawvideo", "-pix_fmt", "bgra", "pipe:1"])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let mut decoder_child = decoder
        .spawn()
        .map_err(|error| format!("启动 ffmpeg 失败：{error}"))?;
    let Some(decoder_stdout) = decoder_child.stdout.take() else {
        let _ = decoder_child.kill();
        return Err("ffmpeg 没有标准输出".into());
    };
    let decoder_stderr = decoder_child.stderr.take().map(|mut stream| {
        std::thread::spawn(move || {
            use std::io::Read;
            let mut buffer = Vec::new();
            let _ = stream.read_to_end(&mut buffer);
            String::from_utf8_lossy(&buffer).to_string()
        })
    });

    let mut encoder = Command::new(helper);
    encoder
        .arg(&temp)
        .arg(width.to_string())
        .arg(height.to_string())
        .arg(fps.to_string())
        .stdin(Stdio::from(decoder_stdout))
        .stdout(Stdio::null())
        .stderr(Stdio::piped());
    let encoder_child = match encoder.spawn() {
        Ok(child) => child,
        Err(error) => {
            let _ = decoder_child.kill();
            let _ = decoder_child.wait();
            return Err(format!("启动 HEVC 编码器失败：{error}"));
        }
    };

    let decoder_status = decoder_child
        .wait()
        .map_err(|error| format!("等待 ffmpeg 失败：{error}"))?;
    let encoder_output = encoder_child
        .wait_with_output()
        .map_err(|error| format!("等待 HEVC 编码器失败：{error}"))?;
    let decoder_error = decoder_stderr
        .and_then(|handle| handle.join().ok())
        .unwrap_or_default();

    if !decoder_status.success() || !encoder_output.status.success() {
        let _ = fs::remove_file(&temp);
        let message = if !encoder_output.status.success() {
            String::from_utf8_lossy(&encoder_output.stderr)
                .trim()
                .to_string()
        } else {
            decoder_error.trim().to_string()
        };
        let message: String = message.chars().take(500).collect();
        return Err(if message.is_empty() {
            "转换失败".to_string()
        } else {
            message
        });
    }

    if let Err(error) = fs::rename(&temp, target) {
        let _ = fs::remove_file(&temp);
        return Err(format!("写入 {} 失败：{error}", target.display()));
    }
    Ok(())
}

/// 把 `pack_dir/anim/*.webm` 转成 `pack_dir/anim-mac/*.mov`。
/// 已存在的 mov 会被跳过，所以取消或失败后可以直接重试。
pub fn convert_pack(
    app: &AppHandle,
    pack_dir: &Path,
    cancel: &AtomicBool,
    mut progress: impl FnMut(u64, u64, &str),
) -> Result<(), String> {
    let anim = pack_dir.join("anim");
    let mov_dir = pack_dir.join(MOV_DIR);
    let mut sources: Vec<PathBuf> = fs::read_dir(&anim)
        .map_err(|error| format!("读取 {} 失败：{error}", anim.display()))?
        .flatten()
        .map(|entry| entry.path())
        .filter(|path| is_webm(path))
        .collect();
    sources.sort();
    if sources.is_empty() {
        return Err("没有可转换的 WebM 动画".into());
    }

    let helper = runtime::hevc_helper(app)
        .ok_or("找不到 HEVC 编码器，请重新安装 Deskling（安装包资源不完整）")?;
    let ffmpeg = runtime::ffmpeg_binary(app)
        .or_else(runtime::system_ffmpeg)
        .ok_or("找不到 ffmpeg，无法转换透明动画")?;
    let ffprobe = runtime::ffprobe_binary(app)
        .or_else(runtime::system_ffprobe)
        .ok_or("找不到 ffprobe，无法转换透明动画")?;
    fs::create_dir_all(&mov_dir)
        .map_err(|error| format!("创建 {} 失败：{error}", mov_dir.display()))?;

    let total = sources.len() as u64;
    for (index, source) in sources.iter().enumerate() {
        if cancel.load(Ordering::SeqCst) {
            return Err("已取消".into());
        }
        let target = mov_dir.join(format!("{}.mov", stem(source)));
        if fresh(&target, source) {
            progress(index as u64 + 1, total, "已就绪");
            continue;
        }
        let (width, height, fps) = probe(&ffprobe, source)?;
        progress(index as u64, total, &format!("正在转换 {}", stem(source)));
        encode_one(&ffmpeg, &helper, source, &target, width, height, fps)?;
        progress(index as u64 + 1, total, "已转换");
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::parse_rate;

    #[test]
    fn parses_frame_rates() {
        assert_eq!(parse_rate("24/1"), Some(24.0));
        assert_eq!(
            parse_rate("30000/1001").map(|value| value.round()),
            Some(30.0)
        );
        assert_eq!(parse_rate("0/1"), None);
        assert_eq!(parse_rate("nope"), None);
    }
}
