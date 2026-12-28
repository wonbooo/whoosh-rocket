import { z } from 'zod';
import {
  useKingdeeStore,
  assertGeneration,
  identityKey,
  privateNamespace,
} from '@/store/useKingdeeStore';
import {
  commitRecords,
  createRecord,
  recordKeys,
  whenHydrated,
  whenPersisted,
} from '@/lib/persistedRecord';
import { registerPendingWork } from '@/lib/usePendingWork';
import type { RecordChange } from '@/lib/db';
import {
  accountTag,
  businessSnapshot,
  parseBackup,
  createBackup,
  preserveChoices,
  totals,
} from './backup';
import { maxEncrypted, openBackup, sealBackup } from './vault';
import { receiptChanges } from './receiptRestore';
import { decodeBatch } from '../orders/batchValidation';
import {
  batchNamespace,
  writingOrders,
  refreshBatchHistory,
  listBatches,
} from '../orders/batches';
import { schemaV1 } from '../procurement/model';
import {
  currentWorkspace,
  loadWorkspace,
  prepareWorkspaceRestore,
} from '../procurement/workspace';
import { packOrder, unpackOrder } from '../procurement/storage';
import {
  attachmentContent,
  attachmentNs,
  checksum,
  decode,
  encode,
  fileType,
} from '../supply/attachments';
import { parseBook } from '../supply/records';
import { keys } from '../supply/catalog';
import { supplyLoad, supplyKey, supplySnapshot } from '../supply/store';
import { loadTriggers, triggerSchema } from '../supply/triggers';
import { orderGuard } from '../team/orderGuard';
import { loadWorkspace as reloadAnalysis } from '../analysis/store';
import { encodeWorkspace, WORKSPACE_KEY } from '../analysis/storage';
import { persistAppearance, useAppearance } from '@/theme/appearance';
import { reloadOffice } from './book';
import { saveFile } from '@/lib/saveFile';
import { savedCheck } from './compatibility';

const archive = z
  .object({
    version: z.literal(1),
    format: z.literal('whoosh-private'),
    at: z.string().datetime(),
    tag: z.string().length(64),
    guard: z.string().uuid().optional(),
    business: z.unknown(),
    workspace: schemaV1,
    supply: z.unknown(),
    batches: z.array(z.unknown()).max(10000),
    events: triggerSchema,
    compatibility: savedCheck,
    blobs: z
      .array(
        z
          .object({
            id: z.string().uuid(),
            data: z.string().min(1).max(11200000),
          })
          .strict(),
      )
      .max(2000),
  })
  .strict();
