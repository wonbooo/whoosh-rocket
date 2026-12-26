import type { FieldCatalog } from './catalog';
import type { ColumnHeader } from './ChartView';
import type { BoardTheme } from './themes';
import type { Dataset } from './types';
// Appearance changes should not cancel a query or reset detail pagination.
export function queryFields(dataset: Dataset): Dataset {
  const params = { ...dataset };
  delete params.chartStyle;
  delete params.tableView;
  return params;
}
export function boardPalette(theme: BoardTheme) {
  return {
    colors: theme.colors,
    text: theme.text,
    muted: theme.textMuted,
    grid: theme.dark ? 'rgba(255, 255, 255, 0.1)' : 'rgba(15, 23, 42, 0.1)',
    panel: theme.panel,
    panelAlt: theme.panelAlt,
  };
}

const builtinHeaders: Record<string, string> = {
  FPOORDERENTRY_FENTRYID: '采购分录内码',
  FBILLNO: '单据编号',
  FMATERIALID: '物料',
  FUNITID: '单位',
  FPURCHASEORGID: '采购组织',
  FSUPPLIERID: '供应商',
  FDELIVERYDATE: '交货日期',
  FDATE: '单据日期',
  FQTY: '采购数量',
  FRECEIVEQTY: '累计收料',
  FSTOCKINQTY: '累计入库',
  FMRBQTY: '退料数量',
  FREMAINSTOCKINQTY: '剩余入库量',
  FREMAINRECEIVEQTY: '剩余收料量',
  FALLAMOUNT: '含税金额',
  FINSPECTQTY: '检验数量',
  FQUALIFIEDQTY: '合格数量',
  FUNQUALIFIEDQTY: '不合格数量',
  FMEMO: '备注',
};
export function columnHeaders(
  catalog: FieldCatalog | null,
  dataset: Dataset,
): ColumnHeader[] {
  return dataset.columns.map((column) => ({
    field: column.field,
    label:
      catalog?.fields.find(
        (item) => item.key.toUpperCase() === column.field.trim().toUpperCase(),
      )?.name ??
      builtinHeaders[column.field.toUpperCase()] ??
      column.field,
  }));
}
