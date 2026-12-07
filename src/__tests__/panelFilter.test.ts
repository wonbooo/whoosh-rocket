import {
  EMPTY_PANEL_FILTER,
  loadPanelFilter,
  normalizePanelFilter,
  savePanelFilter,
} from '@/features/supplier/panelFilter';

describe('panel filters', () => {
  beforeEach(() => {
    for (const panel of ['inspect', 'timeliness', 'aftersale'] as const) {
      localStorage.removeItem(`supplier-filters:${panel}`);
    }
  });

  it('keeps each panel filter on its own and reads it back', () => {
    savePanelFilter('inspect', {
      supplier: '甲供',
      supplierOp: 'eq',
      monthFrom: '2026-01',
      monthTo: '2026-06',
    });
    expect(loadPanelFilter('inspect')).toEqual({
      supplier: '甲供',
      supplierOp: 'eq',
      monthFrom: '2026-01',
      monthTo: '2026-06',
    });
    expect(loadPanelFilter('timeliness')).toEqual(EMPTY_PANEL_FILTER);
    expect(loadPanelFilter('aftersale')).toEqual(EMPTY_PANEL_FILTER);
  });

  it('drops a filter that cannot be read', () => {
    expect(normalizePanelFilter(null)).toEqual(EMPTY_PANEL_FILTER);
    expect(
      normalizePanelFilter({
        supplier: 3,
        supplierOp: 'greater',
        monthFrom: '2026',
        monthTo: '2026-13',
      }),
    ).toEqual(EMPTY_PANEL_FILTER);
  });
});
