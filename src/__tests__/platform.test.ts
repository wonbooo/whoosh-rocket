import { describe, expect, it } from 'vitest';
import { Blob as FileBlob } from 'node:buffer';
import { detectDesktop, platformKeys } from '../lib/platform';
import { suggestedFile, exportPacket } from '../lib/saveFile';
describe('桌面平台和导出协议', () => {
  it.each([
    ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 'macos'],
    ['Mozilla/5.0 (X11; Linux x86_64)', 'linux'],
    ['Mozilla/5.0 (X11; Ubuntu; aarch64)', 'linux'],
    ['Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 'windows'],
  ])('识别 %s', (ua, system) => {
    expect(detectDesktop(ua)).toBe(system);
    expect(platformKeys[detectDesktop(ua)].search).toBe(
      system === 'macos' ? '⌘ K' : 'Ctrl K',
    );
  });
  it('UTF-8 字节长度和二进制内容与 Rust 的原生另存为协议一致', async () => {
    const file = new FileBlob([new Uint8Array([0, 4, 128, 255])]);
    const packet = await exportPacket(
      '测试账页/单号:X.xlsx',
      file as unknown as Blob,
    );
    const size = new DataView(packet.buffer).getUint16(0, true);
    expect(new TextDecoder().decode(packet.slice(2, 2 + size))).toEqual(
      '测试账页_单号_X.xlsx',
    );
    expect([...packet.slice(2 + size)]).toEqual([0, 4, 128, 255]);
    expect(suggestedFile('货'.repeat(412) + '.PNG')).toHaveLength(63);
    expect(suggestedFile('../.mov')).not.toContain('/');
  });
  it('长看板标题保留可识别的复合扩展名，不截断多字节字符', () => {
    const name = suggestedFile('🚀'.repeat(90) + '.whoosh-board.json');
    expect(name).toBe('🚀'.repeat(59) + '.whoosh-board.json');
    expect(new TextEncoder().encode(name).length).toBeLessThanOrEqual(255);
  });
  it('导出空内容、过大文件或超长扩展名不会调用原生保存', async () => {
    await expect(exportPacket('空.csv', new Blob([]))).rejects.toThrow();
    await expect(
      exportPacket('满.csv', { size: 128 * 1024 * 1024 + 1 } as Blob),
    ).rejects.toThrow();
    await expect(
      exportPacket('abc.' + 'q'.repeat(255), new Blob(['a'])),
    ).rejects.toThrow();
  });
});
