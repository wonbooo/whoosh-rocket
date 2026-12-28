import { z } from 'zod';
import {
  identityKey,
  assertGeneration,
  useKingdeeStore,
} from '@/store/useKingdeeStore';
import {
  useAppearance,
  appearanceSchema,
  persistAppearance,
  type Appearance,
} from '@/theme/appearance';
import { verifyWorkspace, validateDependencies } from '../analysis/validation';
import { workspaceSnapshot, loadWorkspace } from '../analysis/store';
import { encodeWorkspace, type AnalysisWorkspace } from '../analysis/storage';
import {
  officeSnapshot,
  reloadOffice,
  officeSchema,
  type Office,
} from './book';
import { restoreOfficePair } from '@/lib/persistedRecord';
import { download } from './files';
import { safeKey } from '../insights/sources';
import { navigation } from './routes';

const maxBytes = 16 * 1024 * 1024;
const envelope = z
  .object({
    format: z.literal('whoosh-office'),
    version: z.literal(1),
    at: z.string().datetime(),
    appearance: appearanceSchema,
    records: z
      .object({
        scope: z.string().length(64),
        workspace: z.unknown(),
        office: officeSchema,
      })
      .strict()
      .optional(),
  })
  .strict();
type Records = { scope: string; workspace: AnalysisWorkspace; office: Office };
export type Bundle = {
  format: 'whoosh-office';
  version: 1;
  at: string;
  appearance: Appearance;
  records?: Records;
};
export async function accountTag(id: string) {
  if (!id) throw new Error('请先连接需要备份或恢复的账套');
  const hash = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(id),
  );
  return Array.from(new Uint8Array(hash), (n) =>
    n.toString(16).padStart(2, '0'),
  ).join('');
}
function validateRecords(raw: unknown, office: Office) {
  const workspace = verifyWorkspace(raw);
  for (const d of workspace.dashboards)
    validateDependencies(workspace.datasets, d.widgets, d.filters);
  for (const t of workspace.savedTemplates)
    validateDependencies(t.datasets, t.widgets, t.filters);
  if (
    Object.values(office.mapping).some((fields) =>
      Object.values(fields).some((v) => !!v && !safeKey(v)),
    )
  )
    throw new Error('备份中的字段映射无效');
  if (new Set(office.tickets.map((t) => t.id)).size !== office.tickets.length)
    throw new Error('备份包含重复的跟单或待办记录');
  return workspace;
}
export async function parseBackup(raw: string, id: string): Promise<Bundle> {
  if (new TextEncoder().encode(raw).length > maxBytes)
    throw new Error('备份超过 16 MB');
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    throw new Error('无法读取当前 JSON 文件');
  }
  const data = envelope.safeParse(json);
  if (!data.success)
    throw new Error(
      '备份格式、版本或内容异常，请核对文件。' +
        data.error.issues[0]?.path.join('.'),
    );
  const { records, ...base } = data.data;
  if (!records) return base;
  if (records.scope !== (await accountTag(id)))
    throw new Error('账号不匹配，请连接原服务器、账套、组织和用户后再恢复');
  return {
    ...base,
    records: {
      ...records,
      workspace: validateRecords(records.workspace, records.office),
    },
  };
}
export function businessSnapshot() {
  const state = useKingdeeStore.getState(),
    identity = identityKey(state);
  const workspace = workspaceSnapshot(),
    office = officeSnapshot();
  if (!identity || workspace.namespace !== 'analysis@' + identity)
    throw new Error('连接已变化，请重新读取');
  return { workspace, office, identity };
}
export async function createBackup(includeBusiness: boolean): Promise<Bundle> {
  const generation = useKingdeeStore.getState().generation;
  const base: Bundle = {
    format: 'whoosh-office',
    version: 1,
    at: new Date().toISOString(),
    appearance: appearanceSchema.parse(useAppearance.getState().saved),
  };
  if (!includeBusiness) return base;
  const { workspace, office, identity } = businessSnapshot();
  const scope = await accountTag(identity);
  const book = officeSchema.parse(office.value);
  assertGeneration(generation);
  return {
    ...base,
    records: {
      scope,
      office: book,
      workspace: validateRecords(workspace.value, book),
    },
  };
}
export async function downloadBackup(includeBusiness: boolean) {
  const generation = useKingdeeStore.getState().generation;
  const b = await createBackup(includeBusiness);
  const blob = new Blob([JSON.stringify(b)], { type: 'application/json' });
  if (blob.size > maxBytes)
    throw new Error('数据超过 16 MB，建议分别导出报表、看板模板和外观');
  await download(
    '咻咻小火箭-' +
      (b.records ? '工作区' : '外观') +
      '-' +
      b.at.slice(0, 10) +
      '.json',
    blob,
    generation,
  );
}
export function preserveChoices(incoming: Office, current: Office) {
  const book = structuredClone(incoming);
  const { desktop, pet, speech, onStart, refreshMinutes } = current.prefs;
  Object.assign(book.prefs, { desktop, pet, speech, onStart, refreshMinutes });
  book.schedule = current.schedule.slice();
  const links = new Set(navigation.map((n) => n.to));
  book.pinned = Array.from(new Set(book.pinned)).filter((path) =>
    links.has(path),
  );
  book.hidden = Array.from(new Set(book.hidden)).filter(
    (path) => links.has(path) && !['/', '/work/settings'].includes(path),
  );
  return book;
}

