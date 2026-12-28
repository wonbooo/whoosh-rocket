import { verifySelection, restrictDocument, type Selection } from './related';
import { kingdeeApi } from '@/apis/kingdee/api';
import {
  collectPages,
  IncompleteQueryError,
  queryGuard,
} from '@/apis/kingdee/pagination';
import { useKingdeeStore } from '@/store/useKingdeeStore';
import { businessDay } from '@/lib/businessDate';
import { parseCatalog, type FieldCatalog } from '../analysis/catalog';
import { sources, sourceIds, type SourceId } from './sources';
import { planFor, filterOf, MappingError } from './plan';
import { parseRows, identify, type Reading } from './rows';
import { sceneById, scenarios } from './registry';
import { scenarioSchema, sceneRange, type ScenarioSettings } from './settings';
import type { Scenario } from './definition';

const budget = 60000;
export type Progress = (info: string) => void;
export interface Run extends Reading {
  day: string;
  org: string;
  demo: boolean;
  options: ScenarioSettings;
  exact?: string;
  generation?: number;
  single?: boolean;
  perSource: { source: SourceId; count: number; omitted: number }[];
}
function context(signal: AbortSignal) {
  const { sessionId, orgId, generation } = useKingdeeStore.getState();
  if (!sessionId || !orgId || !Number.isSafeInteger(orgId) || orgId < 1)
    throw new Error('请先连接金蝶并选择当前组织');
  const guard = queryGuard(signal);
  const check = () => {
    guard();
    const s = useKingdeeStore.getState();
    if (orgId !== s.orgId || s.sessionId !== sessionId)
      throw new Error('当前连接已变化，请重新查询');
  };
  check();
  return { orgId, check, generation };
}
const failure = (label: string, cause?: unknown) => {
  const detail = cause instanceof Error ? cause.message : '';
  if (/无权限|没有权限|权限不足|未授权|无权访问/.test(detail))
    return new Error(label + '权限受限，请核对当前组织和查询权限。');
  if (
    /模块.*(?:未启用|未使用|未购买|没有启用)|(?:未启用|没有启用|未使用).*模块/.test(
      detail,
    )
  )
    return new Error(label + '模块不可用，请核对启用范围。');
  return new Error(
    label + '读取失败，请检查连接、组织权限和来源字段。未使用部分结果。',
  );
};
async function catalogFor(form: string, label: string, signal: AbortSignal) {
  try {
    const meta = parseCatalog(
      form,
      await kingdeeApi.queryMetadata(form, signal),
    );
    if (!meta.fields.length) throw new Error();
    return meta;
  } catch {
    signal.throwIfAborted();
    throw new MappingError(label + '无法读取字段，请核对表单版本和查询权限');
  }
}
export async function readScenario(
  options: ScenarioSettings,
  signal: AbortSignal,
  onProgress?: Progress,
  exact?: string,
  probe = false,
  verifyEnd = false,
): Promise<Run> {
  return execute(
    options,
    signal,
    onProgress,
    exact,
    probe,
    undefined,
    verifyEnd,
  );
}
// Reuse field definitions only within one scan. Keep the session guard and
// re-read every row, even when two scenes refer to the same document.
export function createScenarioScan(signal: AbortSignal) {
  const { check } = context(signal);
  const catalogs = new Map<string, FieldCatalog>();
  return async (options: ScenarioSettings, onProgress?: Progress) => {
    check();
    return execute(
      options,
      signal,
      onProgress,
      undefined,
      false,
      undefined,
      true,
      catalogs,
    );
  };
}
export async function readRelated(
  selection: Selection,
  target: Scenario,
  signal: AbortSignal,
  onProgress?: Progress,
) {
  return execute(
    { id: target.id, horizon: selection.run.options.horizon },
    signal,
    onProgress,
    undefined,
    false,
    selection,
  );
}
async function execute(
  options: ScenarioSettings,
  signal: AbortSignal,
  onProgress?: Progress,
  exact?: string,
  probe = false,
  selection?: Selection,
  verifyEnd = false,
  catalogs?: Map<string, FieldCatalog>,
): Promise<Run> {
  const { orgId, check, generation } = context(signal);
  const o = scenarioSchema.parse(options),
    scene = sceneById(o.id)!;
  const ref = selection
    ? verifySelection(selection, scene, orgId, generation)
    : undefined;
  const day = businessDay(),
    range = ref ? undefined : sceneRange(o, day);
  const run: Run = {
    rows: [],
    omitted: 0,
    org: String(orgId),
    options: o,
    day,
    generation,
    demo: false,
    single: !!ref,
    exact: ref?.bill ?? exact?.trim(),
    perSource: [],
  };
  let remaining = budget;
  for (const id of scene.sources) {
    check();
    const s = sources[id],
      label = s.label;
    onProgress?.('核对' + label + '字段');
    const saved = catalogs?.get(s.form);
    const catalog = saved ?? (await catalogFor(s.form, label, signal));
    check();
    if (!saved) catalogs?.set(s.form, catalog);
    const plan = planFor(scene, id, catalog, orgId, range, exact);
    const p = ref ? restrictDocument(plan, ref) : plan;
    const request = async (startRow: number, limit: number) => {
      check();
      onProgress?.(
        '读取' +
          label +
          ' · 已取 ' +
          (run.rows.length + startRow).toLocaleString('zh-CN') +
          ' 行',
      );
      try {
        const page = await kingdeeApi.queryBill<unknown>({
          formId: s.form,
          fieldKeys: p.keys.join(','),
          filterString: filterOf(p),
          orderString: p.order,
          limit,
          startRow,
          topCount: probe ? limit : 0,
          signal,
        });
        check();
        return page;
      } catch (e) {
        check();
        throw failure(label, e);
      }
    };
    if (remaining <= 0) throw new IncompleteQueryError(budget, label);
    const page = probe
      ? { rows: (await request(0, 3)).rows, exhausted: true }
      : await collectPages(request, {
          pageSize: 1500,
          maxRows: remaining,
          source: label,
          identity: identify(p),
          verifyEnd,
          check,
        });
    check();
    if (!page.exhausted)
      throw new IncompleteQueryError(
        budget - remaining + page.rows.length,
        label,
      );
    remaining -= page.rows.length;
    const r = parseRows(scene, p, page.rows, day, o.horizon ?? 30);
    for (const row of r.rows) run.rows.push(row);
    run.omitted += r.omitted;
    run.perSource.push({
      source: id,
      count: r.rows.length,
      omitted: r.omitted,
    });
  }
  check();
  return run;
}

