import {
  dayText,
  fields,
  fieldKeys,
  MAX_ROWS,
  row,
  type Field,
  type Row,
  type Scenario,
  type Origin,
  visibleFields,
} from './model';
import { editRow, type Patch } from './drafts';

const aliases: Record<string, Field> = {
  物料: 'material',
  商品编码: 'material',
  物料代码: 'material',
  单位: 'unit',
  采购单位: 'unit',
  计量单位: 'unit',
  申请单位: 'unit',
  基本单位: 'unit',
  规格型号: 'spec',
  供应商: 'supplier',
  供应商代码: 'supplier',
  建议供应商: 'supplier',
  加工商: 'supplier',
  采购员编码: 'buyer',
  采购部门: 'department',
  申请数量: 'qty',
  采购数量: 'qty',
  退料数量: 'qty',
  需求量: 'qty',
  采购量: 'qty',
  仓库编码: 'warehouse',
  收货仓库: 'warehouse',
  调出仓库: 'warehouse',
  预计入库时间: 'due',
  预计入库日期: 'due',
  到货日期: 'due',
  计划完工时间: 'due',
  交期: 'due',
  需求日期: 'due',
  税率: 'tax',
  '税率（%）': 'tax',
  含税单价: 'price',
  未税单价: 'price',
  币种: 'currency',
  结算币别: 'currency',
  价格依据编号: 'priceRef',
  供应商物料编码: 'supplierItem',
  源单编号: 'ref',
  原订单编号: 'ref',
  原订单分录: 'entry',
  退料原因: 'reason',
  变更原因: 'reason',
  '交期(天)': 'lead',
};
const matched = new Map([
  ...fieldKeys.map((k) => [fields[k] as string, k] as const),
  ...Object.entries(aliases),
]);
export const dateFields: Field[] = [
  'due',
  'from',
  'until',
  'deadline',
  'originalDate',
];
export const numberFields: Field[] = [
  'qty',
  'price',
  'tax',
  'freight',
  'minimum',
  'pack',
  'lead',
  'usage',
  'safety',
  'available',
  'originalPrice',
  'originalQty',
];
export function mapHeaders(names: string[]) {
  const cols = names.map((n) => matched.get(n.trim()));
  for (const f of fieldKeys)
    if (
      cols.filter((c) => c === f).length > 1 &&
      !(f === 'owner' && cols.filter((c) => c === f).length === 2)
    )
      throw new Error('表头重复 · ' + fields[f]);
  return cols;
}
export function patchOf(
  names: string[],
  cols: (Field | undefined)[],
  values: string[],
) {
  const patch: Patch = {};
  cols.forEach((k, i) => {
    if (!k) return;
    let v = (values[i] ?? '').trim();
    if (dateFields.includes(k)) v = dayText(v) || v;
    if (k === 'tax') v = v.replace(/[%％]$/, '');
    if (k === 'price' && names[i] === '未税单价') patch.basis = '未税';
    if (k === 'owner' && !v && patch.owner) return;
    if (v.length > 256) throw new Error(fields[k] + '超过 256 字，请先精简');
    patch[k] = v;
  });
  return patch;
}
export function parseClipboard(text: string, rectangular = false) {
  const value = text
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .replace(rectangular ? /\n$/ : /\s+$/, '');
  if (value.length > 2_000_000) throw new Error('粘贴内容过大');
  if (!value.trim() && (!rectangular || !value)) throw new Error('请粘贴内容');
  const tab = rectangular || value.includes('\t'),
    csv = !tab && /[,，]/.test(value);
  if (!tab && !csv)
    return value
      .split('\n')
      .filter((v) => v.trim())
      .map((v) => v.trim().split(/\s+/));
  const rows: string[][] = [];
  let line: string[] = [],
    part = '',
    quoted = false;
  for (let i = 0; i <= value.length; i++) {
    const ch = value[i] ?? '\n';
    if (ch === '"' && (quoted || !part)) {
      if (quoted && value[i + 1] === '"') {
        part += '"';
        i++;
      } else quoted = !quoted;
    } else if (
      !quoted &&
      (ch === '\n' || (tab ? ch === '\t' : ch === ',' || ch === '，'))
    ) {
      line.push(part.trim());
      part = '';
      if (ch === '\n') {
        if (rectangular || line.some(Boolean)) rows.push(line);
        line = [];
      }
    } else part += ch;
  }
  if (quoted) throw new Error('引号未闭合，请检查粘贴的表格');
  return rows;
}
export function pasteRows(text: string, scenario: Scenario): Row[] {
  const grid = parseClipboard(text);
  if (!grid.length || grid.length > MAX_ROWS + 1)
    throw new Error('请粘贴 1–' + MAX_ROWS + ' 行');
  const named = grid[0].some(
    (h) => matched.get(h) === 'material' || matched.get(h) === 'supplierItem',
  );
  const names = named ? grid[0] : visibleFields(scenario).map((k) => fields[k]);
  const cols = mapHeaders(names);
  if (named && !cols.includes('qty')) throw new Error('表头需包含数量');
  return grid.slice(named ? 1 : 0).map((v, i) => {
    if (v.length > cols.length)
      throw new Error('第 ' + (i + 1) + ' 行超出可用列数');
    const source: Origin = {
      kind: '粘贴',
      file: '',
      sheet: '剪贴板',
      row: i + (named ? 2 : 1),
    };
    return row({ ...patchOf(names, cols, v), origin: source });
  });
}
export function pasteBlock(
  rows: Row[],
  start: number,
  keys: Field[],
  text: string,
) {
  const block = parseClipboard(text, true);
  if (
    !keys.length ||
    !block.length ||
    start < 0 ||
    start + block.length > MAX_ROWS ||
    block.some((v) => v.length > keys.length)
  )
    throw new Error('粘贴区域超出可编辑范围');
  const next = rows.slice();
  block.forEach((values, i) => {
    const cols = keys.slice(0, values.length);
    const patch = patchOf(
      cols.map((k) => fields[k]),
      cols,
      values,
    );
    next[start + i] = editRow(next[start + i] ?? row({}, '粘贴', i + 1), patch);
  });
  return next;
}