export async function prepareRestore(file: File) {
  if (file.size > maxBytes) throw new Error('请使用不超过 16 MB 的备份');
  const initial = useKingdeeStore.getState();
  const data = await parseBackup(await file.text(), identityKey(initial));
  assertGeneration(initial.generation);
  const current = data.records ? businessSnapshot() : undefined;
  return {
    data,
    current,
    generation: initial.generation,
    appearance: useAppearance.getState().saved,
  };
}
export type Preview = Awaited<ReturnType<typeof prepareRestore>>;
export function totals(workspace: AnalysisWorkspace, b: Office) {
  return [
    workspace.dashboards.length,
    workspace.datasets.length,
    workspace.savedTemplates.length,
    b.tickets.length,
    b.reports.length,
    b.plans.length,
    Object.keys(b.mapping).length,
    Object.keys(b.safety).length,
  ];
}
export async function applyRestore(p: Preview, withTheme: boolean) {
  const {
    current,
    generation,
    data: { records, appearance },
  } = p;
  assertGeneration(generation);
  if (withTheme && useAppearance.getState().saved !== p.appearance)
    throw new Error('预览后外观已经改变，请重新选择备份');
  if (records && current) {
    await (await import('../team/orderPolicy')).requireCapability('restore');
    assertGeneration(generation);
    const fresh = businessSnapshot();
    if (
      fresh.identity !== current.identity ||
      fresh.workspace.raw !== current.workspace.raw ||
      fresh.office.raw !== current.office.raw
    )
      throw new Error('预览后记录已变化，请重新选择备份');
    const book = preserveChoices(records.office, fresh.office.value);
    const restored = await restoreOfficePair(
      fresh.identity,
      {
        expected: fresh.workspace.raw,
        value: encodeWorkspace(
          records.workspace,
          fresh.workspace.value,
          fresh.workspace.raw,
        ),
      },
      { expected: fresh.office.raw, value: JSON.stringify(book) },
    );
    assertGeneration(generation);
    loadWorkspace();
    reloadOffice();
    if (!restored) throw new Error('另一窗口已更新配置，已取消恢复并重新读取');
  }
  if (withTheme) {
    try {
      persistAppearance(appearance, true);
    } catch {
      throw new Error(
        (records ? '工作区已恢复。' : '') + '无法保存外观，请检查本机存储空间',
      );
    }
  }
}
