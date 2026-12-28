import { z } from 'zod';
import type { RecordChange } from '@/lib/db';
import type { PersistedRecord } from '@/lib/persistedRecord';
import {
  schemaV1,
  versionsSchema,
  draftSchema,
  MAX_ROWS,
  type Draft,
  type Workspace,
  type Row,
  type Edit,
} from './model';
import {
  encodePieces,
  decodePiece,
  pieceSize,
  type Part,
  type Encoded,
} from './pieces';
import { packOrder, unpackOrder } from './storage';
export const centerKey = 'workspace-v1';
const prefix = 'order-index-2:';
const ref = z.string().regex(/^piece-[a-f0-9]{64}$/);
const group = (n: number) => z.array(ref).max(Math.ceil(n / pieceSize));
const draftIndex = draftSchema.extend({
  rows: group(MAX_ROWS),
  edits: group(30000),
});
const indexSchema = schemaV1.extend({
  drafts: z
    .array(
      versionsSchema.extend({
        draft: draftIndex,
        versions: z.array(draftIndex).max(12),
      }),
    )
    .max(100),
  lists: z.array(draftIndex).max(100),
  settings: ref,
  demand: group(10000),
});
type Index = z.infer<typeof indexSchema>;
type Cache = Map<string, Encoded>;
const reused = new WeakMap<object, { part: Part; encoded: Encoded }>();
export const isSegmented = (raw: string | null) => !!raw?.startsWith(prefix);
const pages = (w: Workspace) =>
  w.drafts.flatMap((v) => [v.draft, ...v.versions]).concat(w.lists);