const ensureIdle = (gen: number) => {
  assertGeneration(gen);
  if (!identityKey(useKingdeeStore.getState()))
    throw Error('连接后可使用加密业务备份');
  if (writingOrders()) throw Error('单据仍在处理中，请等待回执');
};
const key = 'latest';
async function readContext(gen: number) {
  ensureIdle(gen);
  const batches = batchNamespace(),
    compat = privateNamespace('compatibility');
  await Promise.all(
    [batches, compat].map(async (n) => {
      await whenPersisted(n);
      await whenHydrated(n);
    }),
  );
  const [workspace, events, , guard] = await Promise.all([
    currentWorkspace(),
    loadTriggers(),
    supplyLoad(),
    orderGuard(),
  ]);
  ensureIdle(gen);
  const office = businessSnapshot(),
    supply = supplySnapshot(),
    current = new Map<string, string>();
  const store = createRecord(batches);
  for (const id of recordKeys(batches)) {
    const raw = store.get(id);
    if (!raw) throw Error('本机回执无法完整读取');
    current.set(id, raw);
  }
  const raw = createRecord(compat).get(key);
  return {
    office,
    supply,
    workspace,
    batches,
    current,
    events,
    guard,
    compat,
    raw,
  };
}
function validateSnapshot(
  c: Awaited<ReturnType<typeof readContext>>,
  gen: number,
) {
  ensureIdle(gen);
  const fresh = businessSnapshot();
  if (
    fresh.identity !== c.office.identity ||
    fresh.workspace.raw !== c.office.workspace.raw ||
    fresh.office.raw !== c.office.office.raw ||
    supplySnapshot().raw !== c.supply.raw ||
    createRecord(c.compat).get(key) !== c.raw ||
    c.events.record.get('log') !== c.events.raw ||
    recordKeys(c.batches).length !== c.current.size
  )
    throw Error('本机内容已变更，请重新预览');
  const store = createRecord(c.batches);
  for (const [id, value] of c.current)
    if (store.get(id) !== value) throw Error('批次回执已更新，请重新预览');
}
export async function createPrivateBackup(
  pass: string,
  progress: (n: number) => void = () => {},
  signal?: AbortSignal,
) {
  const gen = useKingdeeStore.getState().generation;
  await (await import('../team/orderPolicy')).requireCapability('export');
  const c = await readContext(gen);
  signal?.throwIfAborted();
  progress(10);
  const business = await createBackup(true);
  await parseBackup(JSON.stringify(business), c.office.identity);
  const blobs: { id: string; data: string }[] = [];
  let size = 0;
  for (const v of c.supply.value.files) {
    signal?.throwIfAborted();
    size += v.size;
    if (size > 68 * 1024 * 1024)
      throw Error('附件总计超过 68 MB，请先整理后再备份');
    blobs.push({ id: v.id, data: encode(await attachmentContent(v, gen)) });
    progress(12 + (blobs.length * 35) / c.supply.value.files.length);
  }
  const batches = listBatches();
  const data = archive.parse({
    format: 'whoosh-private',
    version: 1,
    at: business.at,
    guard: c.guard?.space,
    tag: await accountTag(c.office.identity),
    business,
    workspace: c.workspace,
    supply: parseBook(c.supply.value),
    events: c.events.rows,
    compatibility: c.raw ? JSON.parse(c.raw) : [],
    blobs,
    batches,
  });
  signal?.throwIfAborted();
  progress(54);
  const raw = JSON.stringify(data);
  if (new TextEncoder().encode(raw).length > maxEncrypted)
    throw Error('备份原文超过 96 MB，请先整理草稿历史及附件');
  const bytes = await sealBackup(packOrder(raw), pass);
  progress(92);
  signal?.throwIfAborted();
  if (c.workspace !== (await currentWorkspace()))
    throw Error('草稿已变化，请重新备份');
  validateSnapshot(c, gen);
  return bytes;
}
export function downloadPrivateBackup(pass: string) {
  const gen = useKingdeeStore.getState().generation;
  return saveFile(
    '咻咻小火箭-加密业务备份-' +
      new Date().toISOString().slice(0, 10) +
      '.wrbackup',
    async (signal, progress) =>
      new Blob([await createPrivateBackup(pass, progress, signal)], {
        type: 'application/octet-stream',
      }),
    () => ensureIdle(gen),
  );
}

