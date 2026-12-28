import { practiceBook } from '@/lib/practiceExcel';
import * as XLSX from 'xlsx';
import { sheetRange } from '@/lib/excel';
import { MAX_FILE_BYTES } from '@/lib/excelLimits';
import { normalizeArrivalDate } from '@/lib/businessDate';
import { fields, MAX_ROWS, round, row, type Row, type Field } from './model';
import { dateFields, mapHeaders, numberFields, patchOf } from './text';

function fieldText(
  raw: XLSX.CellObject | undefined,
  k: Field | undefined,
  date1904: boolean,
) {
  if (!raw) return '';
  if (k && typeof raw.v === 'number') {
    if (dateFields.includes(k)) {
      try {
        return normalizeArrivalDate(raw.v, raw.w, date1904).replaceAll(
          '/',
          '-',
        );
      } catch {
        return '无效日期 ' + raw.v;
      }
    }
    if (
      k === 'tax' &&
      String(raw.z ?? '')
        .replace(/"[^"]*"|\\./g, '')
        .includes('%')
    )
      return String(round(raw.v * 100));
    if (numberFields.includes(k)) return String(raw.v);
  }
  return String(raw.w ?? raw.v ?? '').trim();
}
export function sheetRows(
  sheet: XLSX.WorkSheet,
  file: string,
  name: string,
  date1904 = false,
): Row[] {
  const { s, e } = sheetRange(sheet);
  if (e.r - s.r > MAX_ROWS + 1)
    throw new Error('工作表超过 ' + MAX_ROWS + ' 行');
  const read = (r: number, c: number): XLSX.CellObject | undefined =>
    sheet[XLSX.utils.encode_cell({ r, c: c + s.c })];
  const list = Array.from({ length: e.c - s.c + 1 }, (_, i) => i);
  const titles = (n: number) =>
    list.map((c) => fieldText(read(n, c), undefined, date1904));
  let header = s.r;
  if (titles(header).includes('基础信息')) header++;
  const names = titles(header),
    cols = mapHeaders(names);
  if (
    (!cols.includes('material') && !cols.includes('supplierItem')) ||
    !cols.includes('qty')
  )
    throw new Error('请提供物料编码或供应商料号及数量列');
  const first = cols.indexOf('owner'),
    second = cols.lastIndexOf('owner'),
    basic = first >= 0 && second !== first;
  const owners = new Map<
    string,
    Map<string, { supplier: string; buyer: string }>
  >();
  const result: Row[] = [];
  for (let n = header + 1; n <= e.r; n++) {
    const issues: Record<string, string> = {};
    const values = cols.map((k, c) => {
      const raw = read(n, c);
      if (k && raw && (raw.f || raw.t === 'e'))
        issues[k] = fields[k] + '含公式或错误，请转为确定值或手工修正';
      return fieldText(raw, k, date1904);
    });
    if (!values.some(Boolean) && !Object.keys(issues).length) continue;
    const patch = patchOf(names, cols, values);
    if (basic) {
      const owner = values[first],
        supplier = patch.supplier || '',
        buyer = patch.buyer || '';
      if (
        owner &&
        supplier &&
        !issues.owner &&
        !issues.supplier &&
        !issues.buyer
      ) {
        const options = owners.get(owner) ?? new Map();
        options.set(JSON.stringify([supplier, buyer]), { supplier, buyer });
        owners.set(owner, options);
        if (
          !patch.material &&
          values.every(
            (v, i) =>
              !v ||
              [first, cols.indexOf('buyer'), cols.indexOf('supplier')].includes(
                i,
              ),
          )
        )
          continue;
      } else if (owner || supplier || buyer)
        issues.supplier = '基础信息不完整，请逐行指定供应商';
      if (owner && values[second] && owner !== values[second]) {
        issues.supplier = '表头与明细货主不同，请手工匹配供应商';
        patch.supplier = '';
        patch.buyer = '';
      }
    }
    const origin = { kind: 'Excel' as const, file, sheet: name, row: n + 1 };
    result.push(row({ ...patch, origin, issues }));
  }
  if (basic)
    for (const r of result) {
      if (r.supplier || !r.owner || r.issues.supplier) continue;
      const options = owners.get(r.owner);
      if (options?.size === 1) Object.assign(r, [...options.values()][0]);
      else
        r.issues.supplier = options?.size
          ? '该货主有多组表头，请指定供应商及采购员'
          : '未找到对应货主的基础信息';
    }
  if (!result.length) throw new Error('没有可导入的业务明细');
  return result;
}
export type ImportSheet = {
  file: string;
  name: string;
  rows: Row[];
  selected: boolean;
  error: string;
};
export function parseBook(bytes: ArrayBuffer | Uint8Array, file: string) {
  if (!bytes.byteLength || bytes.byteLength > MAX_FILE_BYTES)
    throw new Error('文件为空或超过 16 MB');
  const headers = XLSX.read(bytes, { type: 'array', bookSheets: true });
  if (practiceBook(headers)) throw Error('演练文件不可转入正式下单草稿');
  if (!headers.SheetNames.length || headers.SheetNames.length > 30)
    throw new Error('每个文件支持 1–30 张工作表');
  const excluded =
    /(示例|样例|样本|说明|指南|指引|引导|字典|填写方法|更正记录|操作记录|预检问题|分单汇总|来源分配|风险明细|^(批次明细|原始分配|风险与复核)$|example|guide|readme|sample)/i;
  const names = headers.SheetNames.filter((n) => !excluded.test(n));
  if (!names.length) throw new Error('未找到业务表，已跳过说明与示例');
  const book = XLSX.read(bytes, {
    type: 'array',
    sheets: names,
    cellText: true,
    cellDates: false,
    cellNF: true,
    cellHTML: false,
    sheetRows: MAX_ROWS + 3,
  });
  if (practiceBook(book)) throw Error('演练文件不可转入正式下单草稿');
  let selected = false,
    used = 0;
  return headers.SheetNames.map((name, i): ImportSheet => {
    try {
      if (excluded.test(name) || book.Workbook?.Sheets?.[i]?.Hidden)
        throw new Error('已跳过说明、示例或隐藏表');
      const rows = sheetRows(
        book.Sheets[name],
        file,
        name,
        !!book.Workbook?.WBProps?.date1904,
      );
      if (used + rows.length > MAX_ROWS * 3)
        throw new Error('工作簿明细过多，请先拆分');
      used += rows.length;
      const first = !selected;
      selected = true;
      return { file, name, rows, selected: first, error: '' };
    } catch (error) {
      return {
        file,
        name,
        rows: [],
        selected: false,
        error: error instanceof Error ? error.message : '无法读取此表',
      };
    }
  });
}
