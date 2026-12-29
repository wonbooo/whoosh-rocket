/** 逐帧检查实际解码结果。WebM 必须用 libvpx 解码，否则读取不到 Alpha。 */
import { spawn } from 'node:child_process';
import { basename, extname } from 'node:path';
import { exitCodeOf, ffmpegPath, probeVideo, type VideoInfo } from './ffmpeg';
import { readFrames } from './frames';

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}
export interface AlphaStats {
  info: VideoInfo;
  frames: number;
  union: Box;
  first: Box;
  last: Box;
  safe: boolean;
  loop: boolean;
  peakSpill: number;
  peakSpillFrame: number;
}

export function safeBox(box: Box, width: number, height: number): boolean {
  return (
    box.left >= width / 10 &&
    box.top >= height / 10 &&
    box.right <= width * 0.9 &&
    box.bottom <= height * 0.9
  );
}

function measure(rgba: Buffer, width: number, height: number, frame: number) {
  let left = width,
    top = height,
    right = 0,
    bottom = 0;
  let spill = 0,
    solid = 0,
    clear = 0;
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i += 4) {
      const a = rgba[i + 3];
      if (a < 28) {
        clear++;
        continue;
      }
      if (a > 200) solid++;
      // 仅计算合成到背景后仍明显可见的绿溢色，忽略透明区中的色度填充。
      const green = rgba[i + 1] - Math.max(rgba[i], rgba[i + 2]);
      if (green * a > 36 * 255) spill++;
      if (x < left) left = x;
      if (y < top) top = y;
      if (x >= right) right = x + 1;
      bottom = y + 1;
    }
  }
  const minimum = Math.max(1, Math.floor((width * height) / 10000));
  if (clear < minimum || solid < minimum)
    throw new Error(`第 ${frame} 帧没有有效的透明背景或实体前景`);
  return { box: { left, top, right, bottom }, spill };
}

/** 左上包含，右下不包含。整段只保留首帧和正在读取的帧。 */
export async function alphaStats(file: string): Promise<AlphaStats> {
  const info = probeVideo(file);
  const { width, height } = info;
  const webm = extname(file).toLowerCase() === '.webm';
  if (webm && info.codec !== 'vp9') throw new Error('需要 VP9 Alpha WebM');
  const decoder = spawn(
    ffmpegPath(),
    [
      '-v',
      'error',
      '-xerror',
      '-threads',
      '2',
      ...(webm ? ['-c:v', 'libvpx-vp9'] : []),
      '-i',
      file,
      '-map',
      '0:v:0',
      '-an',
      '-threads',
      '1',
      '-fps_mode',
      'passthrough',
      '-pix_fmt',
      'rgba',
      '-f',
      'rawvideo',
      '-',
    ],
    { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] },
  );
  const exited = exitCodeOf(decoder);
  let error = '';
  decoder.on('error', (e) => {
    error = e.message;
  });
  decoder.stderr.on('data', (chunk) => {
    error = (error + chunk.toString()).slice(-1000);
  });
  let firstPixels: Buffer | undefined, lastPixels: Buffer | undefined;
  let first: Box | undefined, last: Box | undefined;
  const union = { left: width, top: height, right: 0, bottom: 0 };
  let peakSpill = 0,
    peakSpillFrame = 0,
    frames = 0;
  try {
    for await (const rgba of readFrames(decoder.stdout, width * height * 4)) {
      frames++;
      const { box, spill } = measure(rgba, width, height, frames);
      first ??= box;
      last = box;
      firstPixels ??= rgba;
      lastPixels = rgba;
      union.left = Math.min(union.left, box.left);
      union.top = Math.min(union.top, box.top);
      union.right = Math.max(union.right, box.right);
      union.bottom = Math.max(union.bottom, box.bottom);
      if (spill > peakSpill) {
        peakSpill = spill;
        peakSpillFrame = frames;
      }
    }
  } catch (e) {
    decoder.kill();
    await exited;
    throw e;
  }
  const code = await exited;
  if (
    code !== 0 ||
    error.trim() ||
    !first ||
    !last ||
    !firstPixels ||
    !lastPixels
  )
    throw new Error(`解码失败或抽不到帧 ${error}`);
  const expected = info.frames || Math.round(info.duration * info.fps);
  if (expected && Math.abs(frames - expected) > (info.frames ? 0 : 1))
    throw new Error(`实际解码 ${frames} 帧，预期 ${expected} 帧`);
  if (peakSpill > Math.max(12, Math.floor(width * height * 0.00005)))
    throw new Error(
      `第 ${peakSpillFrame} 帧有明显绿幕残留（${peakSpill} 像素）`,
    );
  return {
    info,
    frames,
    union,
    first,
    last,
    peakSpill,
    peakSpillFrame,
    safe: safeBox(union, width, height),
    loop: firstPixels.equals(lastPixels),
  };
}

export function requireQuality(stats: AlphaStats, strict = false): void {
  if (!stats.safe) throw new Error('全片前景超出 10% 安全边距');
  if (strict && !stats.loop) throw new Error('首尾帧像素不一致');
}

export async function runCheck(
  files: string[],
  strict = false,
): Promise<boolean> {
  if (!files.length) {
    console.error('check：没有可检查的文件');
    return false;
  }
  let passed = 0;
  for (const file of files) {
    try {
      const stats = await alphaStats(file);
      requireQuality(stats, strict);
      console.log(
        'OK ' +
          basename(file) +
          '  ' +
          stats.frames +
          ' 帧，首尾' +
          (stats.loop ? '一致' : '不同') +
          '，最大溢绿 ' +
          stats.peakSpill,
      );
      passed++;
    } catch (error) {
      console.error(`FAIL ${basename(file)}  ${(error as Error).message}`);
    }
  }
  console.log(`check: ${passed}/${files.length} 通过`);
  return passed === files.length;
}
