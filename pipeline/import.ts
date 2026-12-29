/** 宠物包和单个动作共用同一入口。只有整批验证完成才发布本次生成的文件。 */
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
} from 'node:fs';
import { basename, extname, join } from 'node:path';
import { alphaStats, requireQuality } from './check';
import { chromaOne } from './chroma';
import { CANVAS_H, CANVAS_W, CRF, PLAY_H, PLAY_W } from './config';
import { fitVideo } from './normalize';

export const IMPORT_MODES = ['auto', 'hd', 'compact'] as const;
export type ImportMode = (typeof IMPORT_MODES)[number];
export interface ImportOptions {
  pack: string;
  input: string;
  output: string;
  force?: boolean;
  mode?: ImportMode;
  strict?: boolean;
}

const VIDEO_EXTENSIONS = new Set(['.mp4', '.mov', '.webm']);
export function listImportVideos(input: string): string[] {
  if (!existsSync(input)) throw new Error(`文件夹不存在 ${input}`);
  return readdirSync(input, { withFileTypes: true })
    .filter(
      (entry) =>
        entry.isFile() &&
        VIDEO_EXTENSIONS.has(extname(entry.name).toLowerCase()),
    )
    .map((entry) => join(input, entry.name))
    .sort();
}

async function prepare(
  video: string,
  dst: string,
  stage: string,
  mode: ImportMode,
  strict: boolean,
) {
  const ext = extname(video).toLowerCase();
  if (mode === 'auto' && ext === '.webm') {
    // 校验复制出的真实文件。这里没有任何编码、缩放或重封装。
    copyFileSync(video, dst);
    const verified = await alphaStats(dst);
    requireQuality(verified, strict);
    return `原画直通 ${verified.frames} 帧`;
  }
  const compact = mode === 'compact';
  const width = compact ? PLAY_W : CANVAS_W,
    height = compact ? PLAY_H : CANVAS_H;
  const source = ext === '.mp4' ? join(stage, 'keyed.webm') : video;
  if (ext === '.mp4') await chromaOne(video, source, true);
  const stats = await alphaStats(source);
  if (
    mode === 'auto' &&
    ext === '.mp4' &&
    stats.safe &&
    stats.info.width === width &&
    stats.info.height === height
  ) {
    requireQuality(stats, strict);
    renameSync(source, dst);
    return `单次抠像编码 ${stats.frames} 帧`;
  }
  const result = await fitVideo(
    source,
    dst,
    stats,
    width,
    height,
    compact ? CRF.play : CRF.normalize,
  );
  requireQuality(result, strict);
  return `${width}×${height} ${result.frames} 帧`;
}

export async function runImport(options: ImportOptions): Promise<string[]> {
  const mode = options.mode ?? 'auto';
  if (!IMPORT_MODES.includes(mode)) throw new Error('导入模式无效');
  const videos = listImportVideos(options.input);
  if (!videos.length) throw new Error('文件夹里没有 mp4 / mov / webm 视频');
  const names = videos.map(
    (video) => `${basename(video, extname(video))}.webm`,
  );
  if (new Set(names.map((name) => name.toLowerCase())).size !== names.length)
    throw new Error('文件名重复（去掉扩展名后相同）');
  mkdirSync(options.output, { recursive: true });
  if (realpathSync(options.input) === realpathSync(options.output))
    throw new Error('输入和输出必须使用不同目录');
  if (!options.force) {
    for (const name of names)
      if (existsSync(join(options.output, name)))
        throw new Error(`目标已存在 ${name}`);
  }
  // 在目标卷内原子改名，不清空共享工作区，也不会将命名相同的旧资源计入本次结果。
  const stage = mkdtempSync(join(options.output, '.import-'));
  try {
    const ready = join(stage, 'ready');
    mkdirSync(ready);
    for (const [i, video] of videos.entries()) {
      const file = basename(video);
      try {
        const action = await prepare(
          video,
          join(ready, names[i]),
          stage,
          mode,
          !!options.strict,
        );
        console.log(`[${i + 1}/${videos.length}] ${file} → ${action}`);
      } catch (error) {
        throw new Error(`${file} 导入失败 ${(error as Error).message}`);
      }
    }
    for (const name of names)
      renameSync(join(ready, name), join(options.output, name));
    console.log(`import: 完成 ${names.length} 个播放资源`);
    return names;
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}

export function importSummary(output: string): {
  files: number;
  bytes: number;
} {
  if (!existsSync(output)) return { files: 0, bytes: 0 };
  const names = readdirSync(output, { withFileTypes: true }).filter(
    (f) => f.isFile() && f.name.toLowerCase().endsWith('.webm'),
  );
  return {
    files: names.length,
    bytes: names.reduce((n, f) => n + statSync(join(output, f.name)).size, 0),
  };
}
