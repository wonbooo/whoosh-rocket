// Immutable single-version binary format. The fixed header is authenticated as AAD.
const magic = new TextEncoder().encode('WHOOSH-WORKSPACE\x00\x01');
const headerSize = magic.length + 16 + 12;
export const maxEncrypted = 96 * 1024 * 1024;
const rounds = 600000;
const text = new TextEncoder();
async function derive(
  pass: string,
  header: Uint8Array<ArrayBuffer>,
  usage: KeyUsage,
) {
  if (!crypto.subtle) throw Error('当前运行环境不支持本机加密，请使用桌面版');
  if (pass.trim().length < 10 || pass.length > 256)
    throw Error('备份口令需要 10 至 256 个字符');
  const raw = text.encode(pass);
  try {
    const material = await crypto.subtle.importKey(
      'raw',
      raw,
      'PBKDF2',
      false,
      ['deriveKey'],
    );
    return await crypto.subtle.deriveKey(
      {
        name: 'PBKDF2',
        hash: 'SHA-256',
        iterations: rounds,
        salt: header.slice(magic.length, magic.length + 16),
      },
      material,
      { name: 'AES-GCM', length: 256 },
      false,
      [usage],
    );
  } finally {
    raw.fill(0);
  }
}
const algorithm = (h: Uint8Array<ArrayBuffer>) => ({
  name: 'AES-GCM',
  iv: h.slice(-12),
  additionalData: h,
  tagLength: 128,
});
export async function sealBackup(content: string, pass: string) {
  const data = text.encode(content);
  if (data.length + headerSize + 16 > maxEncrypted)
    throw Error('加密备份超过 96 MB，请先整理附件或历史版本');
  const h = crypto.getRandomValues(new Uint8Array(headerSize));
  h.set(magic);
  try {
    const key = await derive(pass, h, 'encrypt');
    const encrypted = await crypto.subtle.encrypt(algorithm(h), key, data);
    const result = new Uint8Array(headerSize + encrypted.byteLength);
    result.set(h);
    result.set(new Uint8Array(encrypted), headerSize);
    return result;
  } finally {
    data.fill(0);
  }
}
export async function openBackup(data: Uint8Array<ArrayBuffer>, pass: string) {
  if (
    data.byteLength <= headerSize + 16 ||
    data.byteLength > maxEncrypted ||
    magic.some((v, i) => data[i] !== v)
  )
    throw Error('请选择有效的加密业务备份，最大 96 MB');
  const h = data.slice(0, headerSize);
  const key = await derive(pass, h, 'decrypt');
  try {
    const plain = new Uint8Array(
      await crypto.subtle.decrypt(algorithm(h), key, data.subarray(headerSize)),
    );
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(plain);
    } finally {
      plain.fill(0);
    }
  } catch {
    throw Error('口令错误或备份文件已损坏，未更改任何记录');
  }
}