export const businessForms = Array.from(
  new Set(sourceIds.map((id) => sources[id].form)),
).map((form) => {
  const ids = sourceIds.filter((id) => sources[id].form === form);
  return {
    form,
    ids,
    label: sources[ids[0]].label.split(' · ')[0],
    scenes: scenarios.filter((x) => x.sources.some((id) => ids.includes(id))),
  };
});
export type FormSummary = (typeof businessForms)[number];
export interface Coverage {
  state: 'sample' | 'empty' | 'denied' | 'unavailable';
  issues: { name: string; reason: string }[];
}
export function mappingProblems(
  scene: Scenario,
  ids: SourceId[],
  catalog: FieldCatalog,
  org: number,
) {
  const issues: Coverage['issues'] = [];
  for (const id of ids.filter((id) => scene.sources.includes(id))) {
    try {
      planFor(scene, id, catalog, org);
    } catch (e) {
      issues.push({
        name: scene.name,
        reason: e instanceof MappingError ? e.message : '需核对字段',
      });
    }
  }
  return issues;
}
// Only the current organization key is requested. No sample values are retained.
export async function checkForm(
  spec: FormSummary,
  signal: AbortSignal,
): Promise<Coverage> {
  const { orgId, check } = context(signal);
  if (!businessForms.includes(spec)) throw new Error('未登记的表单');
  let meta: FieldCatalog;
  try {
    meta = await catalogFor(spec.form, spec.label, signal);
  } catch {
    check();
    return { state: 'unavailable', issues: [] };
  }
  check();
  const issues = spec.scenes.flatMap((scene) =>
    mappingProblems(scene, spec.ids, meta, orgId),
  );
  const org = sources[spec.ids[0]].org;
  if (!meta.fields.some((f) => f.key.toLowerCase() === org.toLowerCase()))
    return { state: 'unavailable', issues };
  try {
    const { rows } = await kingdeeApi.queryBill({
      formId: spec.form,
      fieldKeys: org,
      filterString: org + ' = ' + orgId,
      topCount: 1,
      limit: 1,
      startRow: 0,
      signal,
    });
    check();
    if (
      rows.some(
        (r) =>
          !Array.isArray(r) || r.length !== 1 || String(r[0]) !== String(orgId),
      )
    )
      throw new Error();
    return { state: rows.length ? 'sample' : 'empty', issues };
  } catch {
    check();
    return { state: 'denied', issues };
  }
}
