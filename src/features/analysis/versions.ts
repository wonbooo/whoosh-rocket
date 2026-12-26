import { boardExport, readBoardExport, type BoardExport } from './normalize';
import type { AnalysisWorkspace } from './storage';
import { instantiateImportedBoard } from './templates';
import { verifyWorkspace } from './validation';
// 对象键的顺序不影响配置，数组顺序（图表、字段等）需要保留。
function equivalent(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (
    a === null ||
    b === null ||
    typeof a !== 'object' ||
    typeof b !== 'object'
  )
    return false;
  if (Array.isArray(a) || Array.isArray(b))
    return (
      Array.isArray(a) &&
      Array.isArray(b) &&
      a.length === b.length &&
      a.every((v, i) => equivalent(v, b[i]))
    );
  const left = a as Record<string, unknown>,
    right = b as Record<string, unknown>;
  const keys = (x: Record<string, unknown>) =>
    Object.keys(x).filter((k) => x[k] !== undefined);
  const names = keys(left);
  return (
    names.length === keys(right).length &&
    names.every((k) => Object.hasOwn(right, k) && equivalent(left[k], right[k]))
  );
}
type Revision = { id: string; at: string; board: BoardExport };
export function history(raw: string | null): Revision[] {
  if (!raw) return [];
  const data = JSON.parse(raw).history;
  if (!Array.isArray(data)) return [];
  return data
    .filter(
      (r): r is Revision =>
        typeof r?.id === 'string' &&
        typeof r?.at === 'string' &&
        r?.board?.kind === 'whoosh-board' &&
        typeof r.board.name === 'string',
    )
    .slice(0, 128);
}
export function keepHistory(
  raw: string | null,
  previous: AnalysisWorkspace | null,
  current: AnalysisWorkspace,
  at = new Date().toISOString(),
) {
  const records: Revision[] = [];
  if (previous) {
    const boards = new Map(current.dashboards.map((b) => [b.id, b]));
    for (const b of previous.dashboards) {
      const next = boards.get(b.id);
      if (next === b && previous.datasets === current.datasets) continue;
      const before = boardExport(b, previous.datasets);
      if (next && equivalent(before, boardExport(next, current.datasets)))
        continue;
      records.push({ id: b.id, board: before, at });
    }
  }
  const counts = new Map<string, number>();
  const out: Revision[] = [];
  let bytes = 0;
  for (const entry of [...records, ...history(raw)]) {
    const count = counts.get(entry.id) ?? 0;
    if (count >= 20) continue;
    const length = new TextEncoder().encode(JSON.stringify(entry)).length;
    if (length > 2000000 || length + bytes > 4000000) continue;
    bytes += length;
    out.push(entry);
    counts.set(entry.id, count + 1);
    if (out.length === 128) break;
  }
  return out;
}
export function compareBoards(old: BoardExport, next: BoardExport) {
  const changes: string[] = [];
  if (old.name !== next.name)
    changes.push('名称由“' + old.name + '”改为“' + next.name + '”');
  if (!equivalent(old.filters, next.filters))
    changes.push(
      '全局筛选由 ' +
        old.filters.length +
        ' 项改为 ' +
        next.filters.length +
        ' 项',
    );
  if (!equivalent(old.pivot, next.pivot)) changes.push('透视表配置变化');
  if (!equivalent(old.scenario, next.scenario))
    changes.push('业务场景、分组或查询范围变化');
  if (!equivalent(old.insight, next.insight))
    changes.push('业务分析范围或阈值变化');
  if (old.review !== next.review) changes.push('供应商评价设置变化');
  for (const w of old.widgets) {
    const other = next.widgets.find((v) => v.id === w.id);
    if (!other) changes.push('移除图表 “' + w.title + '”');
    else if (!equivalent(other, w))
      changes.push('调整图表 “' + w.title + '” 的布局、标题或来源');
  }
  for (const w of next.widgets)
    if (!old.widgets.some((v) => v.id === w.id))
      changes.push('新增图表 “' + w.title + '”');
  for (const d of old.datasets) {
    const current = next.datasets.find((n) => n.id === d.id);
    if (current && !equivalent(d, current))
      changes.push('修改数据源 “' + d.name + '” 的字段、筛选或计算方式');
  }
  return changes;
}
export function versionBoard(
  state: AnalysisWorkspace,
  id: string,
  revision: BoardExport,
  copy = false,
) {
  const source = readBoardExport(JSON.stringify(revision));
  const old = state.dashboards.find((d) => d.id === id);
  if (!old && !copy) throw new Error('该看板已被移除');
  const base = source.name.slice(0, 135) + (copy ? ' · 历史副本' : '');
  let name = base,
    n = 2;
  while (state.dashboards.some((b) => (copy || b.id !== id) && b.name === name))
    name = base + ' ' + n++;
  const restored = instantiateImportedBoard(source, name);
  const boardId = copy ? restored.dashboard.id : id;
  const next = { ...restored.dashboard, id: boardId };
  const dashboards = copy
    ? [...state.dashboards, next]
    : state.dashboards.map((b) => (b.id === id ? next : b));
  const retained = new Set(
    dashboards.flatMap((b) =>
      b.widgets.flatMap((w) => [w.datasetId, ...w.sources]),
    ),
  );
  const datasets = state.datasets.filter(
    (d) => copy || d.dashboardId !== id || retained.has(d.id),
  );
  const incoming = restored.datasets.map((d) => ({
    ...d,
    dashboardId: boardId,
  }));
  return {
    state: verifyWorkspace({
      ...state,
      dashboards,
      datasets: [...datasets, ...incoming],
    }),
    id: boardId,
  };
}
