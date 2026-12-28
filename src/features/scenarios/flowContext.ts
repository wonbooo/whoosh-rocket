import { connectionKey, useKingdeeStore } from '@/store/useKingdeeStore';
import type { Scenario } from './definition';
import {
  scenarioSchema,
  labelOf,
  dated,
  type ScenarioSettings,
} from './settings';
import { sources } from './sources';
import { catalog, type InsightSettings } from '../insights/registry';
import { rangeFor } from '../insights/dates';
import { inquiryPeriod, questionSubject } from '../office/inquiryPeriod';
import { checkRange } from './plan';
import type { Range } from '../insights/dates';
import type { ScenarioRow } from './rows';

export const commonFilters = [
  'supplier',
  'item',
  'customer',
  'warehouse',
] as const;
export type Constraints = Partial<
  Record<(typeof commonFilters)[number], string>
>;
export function matchesValues(row: ScenarioRow, filters: Constraints) {
  return commonFilters.every(
    (key) =>
      !filters[key]?.trim() ||
      String(row.values[key] ?? '')
        .toLowerCase()
        .includes(filters[key]!.trim().toLowerCase()),
  );
}
export function questionRange(
  raw: string,
  today: string,
  plan?: InsightSettings,
) {
  try {
    const id = plan?.id ?? questionSubject(raw);
    const p = inquiryPeriod(
      raw,
      today,
      !!id && catalog[id].cadence === 'future',
    );
    const range = p
      ? checkRange(plan ? rangeFor(plan, today) : { from: p.from, to: p.to })
      : undefined;
    return { range, error: '' };
  } catch (e) {
    return { error: e instanceof Error ? e.message : '请手动选择日期' };
  }
}
type Carry = {
  date?: Pick<ScenarioSettings, 'period' | 'start' | 'end'>;
  label?: string;
  values: Constraints;
  exact?: string;
  form?: string;
};
const sessions = new Map<string, Carry>();
useKingdeeStore.subscribe((s, prev) => {
  if (connectionKey(s) !== connectionKey(prev)) sessions.clear();
});
export function flowScope(scene: Scenario, flow?: string, requested?: Range) {
  const active = connectionKey(useKingdeeStore.getState());
  const prev = flow ? sessions.get(flow) : undefined;
  const form =
    scene.sources.length === 1 ? sources[scene.sources[0]].form : undefined;
  const date = dated(scene);
  const label = date ? labelOf(scene, 'date') : '库存快照或档案';
  const initial: ScenarioSettings = { id: scene.id };
  const notices: string[] = [];
  if (requested) {
    const plan = scenarioSchema.safeParse({
      ...initial,
      period: 'custom',
      start: requested.from,
      end: requested.to,
    });
    if (date && plan.success) {
      Object.assign(initial, plan.data);
      notices.push('已带入问数日期，按' + label + '查询，请确认其他筛选条件。');
    } else
      notices.push(
        date
          ? '问数日期超出场景范围，请手动选择。'
          : '本场景为快照或档案，未应用问题中的日期。',
      );
  } else if (prev?.date) {
    if (date) {
      Object.assign(initial, prev.date);
      notices.push(
        prev.label !== label
          ? '日期字段从“' +
              prev.label +
              '”变为“' +
              label +
              '”，保留原范围，请确认。'
          : '已沿用流程中的日期范围。',
      );
    } else notices.push('本步没有日期字段，已暂存流程范围。');
  }
  const same = !!form && form === prev?.form;
  const values: Constraints = {};
  const supported = commonFilters.filter((k) => scene.columns.includes(k));
  for (const k of commonFilters)
    if (prev?.values[k] && supported.includes(k)) values[k] = prev.values[k];
  if (Object.keys(values).length) notices.push('已沿用相同字段的结果筛选。');
  if (prev?.exact && !same) notices.push('单据来源已改变，未沿用精确单号。');
  const scope = {
    initial,
    values,
    exact: same ? (prev?.exact ?? '') : '',
    notices,
    supported,
    save(options: ScenarioSettings, exact: string, current: Constraints) {
      if (!flow || active !== connectionKey(useKingdeeStore.getState())) return;
      const last = sessions.get(flow);
      const { period = 'last30', start, end } = options;
      const valid = !!scenarioSchema.safeParse(options).success;
      sessions.set(flow, {
        date: date && valid ? { period, start, end } : last?.date,
        label: date && valid ? label : last?.label,
        form,
        exact,
        values: { ...last?.values, ...current },
      });
    },
    clear() {
      if (flow) sessions.delete(flow);
    },
  };
  return scope;
}
export type FlowScope = ReturnType<typeof flowScope>;
