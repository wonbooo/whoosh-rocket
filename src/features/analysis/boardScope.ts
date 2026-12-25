import type { Dataset, Filter } from './types';
import { balanceField, orgFilter, sourceFor } from './sourceRules';
import type { OrganizationScope } from './sourceRules';

export interface BoardScope {
  organization?: OrganizationScope;
  basis: 'instock' | 'receive';
  period: 'all' | 'last6Months';
  grace: number;
}

/** 只在看板和配置页之间传递，不进入看板存储和模板。 */
export interface BoardViewState {
  dashboardId: string;
  scope: BoardScope;
  personalFilters: Filter[] | null;
}
export function withBoardFilters(d: Dataset, filters?: Filter[]): Dataset {
  return filters?.length ? { ...d, filters: [...d.filters, ...filters] } : d;
}

export function usesFollowUp(d: Dataset) {
  return (
    d.followUp &&
    d.formId.toUpperCase() === 'PUR_PURCHASEORDER' &&
    d.filters.some(
      (f) =>
        f.field === 'FDeliveryDate' &&
        f.valueMode === 'relativeDate' &&
        f.value === 'today' &&
        f.operator === 'lt',
    ) &&
    d.filters.some(
      (f) =>
        f.field === balanceField(false) &&
        f.operator === 'gt' &&
        f.value === '0',
    )
  );
}

export function defaultBoardScope(datasets: Dataset[]): BoardScope {
  const recent = datasets.some(
    (d) => usesFollowUp(d) && d.followUp === 'recent',
  );
  return {
    basis: 'instock',
    period: recent ? 'last6Months' : 'all',
    grace: recent ? 2 : 0,
  };
}
export function deadlineBefore(day: string, grace: number) {
  const cutoff = new Date(day + 'T00:00:00Z');
  cutoff.setUTCDate(cutoff.getUTCDate() - grace);
  return cutoff.toISOString().slice(0, 10);
}

/** 只改运行时副本。个人保存的筛选、模板和导出文件中不写入账套组织内码。 */
export function scopedDataset(
  d: Dataset,
  scope: BoardScope,
  day: string,
): Dataset {
  if (!sourceFor(d.formId)) return d;
  const organization = orgFilter(d.formId, scope.organization);
  if (!usesFollowUp(d))
    return organization.length
      ? { ...d, filters: [...d.filters, ...organization] }
      : d;
  const balance = balanceField(scope.basis === 'receive');
  const columns = d.columns.map((c) =>
    c.field === balanceField(false) ? { ...c, field: balance } : c,
  );
  const filters = d.filters.map((f): Filter => {
    if (f.field === balanceField(false)) return { ...f, field: balance };
    if (
      f.field === 'FDeliveryDate' &&
      f.valueMode === 'relativeDate' &&
      f.value === 'today' &&
      f.operator === 'lt'
    )
      return {
        field: f.field,
        operator: 'lt',
        value: deadlineBefore(day, scope.grace),
      };
    return f;
  });
  if (scope.period === 'last6Months')
    filters.push({
      field: 'FDeliveryDate',
      operator: 'eq',
      value: 'last6Months',
      valueMode: 'relativeDate',
    });
  return { ...d, columns, filters: [...filters, ...organization] };
}