export function needsSegments(w: Workspace) {
  return (
    w.demand.length +
      pages(w).reduce((n, d) => n + d.rows.length + d.edits.length / 5, 0) >=
    256
  );
}
function remember(part: Part, encoded: Encoded) {
  if (part.items.length) reused.set(part.items[0], { part, encoded });
}
async function background(parts: Part[]) {
  if (
    typeof Worker === 'undefined' ||
    parts.reduce((n, p) => n + p.items.length, 0) < 256
  )
    return encodePieces(parts);
  let worker: Worker;
  try {
    worker = new Worker(new URL('./pieces.worker.ts', import.meta.url), {
      type: 'module',
    });
  } catch {
    return encodePieces(parts);
  }
  return new Promise<Encoded[]>((resolve, reject) => {
    const stop = () => {
      clearTimeout(timer);
      worker.terminate();
    };
    const timer = setTimeout(() => {
      stop();
      reject(Error('保存分块超时，请保留当前编辑内容'));
    }, 60000);
    worker.onmessage = ({ data }) => {
      stop();
      if (data.error) reject(Error(data.error));
      else resolve(data.parts);
    };
    worker.onerror = () => {
      stop();
      reject(Error('分块保存失败，原记录已保留'));
    };
    try {
      worker.postMessage(parts);
    } catch (e) {
      stop();
      reject(e);
    }
  });
}
export async function segmentWorkspace(
  w: Workspace,
  previous: Cache = new Map(),
) {
  const data: Cache = new Map();
  const stage: Part[] = [];
  const mapped = new Map<object, number>();
  const check = (part: Part) => {
    const first = part.items[0];
    const last = reused.get(first);
    const same = (a: Part) =>
      a.kind === part.kind &&
      a.items.length === part.items.length &&
      a.items.every((v, i) => v === part.items[i]);
    if (last && same(last.part)) {
      data.set(last.encoded.id, last.encoded);
      return last.encoded.id;
    }
    const pos = mapped.get(first);
    if (pos !== undefined && same(stage[pos])) return '@' + pos;
    mapped.set(first, stage.length);
    stage.push(part);
    return '@' + (stage.length - 1);
  };
  const parts = (kind: Part['kind'], rows: Part['items'], max: number) => {
    if (rows.length > max) throw Error('下单记录行数或版本超出容量');
    const ids: string[] = [];
    for (let i = 0; i < rows.length; i += pieceSize)
      ids.push(check({ kind, items: rows.slice(i, i + pieceSize) } as Part));
    return ids;
  };
  const index = (d: Draft) => ({
    ...d,
    rows: parts('rows', d.rows, MAX_ROWS),
    edits: parts('edits', d.edits, 30000),
  });
  const root: Index = {
    ...w,
    drafts: w.drafts.map((v) => ({
      ...v,
      draft: index(v.draft),
      versions: v.versions.map(index),
    })),
    lists: w.lists.map(index),
    settings: check({ kind: 'settings', items: [w.settings] }),
    demand: parts('demand', w.demand, 10000),
  };
  const encoded = await background(stage);
  for (const [i, v] of encoded.entries()) {
    const piece = previous.get(v.id) ?? v;
    remember(stage[i], piece);
    data.set(piece.id, piece);
  }
  const lookup = (id: string) =>
    id.startsWith('@') ? encoded[Number(id.slice(1))].id : id;
  const fill = (d: z.infer<typeof draftIndex>) => {
    d.rows = d.rows.map(lookup);
    d.edits = d.edits.map(lookup);
  };
  for (const v of root.drafts) {
    fill(v.draft);
    v.versions.forEach(fill);
  }
  root.lists.forEach(fill);
  root.settings = lookup(root.settings);
  root.demand = root.demand.map(lookup);
  const manifest = JSON.stringify(indexSchema.parse(root));
  const raw = prefix + packOrder(manifest, 16384);
  const size = [...data.values()].reduce(
    (n, v) => n + v.body.length,
    raw.length,
  );
  if (
    size > 24000000 ||
    [...data.values()].reduce((n, v) => n + v.size, manifest.length) > 72000000
  )
    throw Error('草稿空间不足，请先导出并整理过往版本');
  return { raw, data, size };
}
export async function readSegments(raw: string, store: PersistedRecord) {
  if (!raw.startsWith(prefix))
    return {
      value: schemaV1.parse(JSON.parse(unpackOrder(raw))),
      data: new Map<string, Encoded>(),
    };
  const root = indexSchema.parse(
    JSON.parse(unpackOrder(raw.slice(prefix.length))),
  );
  let size = 0;
  const data: Cache = new Map(),
    cache = new Map<string, Part>();
  const read = async (id: string, kind: Part['kind']) => {
    let part = cache.get(id);
    if (!part) {
      const body = store.get(id);
      if (!body) throw Error('草稿明细缺失');
      const { value, encoded } = await decodePiece(id, body);
      size += encoded.size;
      if (size > 72000000) throw Error('草稿内容超限');
      data.set(id, encoded);
      cache.set(id, value);
      remember(value, encoded);
      part = value;
    }
    if (part.kind !== kind) throw Error('草稿分块类型不匹配');
    return part.items;
  };
  async function chunks<T>(ids: string[], kind: Part['kind'], max: number) {
    const rows: T[] = [];
    for (const id of ids) {
      const items = await read(id, kind);
      if (!items.length || rows.length + items.length > max)
        throw Error('分块长度不符合要求');
      rows.push(...(items as T[]));
    }
    return rows;
  }
  const expand = async (d: z.infer<typeof draftIndex>): Promise<Draft> => ({
    ...d,
    rows: await chunks<Row>(d.rows, 'rows', MAX_ROWS),
    edits: await chunks<Edit>(d.edits, 'edits', 30000),
  });
  const drafts: Workspace['drafts'] = [];
  for (const v of root.drafts) {
    const versions: Draft[] = [];
    for (const old of v.versions) versions.push(await expand(old));
    drafts.push({ ...v, draft: await expand(v.draft), versions });
  }
  const lists: Draft[] = [];
  for (const v of root.lists) lists.push(await expand(v));
  const settings = (
    await read(root.settings, 'settings')
  )[0] as Workspace['settings'];
  const value: Workspace = {
    ...root,
    drafts,
    lists,
    settings,
    demand: await chunks(root.demand, 'demand', 10000),
  };
  return { value, data };
}
export function segmentChanges(
  namespace: string,
  expected: string | null,
  old: Cache,
  next: { raw: string; data: Cache },
) {
  const changes: RecordChange[] = [
    { namespace, key: centerKey, expected, value: next.raw },
  ];
  for (const [id, v] of next.data)
    if (!old.has(id))
      changes.push({ namespace, key: id, expected: null, value: v.body });
  for (const [id, v] of old)
    if (!next.data.has(id))
      changes.push({ namespace, key: id, expected: v.body, value: null });
  return changes;
}
