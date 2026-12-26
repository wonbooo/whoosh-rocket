import type { Sheet } from '../office/files';
import { inventoryValues } from './controls';
import { group, type DataSet, type Line } from './lines';

type Sources = NonNullable<DataSet['stockSources']>;
export type StockEvidenceRow = ReturnType<typeof inventoryValues> & {
  source: Line;
  state: string;
};

// 只沿当前图表和搜索命中的组向下查，不从全部库存反向筛选。
export function stockEvidence(rows: Line[], sources: Sources) {
  const lines: StockEvidenceRow[] = [];
  for (const summary of rows) {
    const original = sources.get(summary.id);
    if (!original?.length) return;
    for (const source of original) {
      lines.push({
        source,
        state: source.stockState || '未提供',
        ...inventoryValues(source),
      });
    }
  }
  const count = (items: StockEvidenceRow[]) =>
    items.filter((r) => !!r.issue).length;
  const states = Array.from(
    group(lines, (r) => r.state),
    ([name, entries]) => ({
      name,
      total: entries.length,
      issues: count(entries),
    }),
  );
  return { lines, states, issues: count(lines) };
}

export const stockColumns = [
  '核对结果',
  '库存状态',
  '账面库存',
  '预留',
  '账面减预留',
  '来源可用量',
  '差额',
  '基本单位',
  '库存标识',
  '物料编码',
  '物料名称',
  '规格',
  '仓库',
  '货主',
  '组织',
  '查询日',
];

export function stockCells({
  source: r,
  state,
  book,
  delta,
  issue,
}: StockEvidenceRow) {
  return [
    issue || '一致',
    state,
    r.qty,
    r.reserved,
    book,
    r.available,
    delta,
    r.unit,
    r.fid,
    r.item,
    r.itemName,
    r.spec,
    r.warehouse,
    r.owner,
    r.org,
    r.date,
  ];
}

export const stockNote =
  '差额按账面库存减预留，再减来源可用量计算。正数表示来源可用量较低。库存状态仅作排查线索，差额不代表可出库量或补货量。';

export function stockSheet(items: StockEvidenceRow[]): Sheet {
  return {
    name: '库存来源核对',
    rows: [
      [...stockColumns, '口径'],
      ...items.map((r) => [...stockCells(r), stockNote]),
    ],
  };
}
