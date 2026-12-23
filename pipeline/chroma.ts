/**
 * 第 2 步：绿幕抠像。按 HSV 色相判定背景，输出带 alpha 的 VP9 WebM。
 * 只认绿色方向：蓝/白/红等颜色不会被误抠；色相边界留 6 度渐变。
 * 解码 → rgb24 帧 → TS 逐像素算 alpha → rgba 帧 → libvpx-vp9(yuva420p)。
 * @module chroma
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { basename, join } from 'node:path';
import { CHROMA, CRF, stepDirs } from './config';
import { exitCodeOf, ffmpegPath, isFreshOutput, probeVideo } from './ffmpeg';
import { readFrames, writeFrame } from './frames';

const LO = CHROMA.hueMin - CHROMA.feather;
const HI = CHROMA.hueMax + CHROMA.feather;

function clamp01(value: number): number {
  return value < 0 ? 0 : Math.min(value, 1);
}

/**
 * 单像素的 alpha：绿色色相内且足够饱和/明亮 → 透明（边界渐变），其余不透明。
 *
 * @param r - 红 0–255。
 * @param g - 绿 0–255。
 * @param b - 蓝 0–255。
 * @returns 0–255 的 alpha。
 */
export function alphaOf(r: number, g: number, b: number): number {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const mx = rn > gn ? Math.max(rn, bn) : Math.max(gn, bn);
  if (mx < CHROMA.valMin) return 255;
  const mn = rn < gn ? Math.min(rn, bn) : Math.min(gn, bn);
  const delta = mx - mn;
  if (delta / mx < CHROMA.satMin) return 255;
  let hue: number;
  if (mx === rn) hue = 60 * (((gn - bn) / delta) % 6);
  else if (mx === gn) hue = 60 * ((bn - rn) / delta + 2);
  else hue = 60 * ((rn - gn) / delta + 4);
  if (hue < 0) hue += 360;
  if (hue < LO || hue > HI) return 255;
  const inHue =
    clamp01((hue - LO) / CHROMA.feather) * clamp01((HI - hue) / CHROMA.feather);
  return Math.round((1 - inHue) * 255);
}

/** 单个视频的抠像结果。 */
export interface ChromaResult {
  file: string;
  frames: number;
  skipped: boolean;
}

/**
 * 抠一个视频。
 *
 * @param src - 绿幕源视频。
 * @param dst - 目标透明 webm。
 * @param force - 为 true 时忽略已有产物。
 */
