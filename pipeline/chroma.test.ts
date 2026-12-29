// @vitest-environment node
import { describe, expect, test } from 'vitest';
import { Readable } from 'node:stream';
import { safeBox } from './check';
import { alphaOf } from './chroma';
import { readFrames } from './frames';
import { createKeyer } from './matte';
import { fitFrame } from './normalize';

describe('纯绿幕覆盖率', () => {
  test('消除纯绿和编码底噪，保留实色与深色', () => {
    expect(alphaOf(0, 255, 0)).toBe(0);
    expect(alphaOf(10, 250, 10)).toBe(0);
    for (const [r, g, b] of [
      [0, 0, 255],
      [255, 0, 0],
      [0, 255, 255],
      [255, 255, 255],
      [16, 16, 16],
    ])
      expect(alphaOf(r, g, b)).toBe(255);
  });
  test('半透明白光、橙色粒子、粉色气泡不会被抠掉', () => {
    expect(alphaOf(128, 255, 128)).toBe(128);
    expect(alphaOf(128, 192, 0)).toBe(128);
    expect(alphaOf(35, 244, 30)).toBe(35);
    expect(alphaOf(230, 255, 230)).toBe(230);
  });
  test('淡入的红色道具保留半透明红色，不会变成实心黄块', () => {
    const width = 320,
      height = 180,
      n = width * height;
    const rgb = new Uint8Array(n * 3);
    for (let i = 1; i < rgb.length; i += 3) rgb[i] = 255;
    for (let y = 64; y < 104; y++)
      for (let x = 120; x < 160; x++)
        rgb.set([153, 141, 61], 3 * (y * width + x));
    const result = createKeyer(width, height)(rgb);
    const a = result[n * 1.5 + 84 * width + 140];
    const v = result[n * 1.25 + 42 * (width / 2) + 70];
    expect(a).toBeGreaterThan(150);
    expect(a).toBeLessThan(170);
    expect(v).toBeGreaterThan(190);
  });
  test('多色道具的柔光独立于主体的淡出透明度', () => {
    const w = 320,
      h = 180;
    const rgb = new Uint8Array(w * h * 3);
    for (let i = 1; i < rgb.length; i += 3) rgb[i] = 255;
    for (let y = 32; y < 144; y++)
      for (let x = 88; x < 208; x++)
        rgb.set(x < 160 ? [40, 138, 150] : [154, 138, 52], 3 * (y * w + x));
    for (let y = 32; y < 56; y++)
      for (let x = 136; x < 160; x++) rgb.set([80, 235, 25], 3 * (y * w + x));
    const alpha = createKeyer(w, h)(rgb).subarray(w * h * 1.5);
    expect(alpha[44 * w + 148]).toBe(80);
    expect(alpha[80 * w + 184]).toBeLessThan(175);
    expect(alpha[80 * w + 184]).toBeGreaterThan(150);
  });
  test('恢复白光的中性色度，缓冲区不会把上一帧带入下一帧', () => {
    const key = createKeyer(2, 2);
    const white = key(Uint8Array.from(Array(4).fill([128, 255, 128]).flat()));
    const clear = key(Uint8Array.from(Array(4).fill([0, 255, 0]).flat()));
    expect([...white]).toEqual([
      235, 235, 235, 235, 128, 128, 128, 128, 128, 128,
    ]);
    expect([...clear.subarray(6)]).toEqual([0, 0, 0, 0]);
    expect(() => key(new Uint8Array(3))).toThrow();
    expect(() => createKeyer(17, 20)).toThrow();
  });
});

test('全片安全区需要容纳跳跃、底部道具和两侧特效', () => {
  const stand = { left: 490, right: 790, top: 144, bottom: 612 };
  const union = { left: 1, right: 1280, top: 0, bottom: 720 };
  for (const [width, height] of [
    [640, 360],
    [1280, 720],
  ]) {
    const { scale, left, top } = fitFrame(stand, stand, union, width, height);
    expect(
      safeBox(
        { left, top, right: left + 1280 * scale, bottom: top + 720 * scale },
        width,
        height,
      ),
    ).toBe(true);
    const normal = fitFrame(stand, stand, stand, width, height);
    expect(
      Math.abs(normal.top + stand.bottom * normal.scale - height * 0.85),
    ).toBeLessThanOrEqual(1);
  }
});

test('帧可以跨多个管道块，拒绝截断的最后一帧', async () => {
  const frames = [];
  for await (const f of readFrames(
    Readable.from([Buffer.from([1]), Buffer.from([2, 3, 4])]),
    2,
  ))
    frames.push([...f]);
  expect(frames).toEqual([
    [1, 2],
    [3, 4],
  ]);
  await expect(
    readFrames(Readable.from([Buffer.from([1])]), 2).next(),
  ).rejects.toThrow('不完整');
});