export async function preparePrivateRestore(
  bytes: Uint8Array<ArrayBuffer>,
  pass: string,
) {
  const gen = useKingdeeStore.getState().generation;
  ensureIdle(gen);
  const scope = identityKey(useKingdeeStore.getState());
  await (await import('../team/orderPolicy')).requireCapability('restore');
  const content = await openBackup(bytes, pass);
  const data = archive.parse(JSON.parse(unpackOrder(content)));
  if (data.tag !== (await accountTag(scope)))
    throw Error('仅限原服务器、账套、组织和用户恢复');
  const business = await parseBackup(JSON.stringify(data.business), scope);
  if (!business.records) throw Error('缺少分析与办公工作区');
  const supply = parseBook(data.supply);
  const batches = data.batches.map((v) => decodeBatch(JSON.stringify(v)));
  const c = await readContext(gen);
  if (data.guard && data.guard !== c.guard?.space)
    throw Error('原备份启用了团队防重，请先关联原团队');
  const incoming = new Map(data.blobs.map((f) => [f.id, f.data]));
  if (
    incoming.size !== data.blobs.length ||
    new Set(supply.files.map((f) => f.id)).size !== supply.files.length ||
    supply.files.length !== incoming.size
  )
    throw Error('附件重复或缺失');
  const changes: RecordChange[] = [];
  const office = c.office;
  const workspace = business.records.workspace,
    book = preserveChoices(business.records.office, office.office.value);
  const analysis = encodeWorkspace(
    workspace,
    office.workspace.value,
    office.workspace.raw,
  );
  const body = packOrder(JSON.stringify(supply));
  if (body.length > 24e6) throw Error('供应资料超过本机可用容量');
  changes.push(
    {
      namespace: office.workspace.namespace,
      key: WORKSPACE_KEY,
      expected: office.workspace.raw,
      value: analysis,
    },
    {
      namespace: 'procurement-office@' + scope,
      key: 'office-v1',
      expected: office.office.raw,
      value: JSON.stringify(book),
    },
    {
      namespace: c.supply.ns,
      key: supplyKey,
      expected: c.supply.raw,
      value: body,
    },
    {
      namespace: c.compat,
      key,
      expected: c.raw,
      value: JSON.stringify(data.compatibility),
    },
  );
  for (const file of supply.files) {
    const value = incoming.get(file.id);
    if (!value) throw Error('缺少附件内容');
    const raw = decode(value);
    if (
      raw.length !== file.size ||
      file.type !== fileType(file.name, raw) ||
      file.digest !== (await checksum(raw))
    )
      throw Error('附件校验失败');
    ensureIdle(gen);
    const namespace = attachmentNs(file.id);
    await whenHydrated(namespace);
    const expected = createRecord(namespace).get('data');
    if (expected !== null && expected !== value)
      throw Error('同编号附件内容冲突，未覆盖原文件');
    changes.push({ namespace, key: 'data', expected, value });
  }
  const events = [
    ...new Map(
      [...data.events, ...c.events.rows].map((e) => [e.id, e]),
    ).values(),
  ]
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, 5000);
  changes.push({
    namespace: privateNamespace('rule-events'),
    key: 'log',
    expected: c.events.raw,
    value: packOrder(JSON.stringify(events)),
  });
  const receipt = receiptChanges(scope, c.current, batches);
  const used = new Set(
    [...batches, ...listBatches()].flatMap((b) =>
      b.center ? [b.center.draft.id] : [],
    ),
  );
  for (const d of data.workspace.drafts)
    if (used.has(d.draft.id)) d.archived = true;
  if (used.has(data.workspace.active)) data.workspace.active = '';
  if (c.workspace !== (await currentWorkspace()))
    throw Error('草稿已变更，请重新预览');
  changes.push(
    ...(await prepareWorkspaceRestore(data.workspace)),
    ...receipt.changes,
  );
  validateSnapshot(c, gen);
  const counts = (
    w: typeof workspace,
    b: typeof book,
    d: typeof data.workspace,
    s: typeof supply,
  ) => [
    ...totals(w, b),
    d.drafts.length,
    d.lists.length,
    d.demand.length,
    d.settings.offers.length,
    d.settings.budgets.length,
    keys.reduce((n, k) => n + s.data[k].length, 0),
    s.rules.length,
    s.files.length,
  ];
  const now = counts(
      office.workspace.value,
      office.office.value,
      c.workspace,
      c.supply.value,
    ),
    after = counts(workspace, book, data.workspace, supply);
  const names = [
    '看板',
    '数据集',
    '个人模板',
    '跟单与待办',
    '报告',
    '计划',
    '字段映射',
    '安全库存',
    '下单草稿',
    '常用清单',
    '需求池',
    '报价与合同',
    '预算',
    '供应资料行',
    '规则',
    '附件',
  ];
  return {
    generation: gen,
    at: data.at,
    changes,
    receipt,
    c,
    items: names.map((name, i) => ({ name, before: now[i], after: after[i] })),
    appearance: business.appearance,
    prior: useAppearance.getState().saved,
  };
}
export type RestorePlan = Awaited<ReturnType<typeof preparePrivateRestore>>;
export async function restorePrivateBackup(plan: RestorePlan, theme: boolean) {
  const { generation: gen, c, changes, receipt } = plan;
  const { requireCapability } = await import('../team/orderPolicy');
  await requireCapability('restore');
  await requireCapability('rules');
  if (receipt.conflicts.length)
    throw Error('存在批次历史冲突，已停止恢复，请先核对原分组');
  const valid = () => {
    if (theme && plan.prior !== useAppearance.getState().saved)
      throw Error('外观已变动，请重新预览');
    validateSnapshot(c, gen);
  };
  valid();
  if (
    c.workspace !== (await currentWorkspace()) ||
    (await orderGuard())?.space !== c.guard?.space
  )
    throw Error('下单记录或团队防重已变动，请重新预览');
  const release = registerPendingWork('恢复加密业务备份');
  try {
    const ok = await commitRecords(
      changes,
      [{ namespace: c.batches, keys: [...c.current.keys()] }],
      valid,
    );
    ensureIdle(gen);
    if (!ok) throw Error('另一窗口已修改本机记录，已停止恢复');
    reloadAnalysis();
    reloadOffice();
    refreshBatchHistory();
    try {
      await Promise.all([loadWorkspace(true), supplyLoad(true)]);
      assertGeneration(gen);
      if (theme) persistAppearance(plan.appearance, true);
    } catch {
      throw Error(
        '业务资料已恢复，部分视图或外观未能刷新，请重新打开工作区核对',
      );
    }
  } finally {
    release();
  }
}
