/** RGB 绿幕逐帧恢复前景和透明度，直接编码为 VP9 Alpha。 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { basename, extname, join } from 'node:path';
import { CRF, stepDirs, vp9Args } from './config';
import { exitCodeOf, ffmpegPath, isFreshOutput, probeVideo } from './ffmpeg';
import { readFrames, writeFrame } from './frames';
import { createKeyer } from './matte';

export { alphaOf } from './matte';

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
export async function chromaOne(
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
      '-xerror',
      '-threads',
      '2',
      '-i',
      src,
      '-map',
      '0:v:0',
      '-an',
      '-threads',
      '1',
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
      'yuva420p',
      '-s',
      size,
      '-r',
      String(info.fps),
      '-i',
      '-',
      ...vp9Args(
        info.frames || Math.round(info.duration * info.fps) || 241,
        CRF.chroma,
      ),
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

  const key = createKeyer(info.width, info.height);
  let frames = 0;
  let streamError: unknown;
  try {
    for await (const rgb of readFrames(decoder.stdout, frameSize)) {
      await writeFrame(encoder.stdin, key(rgb));
      frames += 1;
    }
  } catch (error) {
    streamError = error;
    decoder.kill();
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
  if (streamError || !frames || (info.frames && info.frames !== frames)) {
    rmSync(dst, { force: true });
    throw streamError || new Error(`${file} 解码帧数异常 ${frames}`);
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
    const dst = join(dirs.step02, `${basename(src, extname(src))}.webm`);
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
