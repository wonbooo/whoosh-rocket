import { createRecord, whenHydrated } from '@/lib/persistedRecord';

export const SUPPLIER_PANELS = [
  { id: 'inspect', label: '到货检验' },
  { id: 'timeliness', label: '到货及时' },
  { id: 'aftersale', label: '售后质量' },
  { id: 'quadrant', label: '四象限矩阵' },
  { id: 'scorecard', label: '综合评分' },
  { id: 'risk', label: '风险预警' },
] as const;

export type SupplierPanelId = (typeof SUPPLIER_PANELS)[number]['id'];

export const DEFAULT_VISIBLE_PANELS: SupplierPanelId[] = SUPPLIER_PANELS.map(
  (panel) => panel.id,
);

const NAMESPACE = 'supplier-evaluation-view';
const STORAGE_KEY = 'visiblePanels';
const PANEL_IDS = new Set<SupplierPanelId>(DEFAULT_VISIBLE_PANELS);

export function loadVisiblePanels(): SupplierPanelId[] {
  const raw = createRecord(NAMESPACE).get(STORAGE_KEY);
  if (!raw) {
    return DEFAULT_VISIBLE_PANELS;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return DEFAULT_VISIBLE_PANELS;
    }
    const panels = parsed.filter(
      (item): item is SupplierPanelId =>
        typeof item === 'string' && PANEL_IDS.has(item as SupplierPanelId),
    );
    return [...new Set(panels)];
  } catch {
    return DEFAULT_VISIBLE_PANELS;
  }
}

export function saveVisiblePanels(
  panels: SupplierPanelId[],
): void | Promise<void> {
  return createRecord(NAMESPACE).set(
    STORAGE_KEY,
    JSON.stringify([...new Set(panels)]),
  );
}

export function whenVisibilityHydrated(): Promise<void> {
  return whenHydrated(NAMESPACE);
}
