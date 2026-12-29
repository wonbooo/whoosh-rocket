/**
 * 原始帧管道：按固定帧大小切 stdout，并按背压写 stdin。
 * 不解析视频容器，只处理 rawvideo。
 * @module frames
 */
import type { Readable, Writable } from 'node:stream';

/**
 * 把视频原始帧流切成固定大小的帧。
 *
 * @param stream - ffmpeg 的 stdout。
 * @param frameSize - 单帧字节数。
 * @returns 逐帧缓冲；拒绝不完整的尾帧。
 */
export async function* readFrames(
  stream: Readable,
  frameSize: number,
): AsyncGenerator<Buffer> {
  let frame = Buffer.allocUnsafe(frameSize);
  let filled = 0;
  for await (const chunk of stream) {
    const buf = chunk as Buffer;
    for (let offset = 0; offset < buf.length;) {
      const count = Math.min(frameSize - filled, buf.length - offset);
      buf.copy(frame, filled, offset, offset + count);
      offset += count;
      filled += count;
      if (filled === frameSize) {
        yield frame;
        frame = Buffer.allocUnsafe(frameSize);
        filled = 0;
      }
    }
  }
  if (filled) throw new Error('视频末帧不完整');
}

/**
 * 写一帧到 ffmpeg 的 stdin，必要时等 drain。
 *
 * @param stream - 目标进程的 stdin。
 * @param buf - 单帧数据。
 */
export async function writeFrame(stream: Writable, buf: Buffer): Promise<void> {
  if (stream.destroyed) throw new Error('ffmpeg 输入已关闭');
  if (!stream.write(buf)) {
    await new Promise<void>((resolve, reject) => {
      const done = () => {
        cleanup();
        resolve();
      };
      const closed = () => {
        cleanup();
        reject(new Error('ffmpeg 写入中断'));
      };
      const cleanup = () => {
        stream.off('drain', done);
        stream.off('close', closed);
        stream.off('error', closed);
      };
      stream.once('drain', done);
      stream.once('close', closed);
      stream.once('error', closed);
    });
  }
}
