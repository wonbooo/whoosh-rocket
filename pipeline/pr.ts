/**
 * 手工抠像导入：pr/*.mov → step02/*.webm。
 * 自动抠像对含第三方物品或复杂边缘的动作容易残边，可在 PR 里手工抠好导出带 alpha 的 mov，
 * 用本步覆盖同名自动结果；后续 normalize / encode 不变。
 * @module pr
 */
import { existsSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { basename, extname, join } from 'node:path';
import { CRF, stepDirs, vp9Args } from './config';
import { isFreshOutput, probeVideo, runFfmpeg } from './ffmpeg';

/** 简单判断像素格式是否带 alpha（yuva420p / rgba / bgra / argb …）。 */
function hasAlpha(pixFmt: string): boolean {
  return /^(yuva|gbrap|rgba|bgra|argb|abgr|ya|ayuv)/i.test(pixFmt);
}

/**
 * 批量导入：pr/*.mov → step02/*.webm。
 *
 * @param pack - 宠物包 id。
 * @param force - 为 true 时覆盖已有产物。
 */
export async function runPr(pack: string, force: boolean): Promise<void> {
  const dirs = stepDirs(pack);
  mkdirSync(dirs.step02, { recursive: true });
  if (!existsSync(dirs.pr)) {
    throw new Error(
      `PR 素材目录不存在：${dirs.pr}（创建后把带 alpha 的 *.mov 放进去）`,
    );
  }
  const videos = readdirSync(dirs.pr, { withFileTypes: true })
    .filter(
      (entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.mov'),
    )
    .map((entry) => join(dirs.pr, entry.name))
    .sort();
  if (videos.length === 0) {
    throw new Error(`没有找到手工抠像素材：把 *.mov 放进 ${dirs.pr}`);
  }

  let failed = 0;
  for (const [index, src] of videos.entries()) {
    const file = basename(src);
    const dst = join(dirs.step02, `${basename(src, extname(src))}.webm`);
    try {
      if (!force && isFreshOutput(dst, src, 5_000)) {
        console.log(`[${index + 1}/${videos.length}] SKIP ${file}`);
        continue;
      }
      const info = probeVideo(src);
      if (!hasAlpha(info.pixFmt)) {
        throw new Error(
          `  ! ${file} 的像素格式 ${info.pixFmt} 可能不带 alpha，输出会是不透明的`,
        );
      }
      await runFfmpeg(
        [
          '-y',
          '-v',
          'error',
          '-i',
          src,
          ...vp9Args(
            info.frames || Math.round(info.duration * info.fps) || 241,
            CRF.pr,
          ),
          dst,
        ],
        `导入 ${file}`,
      );
      console.log(
        `[${index + 1}/${videos.length}] ${file}  ` +
          `${(statSync(src).size / 1e6).toFixed(1)}MB -> ${(statSync(dst).size / 1e6).toFixed(1)}MB`,
      );
    } catch (error) {
      failed += 1;
      console.error(
        `[${index + 1}/${videos.length}] ${file} 失败：${(error as Error).message}`,
      );
    }
  }
  if (failed > 0) throw new Error(`${failed}/${videos.length} 个 mov 导入失败`);
}
