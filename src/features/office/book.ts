import { managedFields } from '../management/records';
import { z } from 'zod';
import { create } from 'zustand';
import {
  assertGeneration,
  connectionKey,
  privateNamespace,
  useKingdeeStore,
} from '@/store/useKingdeeStore';
import {
  createRecord,
  replaceIfCurrent,
  whenHydrated,
  whenPersisted,
} from '@/lib/persistedRecord';
import { insightSchema } from '../insights/registry';

const text = z.string().max(1024);
const stamp = z.string().max(40);
const log = z.object({ at: stamp, body: text, promise: stamp, status: text });
export const ticketSchema = z.object({
  id: text,
  title: text,
  vendor: text,
  bill: text,
  entry: text,
  item: text,
  org: text,
  due: stamp,
  promise: stamp,
  next: stamp,
  status: z.enum(['待联系', '待回复', '已确认', '已延期', '已完成']),
  logs: z.array(log).max(2000),
  created: stamp,
  updated: stamp,
});
export type Ticket = z.infer<typeof ticketSchema>;
const alarm = z.object({
  state: z.enum(['已读', '忽略', '稍后', '完成', '新提醒']),
  until: stamp,
  notified: stamp,
  fingerprint: text,
});
const preference = z.object({
  price: z.number().min(0).max(100000),
  concentration: z.number().min(0).max(100),
  quality: z.number().min(0).max(100),
  repeats: z.number().int().min(2).max(5000),
  days: z.number().int().min(1).max(90),
  grace: z.number().int().min(0).max(30),
  claimsDays: z.number().int().min(0).max(3650),
  desktop: z.boolean(),
  pet: z.boolean(),
  speech: z.boolean(),
  onStart: z.boolean(),
  refreshMinutes: z.number().int().min(0).max(1440),
});
const strings = z.array(text).max(2000);
const dictionary = z
  .string()
  .min(1)
  .max(2048)
  .refine((v) => !['__proto__', 'constructor', 'prototype'].includes(v));
const record = <T extends z.ZodTypeAny>(s: T) => z.record(dictionary, s);
export const officeSchema = z.object({
  ...managedFields,
  version: z.literal(1),
  tickets: z.array(ticketSchema).max(20000),
  alarms: record(alarm),
  prefs: preference,
  pinned: strings,
  hidden: strings,
  recent: strings,
  templates: strings,
  favorites: strings,
  mapping: record(record(text)),
  safety: record(z.number().nonnegative().finite()),
  updated: record(stamp),
  plans: z.array(z.object({ title: text, options: insightSchema })).max(150),
  reports: z
    .array(z.object({ title: text, at: stamp, text: z.string().max(64000) }))
    .max(120),
  screen: z
    .object({
      ids: strings,
      seconds: z.number().int().min(10).max(3600),
      minutes: z.number().int().min(0).max(1440),
      alerts: z.boolean(),
    })
    .optional(),
  schedule: z.array(
    z.enum(['日报', '周报', '月报', '经营日报', '经营周报', '经营月报']),
  ),
});
export type Office = z.infer<typeof officeSchema>;
export function emptyOffice(): Office {
  return {
    version: 1,
    tickets: [],
    alarms: {},
    prefs: {
      price: 8,
      quality: 90,
      concentration: 80,
      repeats: 2,
      days: 3,
      grace: 0,
      claimsDays: 7,
      desktop: false,
      pet: false,
      speech: false,
      onStart: false,
      refreshMinutes: 0,
    },
    pinned: [],
    hidden: [],
    recent: [],
    templates: [],
    favorites: [],
    mapping: {},
    safety: {},
    updated: {},
    plans: [],
    reports: [],
    schedule: [],
  };
}
type State = {
  scope: string;
  book: Office;
  ready: boolean;
  error: string;
  busy: boolean;
};
export const useOffice = create<State>(() => ({
  scope: '',
  book: emptyOffice(),
  ready: false,
  error: '',
  busy: false,
}));
const ctx = () => {
  const s = useKingdeeStore.getState();
  return {
    scope: connectionKey(s),
    generation: s.generation,
    namespace: privateNamespace('procurement-office'),
    online: !!s.sessionId,
    raw: null as string | null,
    tail: Promise.resolve(),
    pending: 0,
  };
};
let active = ctx();
const KEY = 'office-v1';
export function officeSnapshot() {
  const { ready, book, scope, error } = useOffice.getState();
  assertGeneration(active.generation);
  if (
    !ready ||
    error ||
    !active.online ||
    active.pending ||
    scope !== active.scope
  )
    throw new Error('办公记录尚未就绪或仍有未保存的修改');
  return { raw: active.raw, value: book };
}
export const message = (e: unknown) =>
  e instanceof z.ZodError
    ? '记录格式或数量不符合要求，请检查 ' + e.issues[0]?.path.join('.')
    : e instanceof Error
      ? e.message
      : String(e);
export function reloadOffice() {
  const target = ctx();
  active = target;
  useOffice.setState({
    scope: target.scope,
    ready: !target.online,
    busy: false,
    error: '',
    book: emptyOffice(),
  });
  if (!target.online) return;
  void whenPersisted(target.namespace)
    .catch(() => {})
    .then(() => whenHydrated(target.namespace))
    .then(() => {
      if (target !== active) return;
      target.raw = createRecord(target.namespace).get(KEY);
      const book = target.raw
        ? officeSchema.parse(JSON.parse(target.raw))
        : emptyOffice();
      useOffice.setState({ ready: true, book });
    })
    .catch((e) => {
      if (target === active)
        useOffice.setState({
          error: '办公数据读取失败，已保留原记录。' + message(e),
        });
    });
}
export function updateOffice(
  change: (d: Office) => void,
  expected = active.generation,
) {
  const t = active;
  t.pending++;
  useOffice.setState({ busy: true });
  const save = t.tail.then(async () => {
    assertGeneration(expected);
    if (t !== active || !useOffice.getState().ready)
      throw new Error('当前办公数据尚未就绪');
    const draft = structuredClone(useOffice.getState().book);
    change(draft);
    const book = officeSchema.parse(draft);
    if (t.online) {
      const value = JSON.stringify(book);
      if (
        value !== t.raw &&
        !(await replaceIfCurrent(createRecord(t.namespace), KEY, t.raw, value))
      )
        throw new Error('办公记录已在其他窗口修改，请重新读取');
      t.raw = value;
    }
    assertGeneration(expected);
    if (t === active) useOffice.setState({ book, error: '' });
  });
  t.tail = save
    .catch((e) => {
      if (t === active) useOffice.setState({ error: message(e) });
    })
    .finally(() => {
      t.pending--;
      if (!t.pending && t === active) useOffice.setState({ busy: false });
    });
  return save;
}
export function editOffice(change: (d: Office) => void) {
  void updateOffice(change).catch(() => {});
}
export function toggle(entries: string[], id: string) {
  return entries.includes(id)
    ? entries.filter((v) => v !== id)
    : [id, ...entries].slice(0, 2000);
}
export function touch(id: string) {
  if (useOffice.getState().ready)
    editOffice((d) => {
      d.recent = [id, ...d.recent.filter((v) => v !== id)].slice(0, 24);
    });
}
useKingdeeStore.subscribe((s, p) => {
  if (connectionKey(s) !== connectionKey(p)) reloadOffice();
});
reloadOffice();
