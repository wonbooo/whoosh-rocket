// @vitest-environment node
import { afterEach, describe, expect, test } from 'vitest';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { alphaStats, runCheck } from './check';
import { ffmpegPath, ffprobePath } from './ffmpeg';
import { importSummary, runImport } from './import';

const enabled = [ffmpegPath(), ffprobePath()].every(
  (bin) => spawnSync(bin, ['-version'], { windowsHide: true }).status === 0,
);
const scratch: string[] = [];
function folder() {
  const root = mkdtempSync(join(tmpdir(), 'pet-video-'));
  scratch.push(root);
  const input = join(root, 'input'),
    output = join(root, 'out');
  mkdirSync(input);
  return { input, output, pack: 'fixture' };
}
afterEach(() => {
  for (const root of scratch.splice(0))
    rmSync(root, { force: true, recursive: true });
});

function sample(
  file: string,
  problem: 'missing' | 'unlooped' | 'unsafe' = 'unsafe',
) {
  const rgba = Buffer.alloc(160 * 90 * 4 * 6);
  for (let t = 0; t < 6; t++) {
    if (problem === 'missing' && t === 4) continue;
    const x0 = problem === 'unlooped' ? (t === 5 ? 70 : 60) : t === 2 ? 6 : 60;
    for (let y = 20; y < 72; y++)
      for (let x = x0; x < x0 + 40; x++) {
        rgba.writeUInt32BE(0xffb145ff, ((t * 90 + y) * 160 + x) * 4);
      }
  }
  const result = spawnSync(
    ffmpegPath(),
    [
      '-v',
      'error',
      '-f',
      'rawvideo',
      '-pix_fmt',
      'rgba',
      '-s',
      '160x90',
      '-r',
      '4',
      '-i',
      '-',
      '-c:v',
      'libvpx-vp9',
      '-auto-alt-ref',
      '0',
      '-lossless',
      '1',
      '-pix_fmt',
      'yuva420p',
      file,
    ],
    { input: rgba, windowsHide: true },
  );
  if (result.status !== 0) throw new Error(result.stderr.toString());
}
describe.skipIf(!enabled)('FFmpeg 导入回归', () => {
  test('文件损坏、后半段缺帧或异常透明时拒绝导入', async () => {
    const o = folder();
    expect(importSummary(o.output)).toEqual({ files: 0, bytes: 0 });
    const broken = join(o.input, '损坏.webm');
    writeFileSync(broken, 'invalid');
    expect(await runCheck([broken])).toBe(false);
    const missing = join(o.input, '缺帧.webm');
    sample(missing, 'missing');
    await expect(alphaStats(missing)).rejects.toThrow('第 5 帧');
  }, 60000);
  test('严格模式拒绝首尾不一致，普通模式可原样导入过渡动作', async () => {
    const o = folder();
    const file = join(o.input, '入睡.webm');
    sample(file, 'unlooped');
    await expect(runImport({ ...o, strict: true })).rejects.toThrow(
      '首尾帧像素不一致',
    );
    await runImport(o);
    expect(
      readFileSync(join(o.output, '入睡.webm')).equals(readFileSync(file)),
    ).toBe(true);
  }, 60000);
  test('自动直通保留原始字节，失败时不发布半套素材', async () => {
    const o = folder(),
      src = join(o.input, 'a.webm'),
      dst = join(o.output, 'a.webm');
    sample(src);
    // 第三帧的道具超出安全边距，自动直通不能悄悄缩放它。
    await expect(runImport(o)).rejects.toThrow('安全边距');
    expect(existsSync(dst)).toBe(false);
    await runImport({ ...o, mode: 'compact', strict: true });
    const result = await alphaStats(dst);
    expect([
      result.info.width,
      result.info.height,
      result.frames,
      result.loop,
      result.safe,
    ]).toEqual([640, 360, 6, true, true]);
    const next = folder();
    const source = join(next.input, '透明.webm');
    writeFileSync(source, readFileSync(dst));
    const bad = join(next.input, '错误.webm');
    writeFileSync(bad, 'invalid');
    await expect(runImport(next)).rejects.toThrow();
    expect(existsSync(join(next.output, '透明.webm'))).toBe(false);
    rmSync(bad);
    await runImport(next);
    expect(
      readFileSync(join(next.output, '透明.webm')).equals(readFileSync(source)),
    ).toBe(true);
  }, 120000);
  test('绿幕 MP4 直接生成安全的高清 WebM，保留半透明特效', async () => {
    const o = folder();
    const result = spawnSync(
      ffmpegPath(),
      [
        '-v',
        'error',
        '-f',
        'lavfi',
        '-i',
        'color=0x00ff00:s=320x180:r=4:d=1.5,drawbox=x=120:y=42:w=80:h=100:color=orange:t=fill,drawbox=x=210:y=40:w=24:h=24:color=white@0.5:t=fill',
        '-c:v',
        'libx264',
        '-qp',
        '0',
        '-pix_fmt',
        'yuv420p',
        join(o.input, '绿幕.mp4'),
      ],
      { windowsHide: true },
    );
    if (result.status !== 0) throw new Error(result.stderr.toString());
    await runImport({ ...o, strict: true });
    const checked = await alphaStats(join(o.output, '绿幕.webm'));
    expect([
      checked.info.width,
      checked.info.height,
      checked.frames,
      checked.safe,
      checked.loop,
    ]).toEqual([1280, 720, 6, true, true]);
    expect(checked.union.right - checked.union.left).toBeGreaterThan(470);
  }, 120000);
});
