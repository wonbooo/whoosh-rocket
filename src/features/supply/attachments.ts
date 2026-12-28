import {
  privateNamespace,
  useKingdeeStore,
  assertGeneration,
} from '@/store/useKingdeeStore';
import {
  whenHydrated,
  createRecord,
  replaceIfCurrent,
} from '@/lib/persistedRecord';
import type { Desk } from './context';
import { meta, type Book } from './records';
import { suggestedFile } from '@/lib/saveFile';
export type Attachment = Book['files'][number];
const media: Record<string, string> = {
  pdf: 'application/pdf',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  txt: 'text/plain',
  csv: 'text/csv',
};
const scratch = new Map<string, string>();
useKingdeeStore.subscribe((s, p) => {
  if (s.generation !== p.generation) scratch.clear();
});
export async function checksum(raw: Uint8Array<ArrayBuffer>) {
  const bytes = await crypto.subtle.digest('SHA-256', raw);
  return [...new Uint8Array(bytes)]
    .map((n) => n.toString(16).padStart(2, '0'))
    .join('');
}
export function encode(raw: Uint8Array) {
  const parts: string[] = [];
  for (let i = 0; i < raw.length; i += 24576)
    parts.push(btoa(String.fromCharCode(...raw.subarray(i, i + 24576))));
  return parts.join('');
}
export function decode(raw: string) {
  return Uint8Array.from(atob(raw), (c) => c.charCodeAt(0));
}
export function fileType(name: string, bytes: Uint8Array) {
  const ext = name.split('.').pop()?.toLowerCase() ?? '',
    type = Object.hasOwn(media, ext) ? media[ext] : '';
  if (!type || bytes.length > 8388608 || !bytes.length)
    throw Error('只支持 8 MB 内的 PDF、PNG、JPG、XLSX、TXT、CSV');
  const prefix = String.fromCharCode(...bytes.slice(0, 6));
  if (
    (ext === 'pdf' && !prefix.startsWith('%PDF-')) ||
    (ext === 'xlsx' && !prefix.startsWith('PK')) ||
    (ext === 'png' && !prefix.startsWith('\x89PNG')) ||
    (type === 'image/jpeg' && !prefix.startsWith('\xff\xd8\xff'))
  )
    throw Error('附件扩展名与实际内容不符');
  return type;
}
export const attachmentNs = (id: string) =>
  privateNamespace('supply-file-' + id);
export async function attach(c: Desk, file: File, ref: string, kind: string) {
  if (!ref.trim() || file.size > 8388608)
    throw Error('请填写关联编号，附件不得超过 8 MB');
  const bytes = new Uint8Array(await file.arrayBuffer()),
    name = suggestedFile(file.name),
    type = fileType(name, bytes);
  const digest = await checksum(bytes);
  assertGeneration(c.gen);
  if (c.book.files.some((f) => f.ref === ref && f.digest === digest))
    throw Error('此单据已有相同内容的附件');
  const info = {
    ...meta(c.actor),
    name,
    ref: ref.trim(),
    kind,
    type,
    size: file.size,
    digest,
  };
  const raw = encode(bytes);
  const temp = c.demo || !c.online;
  const ns = attachmentNs(info.id),
    store = createRecord(ns);
  if (temp) scratch.set(info.id, raw);
  else if (!(await replaceIfCurrent(store, 'data', null, raw)))
    throw Error('附件编号冲突');
  try {
    await c.save(
      (b) => b.files.unshift(info),
      '关联附件 ' + info.ref + ' ' + info.name,
    );
  } catch (e) {
    if (temp) scratch.delete(info.id);
    else await replaceIfCurrent(store, 'data', raw, null);
    throw e;
  }
  return info;
}
export async function attachmentContent(
  v: Attachment,
  gen = useKingdeeStore.getState().generation,
) {
  const ns = attachmentNs(v.id);
  const temp = scratch.get(v.id);
  if (!temp) await whenHydrated(ns);
  assertGeneration(gen);
  const raw = temp || createRecord(ns).get('data');
  if (!raw) throw Error('找不到本机附件，请从业务备份恢复');
  const bytes = decode(raw);
  if (
    bytes.length !== v.size ||
    fileType(v.name, bytes) !== v.type ||
    v.digest !== (await checksum(bytes))
  )
    throw Error('附件内容与登记不符，请核对备份');
  assertGeneration(gen);
  return bytes;
}
