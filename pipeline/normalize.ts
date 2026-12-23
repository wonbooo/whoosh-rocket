/**
 * 第 3 步：归一化。把每段透明视频的角色缩放、对齐到统一的 2176×1224 画布。
 * 站立高度统一为 TARGET_HEIGHT，水平居中，脚底对齐 FEET_MARGIN；不裁剪动作。
 * 测量靠 ffmpeg 的 alphaextract,bbox 与少量 rgba 帧；转码一次完成。
 * @module normalize
 */
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { basename, join } from 'node:path';
import {
  CANVAS_H,
  CANVAS_W,
  CRF,
  FEET_MARGIN,
  stepDirs,
  TARGET_HEIGHT,
} from './config';
import {
  captureFfmpegRaw,
  captureFfmpegStderr,
  isFreshOutput,
  probeVideo,
  runFfmpeg,
} from './ffmpeg';

/** 站立姿态测量：高度、最低点、水平中心（非透明像素 x 的中位数）。 */
interface Standing {
  height: number;
  maxY: number;
  centerX: number;
}

/** 全片内容的包围盒并集。 */
interface ContentUnion {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/** params.json 里单个视频的记录。 */
interface NormalizeEntry {
  file: string;
  standing: { height: number; max_y: number; center_x: number };
  content_union: ContentUnion;
  scale: number;
}

/** params.json 整体。 */
interface ParamsFile {
  canvas: string;
  target_height: number;
  feet_y: number;
  videos: NormalizeEntry[];
}

const HEAD_FRAMES = 5;
const TAIL_SEEK = '-0.2';
const ALPHA_THRESHOLD = 10;

/** 读首/尾若干帧的 rgba 原始数据。 */
function readAlphaFrames(
  file: string,
  frames: number,
  seekEnd: boolean,
): Buffer[] {
  const info = probeVideo(file);
  const args = ['-v', 'error', '-c:v', 'libvpx-vp9'];
  if (seekEnd) args.push('-sseof', TAIL_SEEK);
  args.push(
    '-i',
    file,
    '-frames:v',
    String(frames),
    '-f',
    'rawvideo',
    '-pix_fmt',
    'rgba',
    '-',
  );
  const raw = captureFfmpegRaw(args, `读取 ${basename(file)} 的 alpha 帧`);
  const frameSize = info.width * info.height * 4;
  const out: Buffer[] = [];
  for (let offset = 0; offset + frameSize <= raw.length; offset += frameSize) {
    out.push(raw.subarray(offset, offset + frameSize));
  }
  return out;
}

/** 直方图里第 index 个（0 起）值落在哪个 x。 */
function valueAt(hist: Uint32Array, index: number): number {
  let seen = 0;
  for (let x = 0; x < hist.length; x += 1) {
    seen += hist[x] ?? 0;
    if (seen > index) return x;
  }
  return hist.length - 1;
}

/** 单帧 alpha 的站立量：高度、最低点与 x 中位数。 */
function measureFrame(
  frame: Buffer,
  width: number,
  height: number,
): Standing | null {
  const hist = new Uint32Array(width);
  let count = 0;
  let minY = height - 1;
  let maxY = -1;
  for (let y = 0; y < height; y += 1) {
    let index = y * width * 4 + 3;
    for (let x = 0; x < width; x += 1, index += 4) {
      if ((frame[index] ?? 0) <= ALPHA_THRESHOLD) continue;
      hist[x] = (hist[x] ?? 0) + 1;
      count += 1;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (count === 0) return null;
  const median =
    count % 2 === 1
      ? valueAt(hist, (count - 1) / 2)
      : (valueAt(hist, count / 2 - 1) + valueAt(hist, count / 2)) / 2;
  return { height: maxY - minY + 1, maxY, centerX: median };
}

/** 首尾各取 HEAD_FRAMES 帧，平均出站立姿态。 */
function measureStanding(file: string): Standing {
  const info = probeVideo(file);
  const frames = [
    ...readAlphaFrames(file, HEAD_FRAMES, false),
    ...(info.duration > 0.3 ? readAlphaFrames(file, HEAD_FRAMES, true) : []),
  ];
  let height = 0;
  let maxY = 0;
  let centerX = 0;
  let count = 0;
  for (const frame of frames) {
    const measured = measureFrame(frame, info.width, info.height);
    if (!measured) continue;
    height += measured.height;
    maxY += measured.maxY;
    centerX += measured.centerX;
    count += 1;
  }
  if (count === 0) throw new Error(`${basename(file)} 里没有非透明像素`);
  return {
    height: height / count,
    maxY: maxY / count,
    centerX: centerX / count,
  };
}

/** 全片扫描 alpha 包围盒并集。 */
function measureContentUnion(file: string): ContentUnion {
  const stderr = captureFfmpegStderr(
    [
      '-hide_banner',
      '-loglevel',
      'info',
      '-c:v',
      'libvpx-vp9',
      '-i',
      file,
      '-vf',
      'alphaextract,bbox',
      '-f',
      'null',
      '-',
    ],
    `扫描 ${basename(file)} 的内容边界`,
  );
  const boxes: Array<[number, number, number, number]> = [];
  for (const match of stderr.matchAll(/x1:(\d+) x2:(\d+) y1:(\d+) y2:(\d+)/g)) {
    boxes.push([
      Number(match[1]),
      Number(match[2]),
      Number(match[3]),
      Number(match[4]),
    ]);
  }
  if (boxes.length === 0)
    throw new Error(`${basename(file)} 没有可用 alpha 包围盒`);
  return {
    x1: Math.min(...boxes.map((box) => box[0])),
    y1: Math.min(...boxes.map((box) => box[2])),
    x2: Math.max(...boxes.map((box) => box[1])),
    y2: Math.max(...boxes.map((box) => box[3])),
  };
}

/** 整帧等比缩放 + 平移到透明画布。 */
function buildFilter(
  scale: number,
  standing: Standing,
  width: number,
  height: number,
  fps: number,
): string {
  const scaledW = Math.floor((width * scale) / 2) * 2;
  const scaledH = Math.floor((height * scale) / 2) * 2;
  const overlayX = CANVAS_W / 2 - standing.centerX * scale;
  const overlayY = CANVAS_H - FEET_MARGIN - standing.maxY * scale;
  return (
    `color=c=black@0:s=${CANVAS_W}x${CANVAS_H}:r=${fps}[bg];` +
    `[0:v]scale=${scaledW}:${scaledH}[sc];` +
    `[bg][sc]overlay=${overlayX.toFixed(1)}:${overlayY.toFixed(1)}:shortest=1,format=yuva420p[v]`
  );
}

/** 检查内容缩放平移后是否超出画布，超出时给警告（不裁剪）。 */
function warnIfClipped(
  file: string,
  union: ContentUnion,
  scale: number,
  standing: Standing,
): void {
  const overlayX = CANVAS_W / 2 - standing.centerX * scale;
  const overlayY = CANVAS_H - FEET_MARGIN - standing.maxY * scale;
  const left = union.x1 * scale + overlayX;
  const right = union.x2 * scale + overlayX;
  const top = union.y1 * scale + overlayY;
  const bottom = union.y2 * scale + overlayY;
  if (left < 0 || right > CANVAS_W || top < 0 || bottom > CANVAS_H) {
    console.warn(
      `  ! ${basename(file)} 的内容可能超出画布：` +
        `x ${left.toFixed(0)}..${right.toFixed(0)} / ${CANVAS_W}，` +
        `y ${top.toFixed(0)}..${bottom.toFixed(0)} / ${CANVAS_H}`,
    );
  }
}

/** 读已有的 params.json，按源文件名建索引。 */
function readParams(file: string): Map<string, NormalizeEntry> {
  const map = new Map<string, NormalizeEntry>();
  if (!existsSync(file)) return map;
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as ParamsFile;
    for (const entry of parsed.videos ?? []) {
      if (entry && typeof entry.file === 'string') map.set(entry.file, entry);
    }
  } catch {
    /* 旧文件坏了就当没有，重新测量 */
  }
  return map;
}

/**
 * 归一化一个视频。
 *
 * @returns 记录与是否跳过。
 */
async function normalizeOne(
  src: string,
  dst: string,
  force: boolean,
  previous: Map<string, NormalizeEntry>,
): Promise<{ entry: NormalizeEntry; skipped: boolean }> {
  const file = basename(src);
  const old = previous.get(file);
  if (!force && old && isFreshOutput(dst, src, 5_000)) {
    return { entry: old, skipped: true };
  }
  const info = probeVideo(src);
  const standing = measureStanding(src);
  const union = measureContentUnion(src);
  const scale = TARGET_HEIGHT / standing.height;
  const entry: NormalizeEntry = {
    file,
    standing: {
      height: Math.round(standing.height * 10) / 10,
      max_y: Math.round(standing.maxY * 10) / 10,
      center_x: Math.round(standing.centerX * 10) / 10,
    },
    content_union: union,
    scale: Math.round(scale * 1e6) / 1e6,
  };
  warnIfClipped(file, union, scale, standing);
  await runFfmpeg(
    [
      '-y',
      '-hide_banner',
      '-loglevel',
      'error',
      // 大画布 + 半透明 alpha 时，旧版 ffmpeg 的多线程 filter 图会出横向错位；固定单线程。
      '-filter_complex_threads',
      '1',
      '-filter_threads',
      '1',
      '-c:v',
      'libvpx-vp9',
      '-i',
      src,
      '-filter_complex',
      buildFilter(scale, standing, info.width, info.height, info.fps),
      '-map',
      '[v]',
      '-an',
      '-c:v',
      'libvpx-vp9',
      '-pix_fmt',
      'yuva420p',
      '-crf',
      String(CRF.normalize),
      '-b:v',
      '0',
      '-auto-alt-ref',
      '0',
      '-deadline',
      'good',
      '-cpu-used',
      '4',
      '-row-mt',
      '1',
      dst,
    ],
    `归一化 ${file}`,
  );
  return { entry, skipped: false };
}

/**
 * 批量归一化：step02/*.webm → step03/*.webm。
 *
 * @param pack - 宠物包 id。
 * @param force - 为 true 时重做已有产物。
 */
export async function runNormalize(
  pack: string,
  force: boolean,
): Promise<void> {
  const dirs = stepDirs(pack);
  mkdirSync(dirs.step03, { recursive: true });
  const paramsPath = join(dirs.step03, 'params.json');
  const previous = readParams(paramsPath);
  if (!existsSync(dirs.step02)) {
    throw new Error(`透明视频目录不存在：${dirs.step02}（先跑 chroma 或 pr）`);
  }
  const videos = readdirSync(dirs.step02, { withFileTypes: true })
    .filter(
      (entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.webm'),
    )
    .map((entry) => join(dirs.step02, entry.name))
    .sort();
  if (videos.length === 0) {
    throw new Error(
      `没有找到透明视频：先跑 chroma 或 pr，或把 webm 放进 ${dirs.step02}`,
    );
  }

  const entries: NormalizeEntry[] = [];
  let failed = 0;
  for (const [index, src] of videos.entries()) {
    const dst = join(dirs.step03, basename(src));
    try {
      const { entry, skipped } = await normalizeOne(src, dst, force, previous);
      entries.push(entry);
      console.log(
        `[${index + 1}/${videos.length}] ${entry.file} ${skipped ? 'SKIP' : 'OK'} ` +
          `(scale=${entry.scale})`,
      );
    } catch (error) {
      failed += 1;
      console.error(
        `[${index + 1}/${videos.length}] ${basename(src)} 失败：${(error as Error).message}`,
      );
    }
  }

  const payload: ParamsFile = {
    canvas: `${CANVAS_W}x${CANVAS_H}`,
    target_height: TARGET_HEIGHT,
    feet_y: CANVAS_H - FEET_MARGIN,
    videos: entries.sort((a, b) => a.file.localeCompare(b.file)),
  };
  writeFileSync(paramsPath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  if (failed > 0)
    throw new Error(`${failed}/${videos.length} 个视频归一化失败`);
}
