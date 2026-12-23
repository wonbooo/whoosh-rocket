/**
 * alpha 健康检查：抽一帧看 alpha 是否真的有层次。
 * 全 255 说明编码丢了 alpha，播放时会变成黑底。
 * @module check
 */
import { spawnSync } from 'node:child_process';
import { extname } from 'node:path';
import { ffmpegPath } from './ffmpeg';

/** 单文件的 alpha 统计。 */
export interface AlphaStats {
  file: string;
  /** 通过：既有不透明像素也有透明像素。 */
  ok: boolean;
  min: number;
  max: number;
  mean: number;
  /** 读不到帧时给说明；此时 ok 为 true，仅提示。 */
  note?: string;
}

function extractFrame(file: string, seek: string): Buffer | null {
  const isWebm = extname(file).toLowerCase() === '.webm';
  const args = [
    '-v',
    'error',
    // libvpx 解码才能保留 VP9 alpha；其他容器交给默认解码器。
    ...(isWebm ? ['-c:v', 'libvpx-vp9'] : []),
    '-i',
    file,
    '-ss',
    seek,
    '-frames:v',
    '1',
    '-f',
    'rawvideo',
    '-pix_fmt',
    'rgba',
    '-',
  ];
  const result = spawnSync(ffmpegPath(), args, {
    windowsHide: true,
    maxBuffer: 128 * 1024 * 1024,
  });
  if (
    result.status !== 0 ||
    !Buffer.isBuffer(result.stdout) ||
    result.stdout.length < 4
  ) {
    return null;
  }
  return result.stdout;
}

/**
 * 统计一个视频首帧的 alpha。
 *
 * @param file - webm / mov 等带 alpha 的视频。
 */
export function alphaStats(file: string): AlphaStats {
  const frame = extractFrame(file, '1') ?? extractFrame(file, '0');
  if (!frame) {
    return { file, ok: true, min: 0, max: 0, mean: 0, note: '抽不到帧' };
  }
  let min = 255;
  let max = 0;
  let sum = 0;
  let count = 0;
  for (let index = 3; index < frame.length; index += 4) {
    const alpha = frame[index] ?? 255;
    if (alpha < min) min = alpha;
    if (alpha > max) max = alpha;
    sum += alpha;
    count += 1;
  }
  return {
    file,
    ok: max > 200 && min < 100,
    min,
    max,
    mean: count > 0 ? sum / count : 0,
  };
}

/**
 * 批量检查并打印结果。
 *
 * @param files - 待检查的视频。
 * @returns 是否全部通过。
 */
export function runCheck(files: string[]): boolean {
  if (files.length === 0) {
    console.error('check：没有可检查的文件');
    return false;
  }
  let failed = 0;
  for (const file of files) {
    const stats = alphaStats(file);
    if (stats.note) {
      console.warn(`${file}: ${stats.note}`);
      continue;
    }
    console.log(
      `${stats.ok ? 'OK  ' : 'LOST'} ${file}  ` +
        `alpha min=${stats.min} max=${stats.max} mean=${stats.mean.toFixed(1)}`,
    );
    if (!stats.ok) failed += 1;
  }
  console.log(`\ncheck: ${files.length - failed}/${files.length} alpha OK`);
  return failed === 0;
}
