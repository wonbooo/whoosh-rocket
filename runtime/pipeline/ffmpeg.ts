/**
 * ffmpeg / ffprobe 的定位、探测与一次性运行。
 * 二进制查找顺序：环境变量 → 应用内 .tools 下的 ffmpeg 目录 → 仓库根 .tools → PATH。
 * @module ffmpeg
 */
import { type ChildProcess, spawn, spawnSync } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { APP_ROOT } from './config';

/** 探测到的视频信息。 */
export interface VideoInfo {
  width: number;
  height: number;
  /** 平均帧率；解析失败时退回 24。 */
  fps: number;
  codec: string;
  pixFmt: string;
  duration: number;
}

const isWindows = process.platform === 'win32';

/** 在应用内或仓库根的 .tools 下找便携版 ffmpeg。 */
function localTool(name: 'ffmpeg' | 'ffprobe'): string | null {
  const roots = [
    join(APP_ROOT, '.tools'),
    join(APP_ROOT, '..', '..', '.tools'),
  ];
  for (const root of roots) {
    if (!existsSync(root)) continue;
    for (const entry of readdirSync(root, { withFileTypes: true })) {
      if (
        !entry.isDirectory() ||
        !entry.name.toLowerCase().startsWith('ffmpeg')
      )
        continue;
      const bin = join(
        root,
        entry.name,
        'bin',
        isWindows ? `${name}.exe` : name,
      );
      if (existsSync(bin)) return bin;
    }
  }
  return null;
}

export function ffmpegPath(): string {
  return process.env.FFMPEG_PATH || localTool('ffmpeg') || 'ffmpeg';
}

export function ffprobePath(): string {
  return process.env.FFPROBE_PATH || localTool('ffprobe') || 'ffprobe';
}

function parseRate(value: unknown): number {
  if (typeof value !== 'string' || value === '0/0') return 0;
  const [num, den] = value.split('/').map(Number);
  if (!num || !den) return 0;
  return num / den;
}

/** 读第一个视频流的尺寸、帧率、编码与像素格式。 */
export function probeVideo(file: string): VideoInfo {
  const result = spawnSync(
    ffprobePath(),
    [
      '-v',
      'error',
      '-select_streams',
      'v:0',
      '-show_streams',
      '-show_format',
      '-of',
      'json',
      file,
    ],
    { encoding: 'utf8', windowsHide: true, maxBuffer: 16 * 1024 * 1024 },
  );
  if (result.status !== 0) {
    throw new Error(
      `ffprobe 读不了 ${file}：${(result.stderr || '').trim().slice(-800)}`,
    );
  }
  const data = JSON.parse(result.stdout) as {
    streams?: Array<Record<string, unknown>>;
    format?: Record<string, unknown>;
  };
  const stream = data.streams?.[0];
  if (!stream) throw new Error(`${file} 里没有视频流`);
  const width = Number(stream.width);
  const height = Number(stream.height);
  const fps =
    parseRate(stream.avg_frame_rate) || parseRate(stream.r_frame_rate) || 24;
  if (!width || !height) throw new Error(`${file} 的尺寸不合法`);
  return {
    width,
    height,
    fps,
    codec: typeof stream.codec_name === 'string' ? stream.codec_name : '',
    pixFmt: typeof stream.pix_fmt === 'string' ? stream.pix_fmt : '',
    duration: Number(data.format?.duration ?? 0),
  };
}

/** 生成视频文件时统一附带的静默与句柄参数。 */
function baseSpawnOptions(): { windowsHide: boolean } {
  return { windowsHide: true };
}

/** 跑一次 ffmpeg，只关心退出码与 stderr（用于转码类步骤）。 */
export function runFfmpeg(args: string[], label: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(ffmpegPath(), args, {
      ...baseSpawnOptions(),
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    let stderr = '';
    child.stderr?.setEncoding('utf8');
    child.stderr?.on('data', (chunk: string) => {
      stderr += chunk;
      if (stderr.length > 64_000) stderr = stderr.slice(-32_000);
    });
    child.on('error', (error) =>
      reject(new Error(`${label} 起不来：${error.message}`)),
    );
    child.on('close', (code) => {
      if (code === 0) resolve();
      else
        reject(
          new Error(
            `${label} 失败（rc=${code}）：${stderr.trim().slice(-2000)}`,
          ),
        );
    });
  });
}

/** 跑一次 ffmpeg 并拿到完整 stderr（bbox 扫描用）。 */
export function captureFfmpegStderr(args: string[], label: string): string {
  const result = spawnSync(ffmpegPath(), args, {
    ...baseSpawnOptions(),
    encoding: 'utf8',
    maxBuffer: 128 * 1024 * 1024,
  });
  if (result.status !== 0) {
    throw new Error(
      `${label} 失败（rc=${result.status}）：${(result.stderr || '').trim().slice(-2000)}`,
    );
  }
  return result.stderr || '';
}

/** 跑一次 ffmpeg 并把 stdout 完整读成 Buffer（只用于少量帧）。 */
export function captureFfmpegRaw(args: string[], label: string): Buffer {
  const result = spawnSync(ffmpegPath(), args, {
    ...baseSpawnOptions(),
    maxBuffer: 512 * 1024 * 1024,
  });
  if (result.status !== 0) {
    const stderr = result.stderr
      ? Buffer.from(result.stderr).toString('utf8')
      : '';
    throw new Error(
      `${label} 失败（rc=${result.status}）：${stderr.trim().slice(-2000)}`,
    );
  }
  return Buffer.isBuffer(result.stdout) ? result.stdout : Buffer.alloc(0);
}

/** 断点续跑判定：输出存在、够大、不比源旧，且 ffprobe 能读出视频流。 */
export function isFreshOutput(
  dst: string,
  src: string,
  minSize: number,
): boolean {
  if (!existsSync(dst)) return false;
  const out = statSync(dst);
  if (out.size <= minSize || out.mtimeMs < statSync(src).mtimeMs) return false;
  const probe = spawnSync(
    ffprobePath(),
    [
      '-v',
      'error',
      '-show_entries',
      'stream=codec_name',
      '-of',
      'csv=p=0',
      dst,
    ],
    { encoding: 'utf8', windowsHide: true },
  );
  return probe.status === 0 && Boolean(probe.stdout.trim());
}

/** 取正在跑的子进程退出码（必须在 spawn 后立刻调用，避免漏掉 close）。 */
export function exitCodeOf(child: ChildProcess): Promise<number | null> {
  return new Promise((resolve) => child.on('close', (code) => resolve(code)));
}
