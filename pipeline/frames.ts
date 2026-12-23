/**
 * 原始帧管道：按固定帧大小切 stdout，并按背压写 stdin。
 * 不解析视频容器，只处理 rawvideo。
 * @module frames
 */
import { once } from 'node:events';
import type { Readable, Writable } from 'node:stream';

/**
 * 把视频原始帧流切成固定大小的帧。
 *
 * @param stream - ffmpeg 的 stdout。
 * @param frameSize - 单帧字节数。
 * @returns 逐帧缓冲；最后不足一帧的尾巴丢弃。
 */
export async function* readFrames(
  stream: Readable,
  frameSize: number,
): AsyncGenerator<Buffer> {
  let carry: Buffer = Buffer.alloc(0);
  for await (const chunk of stream) {
    const buf = chunk as Buffer;
    carry = carry.length === 0 ? buf : Buffer.concat([carry, buf]);
    let offset = 0;
    while (carry.length - offset >= frameSize) {
      yield carry.subarray(offset, offset + frameSize);
      offset += frameSize;
    }
    if (offset > 0) carry = Buffer.from(carry.subarray(offset));
  }
}

/**
 * 写一帧到 ffmpeg 的 stdin，必要时等 drain。
 *
 * @param stream - 目标进程的 stdin。
 * @param buf - 单帧数据。
 */
export async function writeFrame(stream: Writable, buf: Buffer): Promise<void> {
  if (stream.destroyed) throw new Error('ffmpeg 输入已关闭');
  if (!stream.write(buf)) await once(stream, 'drain');
}