async function chromaOne(
  src: string,
  dst: string,
  force: boolean,
): Promise<ChromaResult> {
  const file = basename(src);
  if (!force && isFreshOutput(dst, src, 5_000)) {
    return { file, frames: 0, skipped: true };
  }
  const info = probeVideo(src);
  if (info.width % 2 !== 0 || info.height % 2 !== 0) {
    throw new Error(
      `${file} 宽高必须是偶数（当前 ${info.width}x${info.height}）`,
    );
  }
  const frameSize = info.width * info.height * 3;
  const size = `${info.width}x${info.height}`;

  const decoder = spawn(
    ffmpegPath(),
    [
      '-v',
      'error',
      '-i',
      src,
      '-an',
      '-f',
      'rawvideo',
      '-pix_fmt',
      'rgb24',
      '-',
    ],
    { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] },
  );
  const encoder = spawn(
    ffmpegPath(),
    [
      '-y',
      '-v',
      'error',
      '-f',
      'rawvideo',
      '-pix_fmt',
      'rgba',
      '-s',
      size,
      '-r',
      String(info.fps),
      '-i',
      '-',
      '-c:v',
      'libvpx-vp9',
      '-pix_fmt',
      'yuva420p',
      '-crf',
      String(CRF.chroma),
      '-b:v',
      '0',
      '-auto-alt-ref',
      '0',
      '-deadline',
      'good',
      '-cpu-used',
      '4',
      '-an',
      dst,
    ],
    { windowsHide: true, stdio: ['pipe', 'ignore', 'pipe'] },
  );
  const decoderExit = exitCodeOf(decoder);
  const encoderExit = exitCodeOf(encoder);
  const spawnErrors: Error[] = [];
  decoder.on('error', (error) => spawnErrors.push(error));
  encoder.on('error', (error) => spawnErrors.push(error));
  // 编码进程提前退出时写 stdin 会 EPIPE；吞掉，最后用退出码统一报错。
  encoder.stdin.on('error', () => {});
  let decoderErr = '';
  let encoderErr = '';
  decoder.stderr?.setEncoding('utf8');
  decoder.stderr?.on('data', (chunk: string) => {
    decoderErr += chunk;
  });
  encoder.stderr?.setEncoding('utf8');
  encoder.stderr?.on('data', (chunk: string) => {
    encoderErr += chunk;
  });

  let frames = 0;
  try {
    for await (const rgb of readFrames(decoder.stdout, frameSize)) {
      const rgba = Buffer.allocUnsafe(info.width * info.height * 4);
      for (
        let pixel = 0, i = 0, o = 0;
        pixel < info.width * info.height;
        pixel += 1, i += 3, o += 4
      ) {
        const r = rgb[i] ?? 0;
        const g = rgb[i + 1] ?? 0;
        const b = rgb[i + 2] ?? 0;
        rgba[o] = r;
        rgba[o + 1] = g;
        rgba[o + 2] = b;
        rgba[o + 3] = alphaOf(r, g, b);
      }
      await writeFrame(encoder.stdin, rgba);
      frames += 1;
    }
  } finally {
    decoder.stdout.destroy();
    encoder.stdin.end();
  }

  const [decoderCode, encoderCode] = await Promise.all([
    decoderExit,
    encoderExit,
  ]);
  if (spawnErrors.length > 0) {
    rmSync(dst, { force: true });
    throw new Error(
      `${file} 的 ffmpeg 起不来：${spawnErrors[0]?.message ?? 'unknown'}（检查 FFMPEG_PATH 或 PATH）`,
    );
  }
  if (decoderCode !== 0 || encoderCode !== 0) {
    rmSync(dst, { force: true });
    throw new Error(
      `${file} 抠像失败（decode=${decoderCode}, encode=${encoderCode}）：` +
        `${decoderErr.trim().slice(-800)} ${encoderErr.trim().slice(-800)}`,
    );
  }
  if (frames === 0) {
    rmSync(dst, { force: true });
    throw new Error(`${file} 没有解码出任何帧`);
  }
  return { file, frames, skipped: false };
}

/**
 * 批量抠 stage02：source/*.mp4 → step02/*.webm。
 *
 * @param pack - 宠物包 id。
 * @param force - 为 true 时重做已有产物。
 */
export async function runChroma(pack: string, force: boolean): Promise<void> {
  const dirs = stepDirs(pack);
  mkdirSync(dirs.step02, { recursive: true });
  if (!existsSync(dirs.source)) {
    throw new Error(
      `源视频目录不存在：${dirs.source}（创建后把 *.mp4 放进去）`,
    );
  }
  const videos = readdirSync(dirs.source, { withFileTypes: true })
    .filter(
      (entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.mp4'),
    )
    .map((entry) => join(dirs.source, entry.name))
    .sort();
  if (videos.length === 0) {
    throw new Error(`没有找到绿幕源视频：把 *.mp4 放进 ${dirs.source}`);
  }
  let failed = 0;
  for (const [index, src] of videos.entries()) {
    const dst = join(dirs.step02, `${basename(src, '.mp4')}.webm`);
    try {
      const result = await chromaOne(src, dst, force);
      const status = result.skipped ? 'SKIP' : `${result.frames} 帧`;
      console.log(
        `[${index + 1}/${videos.length}] ${result.file} -> ${status}`,
      );
    } catch (error) {
      failed += 1;
      console.error(
        `[${index + 1}/${videos.length}] ${basename(src)} 失败：${(error as Error).message}`,
      );
    }
  }
  if (failed > 0) throw new Error(`${failed}/${videos.length} 个视频抠像失败`);
}
