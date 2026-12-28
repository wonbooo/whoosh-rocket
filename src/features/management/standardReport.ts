import { kingdeeApi } from '@/apis/kingdee/api';
import { queryGuard, IncompleteQueryError } from '@/apis/kingdee/pagination';
import { useKingdeeStore } from '@/store/useKingdeeStore';
import type { Grid } from '../office/workbooks';
import { responseStatuses } from '@/apis/kingdee/utils';
import { ledgerColumns } from './accuracy';
import type { Run } from '../scenarios/run';
import type { Scenario } from '../scenarios/definition';
import { dated, sceneRange } from '../scenarios/settings';

export type ReportBinding = {
  form: string;
  scheme: string;
  org: string;
  from: string;
  to: string;
  columns: Record<string, string>;
};
const id = /^[A-Za-z][\w.]{0,119}$/;
const valid = (key: string) =>
  id.test(key) && !['constructor', 'prototype', '__proto__'].includes(key);
export function reportRequest(
  scene: Scenario,
  run: Run,
  binding: ReportBinding,
) {
  const { form, scheme, org, from, to, columns } = binding;
  if (!valid(form) || !valid(org) || !/^[\w-]{0,100}$/.test(scheme))
    throw new Error('请核对报表编码、过滤方案和组织字段');
  if (
    run.options.id !== scene.id ||
    run.demo ||
    run.single ||
    run.exact ||
    !/^[1-9]\d*$/.test(run.org) ||
    !Number.isSafeInteger(Number(run.org))
  )
    throw new Error('只支持当前组织的实际查询结果');
  const model: Record<string, string | { FID: number }> = {
    [org]: { FID: Number(run.org) },
  };
  if (dated(scene)) {
    if (
      !valid(from) ||
      !valid(to) ||
      new Set([org, from, to].map((v) => v.toLowerCase())).size !== 3
    )
      throw new Error('请为组织、起止日期分别设置有效的过滤字段');
    const r = sceneRange(run.options, run.day);
    model[from] = r.from;
    model[to] = r.to;
  }
  const selected = ledgerColumns(scene).filter(
    (c) => !c.independent || columns[c.key],
  );
  const fields = selected.map((c) => columns[c.key]);
  if (
    fields.some((k) => !valid(k ?? '')) ||
    new Set(fields.map((k) => k.toLowerCase())).size !== fields.length
  )
    throw new Error('请填写每个必需字段的报表列标识，避免重复');
  return {
    form,
    fields,
    selected,
    params: {
      FieldKeys: fields.join(','),
      SchemeId: scheme,
      Model: model,
      IsVerifyBaseDataField: true,
    },
  };
}
function record(value: unknown): Record<string, unknown> {
  if (value == null || Array.isArray(value) || typeof value !== 'object')
    throw new Error('无法确认标准报表的返回格式，请改用 Excel 对照');
  return value as Record<string, unknown>;
}
export function reportPage(raw: unknown, keys: string[]) {
  if (
    Array.from(responseStatuses(raw)).some(
      (s) => s.IsSuccess !== true || s.Errors?.length,
    )
  )
    throw new Error('金蝶报表读取失败，请核对报表编码、权限和过滤方案');
  const body = record(record(raw).Result ?? raw);
  const rows = body.Rows;
  const count = body.RowCount;
  if (
    !Array.isArray(rows) ||
    !/^\d+$/.test(String(count)) ||
    !Number.isSafeInteger(Number(count))
  )
    throw new Error('标准报表缺少可信的总行数或明细，请用导出文件核对');
  return {
    total: Number(count),
    rows: rows.map((rawRow) => {
      const row = Array.isArray(rawRow)
        ? rawRow
        : keys.map((k) => record(rawRow)[k]);
      if (row.length !== keys.length)
        throw new Error('标准报表列数与映射不一致');
      return row.map((v: unknown) => {
        if (v === null) return '';
        if (
          typeof v === 'number' &&
          Number.isFinite(v) &&
          (!Number.isInteger(v) || Number.isSafeInteger(v))
        )
          return v;
        if (typeof v !== 'string' || v.length > 32767)
          throw new Error(
            '报表存在不完整的值或超长内码，请以文本从 Excel 导入',
          );
        return v;
      });
    }),
  };
}
export async function readStandard(
  scene: Scenario,
  run: Run,
  binding: ReportBinding,
  signal: AbortSignal,
  progress: (s: string) => void,
): Promise<Grid> {
  const { form, fields, selected, params } = reportRequest(scene, run, binding);
  const guard = queryGuard(signal);
  const { sessionId } = useKingdeeStore.getState();
  const check = () => {
    guard();
    const s = useKingdeeStore.getState();
    if (
      !sessionId ||
      s.sessionId !== sessionId ||
      String(s.orgId) !== run.org ||
      run.generation !== s.generation
    )
      throw new Error('当前组织已变更，请重新查询');
  };
  const grid: Grid = {
    title: '金蝶标准报表',
    headers: selected.map((c) => c.label),
    rows: [],
  };
  let total: number | undefined;
  const size = 3000;
  do {
    check();
    progress('标准报表 · 已读 ' + grid.rows.length + ' 行');
    const raw = await kingdeeApi.getSysReportData(
      form,
      { ...params, StartRow: grid.rows.length, Limit: size },
      signal,
    );
    check();
    const page = reportPage(raw, fields);
    if (
      page.total > 60000 ||
      page.rows.length > size ||
      (total !== undefined && total !== page.total) ||
      grid.rows.length + page.rows.length > page.total ||
      (!page.rows.length && grid.rows.length < page.total)
    )
      throw new IncompleteQueryError(
        grid.rows.length,
        '金蝶标准报表',
        '页数、总行数或读取上限异常',
      );
    total = page.total;
    if (
      page.rows.some(
        (row) =>
          String(row[selected.findIndex((c) => c.key === 'org')]).trim() !==
          run.org,
      )
    )
      throw new Error('标准报表含其他组织或汇总行，已停止，未采用返回数据');
    grid.rows.push(...page.rows);
    if (grid.rows.length < total)
      await new Promise((resolve) => setTimeout(resolve, 450));
  } while (grid.rows.length < total);
  check();
  return grid;
}
