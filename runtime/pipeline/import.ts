/**
 * 从任意文件夹导入一整只宠物：复制视频到管线工作区，跑抠像/归一化/转码，
 * 最后把 640×360 播放变体复制到目标目录。
 * @module import
 */
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  rmSync,
  statSync,
} from 'node:fs';
import { basename, extname, join } from 'node:path';
import { runChroma } from './chroma';
import { CRF, stepDirs } from './config';
import { runEncode } from './encode';
import { runNormalize } from './normalize';
import { runPr } from './pr';

export interface ImportOptions {
  /** 宠物包 id，用于隔离 pipeline/work 下的中间目录。 */
  pack: string;
  /** 用户选择的视频文件夹。 */
  input: string;
  /** 输出播放资源目录（通常是应用数据目录的 anim/）。 */
  output: string;
  /** 忽略已有中间产物。 */
  force?: boolean;
}

const VIDEO_EXTENSIONS = new Set(['.mp4', '.mov', '.webm']);

/** 扫描文件夹顶层的视频文件。 */
export function listImportVideos(input: string): string[] {
  if (!existsSync(input)) throw new Error(`文件夹不存在：${input}`);
  return readdirSync(input, { withFileTypes: true })
    .filter(
      (entry) =>
        entry.isFile() &&
        VIDEO_EXTENSIONS.has(extname(entry.name).toLowerCase()),
    )
    .map((entry) => join(input, entry.name))
    .sort();
}

/**
 * 导入一个文件夹：mp4 走自动抠像，mov 走手工抠像，webm 直接进入归一化。
 * 所有中间产物在 pipeline/work/<pack>/，最终播放变体复制到 output。
 */
export async function runImport(options: ImportOptions): Promise<string[]> {
  const videos = listImportVideos(options.input);
  if (videos.length === 0) {
    throw new Error('文件夹里没有找到 mp4 / mov / webm 视频');
  }
  const stems = new Set<string>();
  for (const video of videos) {
    const stem = basename(video, extname(video));
    if (stems.has(stem))
      throw new Error(`文件名重复（去掉扩展名后相同）：${stem}`);
    stems.add(stem);
  }

  const dirs = stepDirs(options.pack);
  rmSync(join(dirs.source, '..'), { recursive: true, force: true });
  mkdirSync(dirs.source, { recursive: true });
  mkdirSync(dirs.pr, { recursive: true });
  mkdirSync(dirs.step02, { recursive: true });

  let mp4 = 0;
  let mov = 0;
  let webm = 0;
  for (const video of videos) {
    const ext = extname(video).toLowerCase();
    const stem = basename(video, extname(video));
    const file = `${stem}${ext}`;
    if (ext === '.mp4') {
      copyFileSync(video, join(dirs.source, file));
      mp4 += 1;
    } else if (ext === '.mov') {
      copyFileSync(video, join(dirs.pr, file));
      mov += 1;
    } else {
      copyFileSync(video, join(dirs.step02, file));
      webm += 1;
    }
  }
  console.log(
    `import: ${videos.length} 个视频（mp4 ${mp4} / mov ${mov} / webm ${webm}）`,
  );

  if (mp4 > 0) {
    console.log('import: 绿幕抠像…');
    await runChroma(options.pack, options.force ?? true);
  }
  if (mov > 0) {
    console.log('import: 导入透明 mov…');
    await runPr(options.pack, options.force ?? true);
  }
  console.log('import: 归一化画布…');
  await runNormalize(options.pack, options.force ?? true);
  console.log('import: 转码 640×360…');
  await runEncode(options.pack, {
    force: options.force ?? true,
    install: false,
  });

  mkdirSync(options.output, { recursive: true });
  for (const entry of readdirSync(dirs.step04, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.webm'))
      continue;
    copyFileSync(
      join(dirs.step04, entry.name),
      join(options.output, entry.name),
    );
  }
  const outputs = readdirSync(options.output)
    .filter((name) => name.toLowerCase().endsWith('.webm'))
    .sort();
  if (outputs.length === 0) throw new Error('管线没有产出可播放的 webm');
  console.log(
    `import: 完成，${outputs.length} 个播放资源，质量 CRF ${CRF.play}`,
  );
  return outputs;
}

/** 供 CLI 用的进度摘要（只读文件大小）。 */
export function importSummary(output: string): {
  files: number;
  bytes: number;
} {
  if (!existsSync(output)) return { files: 0, bytes: 0 };
  let files = 0;
  let bytes = 0;
  for (const entry of readdirSync(output, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.webm'))
      continue;
    files += 1;
    bytes += statSync(join(output, entry.name)).size;
  }
  return { files, bytes };
}
