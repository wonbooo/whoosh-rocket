/** 静态机位。用全片前景并集约束缩放与位移，避免抬手、跳跃和粒子被截断。 */
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { basename, extname, join } from 'node:path';
import { type AlphaStats, alphaStats, type Box, requireQuality } from './check';
import { CANVAS_H, CANVAS_W, CRF, stepDirs, vp9Args } from './config';
import { isFreshOutput, runFfmpeg } from './ffmpeg';

function clampEven(value: number, min: number, max: number) {
  return Math.max(
    Math.ceil(min / 2) * 2,
    Math.min(Math.floor(max / 2) * 2, Math.round(value / 2) * 2),
  );
}

/** 目标站姿高 65%，脚底 85%，其余动作优先保全全片 10% 安全区域。 */
export function fitFrame(
  first: Box,
  last: Box,
  union: Box,
  width: number,
  height: number,
) {
  const standing = {
    height: (first.bottom - first.top + last.bottom - last.top) / 2,
    center_x: (first.left + first.right + last.left + last.right) / 4,
    max_y: (first.bottom + last.bottom) / 2,
  };
  const mx = Math.ceil(width / 10) + 4,
    my = Math.ceil(height / 10) + 4;
  const scale = Math.min(
    (0.65 * height) / standing.height,
    (width - 2 * mx - 4) / (union.right - union.left),
    (height - 2 * my - 4) / (union.bottom - union.top),
  );
  const left = clampEven(
    width / 2 - standing.center_x * scale,
    mx - union.left * scale,
    width - mx - union.right * scale,
  );
  const top = clampEven(
    0.85 * height - standing.max_y * scale,
    my - union.top * scale,
    height - my - union.bottom * scale,
  );
  return { scale, left, top, standing };
}

export async function fitVideo(
  src: string,
  dst: string,
  stats: AlphaStats,
  width: number,
  height: number,
  crf: number,
) {
  const { info, first, last, union, frames } = stats;
  const fit = fitFrame(first, last, union, width, height);
  // 只缩放包围盒附近。四周额外保留像素给柔边，避免小主体触发超大临时画布。
  const x = Math.max(0, 2 * Math.floor(union.left / 2) - 4);
  const y = Math.max(0, 2 * Math.floor(union.top / 2) - 4);
  const w = Math.min(info.width, 2 * Math.ceil(union.right / 2) + 4) - x;
  const h = Math.min(info.height, 2 * Math.ceil(union.bottom / 2) + 4) - y;
  const even = (n: number) => 2 * Math.round((n * fit.scale) / 2);
  const filter = [
    `color=black@0:s=${width}x${height}:r=${info.fps},format=yuva420p[bg]`,
    '[0:v]setpts=PTS-STARTPTS,crop=' +
      [w, h, x, y].join(':') +
      ':exact=1,scale=' +
      even(w) +
      ':' +
      even(h) +
      ':flags=lanczos,setsar=1,format=yuva420p[fg]',
    '[bg][fg]overlay=' +
      (fit.left + even(x)) +
      ':' +
      (fit.top + even(y)) +
      ':shortest=1,format=yuva420p[v]',
  ].join(';');
  await runFfmpeg(
    [
      '-y',
      '-v',
      'error',
      '-xerror',
      '-filter_complex_threads',
      '1',
      '-threads',
      '2',
      ...(extname(src).toLowerCase() === '.webm' ? ['-c:v', 'libvpx-vp9'] : []),
      '-i',
      src,
      '-filter_complex',
      filter,
      '-map',
      '[v]',
      '-frames:v',
      String(frames),
      ...vp9Args(frames, crf),
      dst,
    ],
    `归一化 ${basename(src)}`,
  );
  const result = await alphaStats(dst);
  requireQuality(result, stats.loop);
  if (
    result.frames !== frames ||
    result.info.width !== width ||
    result.info.height !== height
  )
    throw new Error('归一化输出的尺寸或帧数发生变化');
  return result;
}

export async function runNormalize(
  pack: string,
  force: boolean,
): Promise<void> {
  const dirs = stepDirs(pack);
  mkdirSync(dirs.step03, { recursive: true });
  const files = existsSync(dirs.step02)
    ? readdirSync(dirs.step02, { withFileTypes: true })
        .filter((f) => f.isFile() && f.name.toLowerCase().endsWith('.webm'))
        .map((f) => f.name)
        .sort()
    : [];
  if (!files.length) throw new Error(`没有找到透明视频 ${dirs.step02}`);
  const videos = [];
  for (const [index, file] of files.entries()) {
    const src = join(dirs.step02, file),
      dst = join(dirs.step03, file);
    const stats = await alphaStats(src);
    const fit = fitFrame(
      stats.first,
      stats.last,
      stats.union,
      CANVAS_W,
      CANVAS_H,
    );
    const { left, top, right, bottom } = stats.union;
    const keep =
      stats.safe &&
      stats.info.width === CANVAS_W &&
      stats.info.height === CANVAS_H;
    if (force || !isFreshOutput(dst, src, 5000)) {
      if (keep) copyFileSync(src, dst);
      else await fitVideo(src, dst, stats, CANVAS_W, CANVAS_H, CRF.normalize);
    } else requireQuality(await alphaStats(dst), stats.loop);
    videos.push({
      file,
      standing: fit.standing,
      content_union: { x1: left, y1: top, x2: right - 1, y2: bottom - 1 },
      scale: keep ? 1 : fit.scale,
    });
    console.log(
      `[${index + 1}/${files.length}] ${file} ${keep ? '原画' : '安全区适配'}`,
    );
  }
  writeFileSync(
    join(dirs.step03, 'params.json'),
    `${JSON.stringify(
      {
        canvas: `${CANVAS_W}x${CANVAS_H}`,
        target_height: CANVAS_H * 0.65,
        feet_y: CANVAS_H * 0.85,
        videos,
      },
      null,
      2,
    )}\n`,
    'utf8',
  );
}
