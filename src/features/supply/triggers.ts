import type { Checked } from '../procurement/gate';
import { updateOffice } from '../office/book';
import {
  useKingdeeStore,
  privateNamespace,
  assertGeneration,
} from '@/store/useKingdeeStore';
import {
  replaceIfCurrent,
  whenHydrated,
  createRecord,
} from '@/lib/persistedRecord';
import { packOrder, unpackOrder } from '../procurement/storage';
import { z } from 'zod';
export const triggerSchema = z
  .array(
    z.object({
      id: z.string(),
      at: z.string(),
      actor: z.string(),
      draft: z.string(),
      title: z.string(),
      hits: z.number(),
      action: z.string(),
      version: z.number(),
      details: z.string(),
    }),
  )
  .max(5000);
const key = 'log';
export async function loadTriggers() {
  const ns = privateNamespace('rule-events'),
    gen = useKingdeeStore.getState().generation;
  await whenHydrated(ns);
  assertGeneration(gen);
  const record = createRecord(ns),
    raw = record.get(key);
  return {
    record,
    raw,
    rows: raw ? triggerSchema.parse(JSON.parse(unpackOrder(raw))) : [],
  };
}
export async function recordTriggers(a: Checked, actor: string, gen: number) {
  const { rows, raw, record } = await loadTriggers();
  assertGeneration(gen);
  const map = new Map(a.draft.rows.map((r) => [r.id, r]));
  const now = new Date().toISOString(),
    todo = a.check.triggers.filter((v) => v.action === '创建待办');
  if (todo.length)
    await updateOffice((o) => {
      const seen = new Set(o.tickets.map((v) => v.id));
      for (const hit of todo) {
        const id = ['rule', a.draft.id, hit.rule, hit.row, hit.version].join(
          '-',
        );
        const r = map.get(hit.row);
        if (!r || seen.has(id)) continue;
        o.tickets.unshift({
          id,
          title: hit.title,
          vendor: r.supplier,
          bill: r.ref,
          item: r.material,
          entry: r.entry,
          org: a.live.org,
          due: r.due,
          promise: '',
          next: a.live.day,
          status: '待联系',
          logs: [
            {
              at: now,
              body: hit.detail.slice(0, 1000),
              promise: '',
              status: '待联系',
            },
          ],
          created: now,
          updated: now,
        });
        seen.add(id);
      }
    }, gen);
  const groups = new Map<string, typeof a.check.triggers>();
  for (const hit of a.check.triggers) {
    const group = groups.get(hit.rule) ?? [];
    group.push(hit);
    groups.set(hit.rule, group);
  }
  let changed = false;
  for (const [rule, list] of groups) {
    const id = a.fingerprint + '/' + rule;
    if (rows.some((v) => v.id === id)) continue;
    changed = true;
    const { title, version, action } = list[0];
    rows.unshift({
      id,
      at: now,
      actor,
      draft: a.draft.title,
      title,
      version,
      action,
      hits: list.length,
      details: list
        .slice(0, 10)
        .map((t) => (map.get(t.row)?.material || '') + ' · ' + t.detail)
        .join('\n')
        .slice(0, 2048),
    });
  }
  assertGeneration(gen);
  if (
    changed &&
    !(await replaceIfCurrent(
      record,
      key,
      raw,
      packOrder(JSON.stringify(rows.slice(0, 5000))),
    ))
  )
    throw Error('规则执行记录已变化，请重新核验');
}
