import type { Scenario } from './definition';
import type { ScenarioRow } from './rows';
import type { Run } from './run';
import type { QueryPlan } from './plan';
import { sources, type SourceId } from './sources';
import { scenarios, sceneById } from './registry';

export function relatedScenes(active: Scenario, source: SourceId) {
  if (!active.sources.includes(source)) return [];
  const origin = sources[source];
  return scenarios.filter((s) => {
    if (s.id === active.id || s.sources.length !== 1) return false;
    const t = sources[s.sources[0]];
    return (
      origin.form === t.form &&
      origin.org === t.org &&
      origin.mode === t.mode &&
      origin.primary === t.primary
    );
  });
}

function validId(value: string, quoted: boolean) {
  return quoted
    ? /^[-.\p{L}\p{N}_/]{1,96}$/u.test(value)
    : /^[1-9]\d{0,19}$/.test(value);
}
export interface Selection {
  run: Run;
  row: ScenarioRow;
}
export function verifySelection(
  { run, row }: Selection,
  target: Scenario,
  orgId: number,
  generation: number,
) {
  const previous = sceneById(run.options.id);
  const v = row.values;
  if (
    run.demo ||
    run.generation !== generation ||
    run.org !== String(orgId) ||
    v.org !== run.org
  )
    throw new Error('连接或组织已变化，请重新选择来源记录');
  if (
    !previous ||
    !run.rows.includes(row) ||
    !relatedScenes(previous, row.source).includes(target)
  )
    throw new Error('请选择同一表单的其他场景');
  const s = sources[row.source];
  const fid = String(v.fid ?? '');
  if (row.doc !== JSON.stringify([s.form, run.org, fid]) || !v.bill)
    throw new Error('来源记录不匹配，请重新查询');
  const quoted = s.mode === 'master' || s.mode === 'inventory';
  if (!validId(fid, quoted)) throw new Error('来源主键格式不支持同单核对');
  return { form: s.form, fid, quoted, bill: String(v.bill) };
}
export function restrictDocument(
  p: QueryPlan,
  ref: ReturnType<typeof verifySelection>,
): QueryPlan {
  if (p.range || p.exact || sources[p.source].form !== ref.form)
    throw new Error('同单核对范围冲突');
  const s = sources[p.source];
  const quoted = s.mode === 'master' || s.mode === 'inventory';
  if (ref.quoted !== quoted || !validId(ref.fid, quoted))
    throw new Error('来源主键格式不支持同单核对');
  const value = quoted ? "'" + ref.fid + "'" : ref.fid;
  return {
    ...p,
    single: { fid: ref.fid, bill: ref.bill },
    conditions: [...p.conditions, p.fid + ' = ' + value],
  };
}
