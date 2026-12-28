import { strFromU8, strToU8, zlibSync, unzlibSync } from 'fflate';
// Preserve the uncompressed JSON layout for small and legacy records. Large drafts, versions and
// immutable ticket snapshots share many keys and compress well before the storage compare/exchange.
const prefix = 'order-z1:';
const maxBytes = 96 * 1024 * 1024;
function checksum(data: Uint8Array) {
  let a = 1,
    b = 0;
  for (let i = 0; i < data.length; i++) {
    a = (a + data[i]) % 65521;
    b = (b + a) % 65521;
  }
  return b * 65536 + a;
}
export function packOrder(raw: string, min = 256 * 1024) {
  if (raw.length < min) return raw;
  const bytes = strToU8(raw);
  if (bytes.length > maxBytes)
    throw new Error('下单记录过大，请先导出并移除旧草稿');
  const packed = zlibSync(bytes, { level: 1 });
  let text = '';
  for (let i = 0; i < packed.length; i += 16384)
    text += String.fromCharCode(...packed.subarray(i, i + 16384));
  return prefix + bytes.length + ':' + btoa(text);
}
export function unpackOrder(value: string) {
  if (!value.startsWith(prefix)) return value;
  const pos = value.indexOf(':', prefix.length);
  const size = Number(value.slice(prefix.length, pos));
  if (pos < 0 || !Number.isInteger(size) || size < 1 || size > maxBytes)
    throw new Error('下单记录长度异常');
  const text = atob(value.slice(pos + 1)),
    bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
  const data = unzlibSync(bytes, { out: new Uint8Array(size + 1) });
  const sum = new DataView(bytes.buffer).getUint32(bytes.length - 4, false);
  if (data.length !== size || checksum(data) !== sum)
    throw new Error('下单记录损坏，请核对备份');
  return strFromU8(data);
}
