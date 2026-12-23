/**
 * 第 4 步：转码。把归一化母版压成 640×360 的 VP9-alpha 播放变体。
 * 默认同时复制进 public/pets/<pack>/anim/，并用 check 抽帧确认 alpha 没丢。
 * @module encode
 */
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  statSync,
} from 'node:fs';
import { basename, join } from 'node:path';
import { alphaStats } from './check';
import { CRF, PLAY_H, PLAY_W, packAnimDir, stepDirs } from './config';
import { isFreshOutput, probeVideo, runFfmpeg } from './ffmpeg';

/** encode 的选项。 */
export interface EncodeOptions {
  /** 忽略已有产物。 */
  force: boolean;
  /** 转码后复制进宠物包（默认 true）。 */
  install: boolean;
}

/**
 * 批量转码：step03/*.webm → step04/*.webm（可选安装到宠物包）。
 *
 * @param pack - 宠物包 id。
 * @param options - force / install。
 */
export async function runEncode(
  pack: string,
  options: EncodeOptions,
): Promise<void> {
  const dirs = stepDirs(pack);
  mkdirSync(dirs.step04, { recursive: true });
  if (!existsSync(dirs.step03)) {
    throw new Error(`归一化目录不存在：${dirs.step03}（先跑 normalize）`);
  }
  const videos = readdirSync(dirs.step03, { withFileTypes: true })
    .filter(
      (entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.webm'),
    )
    .map((entry) => join(dirs.step03, entry.name))
    .sort();
  if (videos.length === 0) {
    throw new Error(
      `没有找到归一化母版：先跑 normalize，或把 webm 放进 ${dirs.step03}`,
    );
  }

  const installDir = packAnimDir(pack);
  if (options.install) mkdirSync(installDir, { recursive: true });

  let sourceTotal = 0;
  let outputTotal = 0;
  let lost = 0;
  for (const [index, src] of videos.entries()) {
    const file = basename(src);
    const dst = join(dirs.step04, file);
    sourceTotal += statSync(src).size;
    if (!options.force && isFreshOutput(dst, src, 5_000)) {
      outputTotal += statSync(dst).size;
      console.log(`[${index + 1}/${videos.length}] SKIP ${file}`);
    } else {
      const info = probeVideo(src);
      await runFfmpeg(
        [
          '-y',
          '-v',
          'error',
          // 与 normalize 一致：避免旧版 ffmpeg 多线程缩放带 alpha 时错行。
          '-filter_threads',
          '1',
          '-c:v',
          'libvpx-vp9',
          '-i',
          src,
          '-vf',
          `scale=${PLAY_W}:${PLAY_H},format=yuva420p`,
          '-c:v',
          'libvpx-vp9',
          '-crf',
          String(CRF.play),
          '-b:v',
          '0',
          '-row-mt',
          '1',
          '-r',
          String(info.fps),
          '-an',
          dst,
        ],
        `转码 ${file}`,
      );
      const outSize = statSync(dst).size;
      outputTotal += outSize;
      console.log(
        `[${index + 1}/${videos.length}] ${file}  ` +
          `${(statSync(src).size / 1e6).toFixed(1)}MB -> ${(outSize / 1e6).toFixed(1)}MB`,
      );
    }

    const stats = alphaStats(dst);
    if (!stats.note && !stats.ok) {
      lost += 1;
      console.warn(
        `  ! ${file} 的 alpha 丢了（min=${stats.min} max=${stats.max}）`,
      );
    }
    if (options.install) copyFileSync(dst, join(installDir, file));
  }

  console.log('\n=== summary ===');
  console.log(`masters: ${videos.length}`);
  console.log(`source total: ${(sourceTotal / 1e6).toFixed(1)}MB`);
  console.log(`play total: ${(outputTotal / 1e6).toFixed(1)}MB`);
  if (options.install) console.log(`installed: ${installDir}`);
  if (lost > 0) throw new Error(`${lost} 个播放变体的 alpha 异常`);
}
