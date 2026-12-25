import { createRecord, whenHydrated } from '@/lib/persistedRecord';
import type { SupplierMatch } from '@/features/supplier/aggregate';

import { privateNamespace } from '@/store/useKingdeeStore';
const namespace = () => privateNamespace('supplier-filters');

export const FILTER_PANELS = ['inspect', 'timeliness', 'aftersale'] as const;

export type FilterPanel = (typeof FILTER_PANELS)[number];

export interface PanelFilter {
  supplier: string;
  supplierOp: SupplierMatch;
  monthFrom: string;
  monthTo: string;
}

export const EMPTY_PANEL_FILTER: PanelFilter = {
  supplier: '',
  supplierOp: 'contains',
  monthFrom: '',
  monthTo: '',
};

const OPS: readonly SupplierMatch[] = ['eq', 'neq', 'contains', 'notContains'];

function isMonth(value: unknown): value is string {
  if (typeof value !== 'string' || value === '') {
    return value === '';
  }
  const match = /^(\d{4})-(\d{2})$/.exec(value);
  if (!match) {
    return false;
  }
  const month = Number(match[2]);
  return month >= 1 && month <= 12;
}

export function normalizePanelFilter(value: unknown): PanelFilter {
  if (!value || typeof value !== 'object') {
    return EMPTY_PANEL_FILTER;
  }
  const record = value as Partial<PanelFilter>;
  return {
    supplier: typeof record.supplier === 'string' ? record.supplier : '',
    supplierOp: OPS.includes(record.supplierOp as SupplierMatch)
      ? (record.supplierOp as SupplierMatch)
      : 'contains',
    monthFrom: isMonth(record.monthFrom) ? record.monthFrom : '',
    monthTo: isMonth(record.monthTo) ? record.monthTo : '',
  };
}

export function loadPanelFilter(panel: FilterPanel): PanelFilter {
  const raw = createRecord(namespace()).get(panel);
  if (!raw) {
    return EMPTY_PANEL_FILTER;
  }
  try {
    return normalizePanelFilter(JSON.parse(raw));
  } catch {
    return EMPTY_PANEL_FILTER;
  }
}

export function savePanelFilter(
  panel: FilterPanel,
  filter: PanelFilter,
): void | Promise<void> {
  return createRecord(namespace()).set(panel, JSON.stringify(filter));
}

export function whenFiltersHydrated(): Promise<void> {
  return whenHydrated(namespace());
}
