import * as XLSX from 'xlsx';
import { readFirstSheet, sheetRange } from '@/lib/excel';
import { MAX_FILE_BYTES } from '@/lib/excelLimits';
import { numberValue, key, group } from '../insights/lines';
import { cleanName, type Sheet, type Cell } from './files';
export interface Grid {
  guards?: Record<string, string[]>;
  protectedFields?: string[];
  demo?: boolean;
  title: string;
  headers: string[];
  rows: (string | number)[][];
}
function cell(
  ws: XLSX.WorkSheet,
  r: number,
  c: number,
  head: string,
  date1904 = false,
) {
  const raw = ws[XLSX.utils.encode_cell({ r, c })];
  if (!raw || raw.t === 'z') return '';
  if (raw.t === 'e' || (raw.f && raw.v == null))
    throw new Error('第 ' + (r + 1) + ' 行存在错误值或未计算公式');
  if (
    raw.t === 'n' &&
    Number.isFinite(raw.v) &&
    !/(编码|编号|单号|条码|货号|组织|供应商|仓库|^id$)/i.test(head)
  ) {
    if (raw.z && XLSX.SSF.is_date(raw.z)) {
      const dt = XLSX.SSF.parse_date_code(raw.v, { date1904 });
      if (dt && dt.y >= 1900 && dt.d > 0)
        return (
          [
            dt.y,
            String(dt.m).padStart(2, '0'),
            String(dt.d).padStart(2, '0'),
          ].join('-') +
          (dt.H || dt.M || dt.S
            ? ' ' +
              [dt.H, dt.M, dt.S]
                .map((v) => String(v).padStart(2, '0'))
                .join(':')
            : '')
        );
      return XLSX.utils.format_cell(raw);
    }
    if (raw.w && /[%％]$/.test(raw.w) && /税率/.test(head)) return raw.v * 100;
    if (raw.w && /^0\d+$/.test(raw.w)) return raw.w;
    return raw.v as number;
  }
  return String(raw.w ?? raw.v ?? '').trim();
}
export function cleanHeaders(headers: string[]) {
  if (
    !headers.length ||
    headers.some((s) => !s.trim()) ||
    new Set(headers).size !== headers.length
  )
    throw new Error('表头存在空列或同名列，请核对首行');
  if (headers.some((s) => s.length > 200))
    throw new Error('表头名称过长，请核对首行');
  return headers;
}
export function asGrid(name: string, bytes: ArrayBuffer): Grid {
  const { sheet, date1904 } = readFirstSheet(bytes),
    { s, e } = sheetRange(sheet);
  const headers = cleanHeaders(
    Array.from({ length: e.c - s.c + 1 }, (_, i) =>
      String(cell(sheet, s.r, s.c + i, '')).trim(),
    ),
  );
  const rows: Grid['rows'] = [];
  for (let r = s.r + 1; r <= e.r; r++) {
    const row = headers.map((col, i) => cell(sheet, r, i + s.c, col, date1904));
    if (row.some((v) => v !== '')) rows.push(row);
  }
  if (!rows.length) throw new Error('缺少明细行');
  return { title: name, headers, rows };
}
export async function readBooks(files: File[]) {
  if (!files.length || files.length > 30) throw new Error('请选择 1–30 份表格');
  if (
    files.some(
      (f) => !f.size || f.size > MAX_FILE_BYTES || !/[.]xlsx?$/i.test(f.name),
    )
  )
    throw new Error('仅支持非空 .xls 和 .xlsx，每份最多 16 MB');
  if (files.reduce((n, f) => n + f.size, 0) > 64 * 1024 * 1024)
    throw new Error('本次上传合计请控制在 64 MB 内');
  const result: Grid[] = [];
  let cells = 0;
  for (const f of files) {
    try {
      const grid = asGrid(f.name, await f.arrayBuffer());
      cells += grid.rows.length * grid.headers.length;
      if (cells > 2000000)
        throw new Error('多表合计超过 200 万个单元格，请分批操作');
      result.push(grid);
    } catch (e) {
      throw new Error(
        f.name + ' · ' + (e instanceof Error ? e.message : '工作簿读取失败'),
      );
    }
  }
  return result;
}
export function renameGrid(grid: Grid, headers: string[]): Grid {
  if (grid.headers.length !== headers.length)
    throw new Error('映射列数与来源不一致');
  return { ...grid, headers: cleanHeaders(headers.map((h) => h.trim())) };
}
export function mergeGrids(
  grids: Grid[],
  dedup: string[],
  source = true,
): Grid {
  const fields = [...new Set(grids.flatMap((g) => g.headers))];
  if (!fields.length || fields.length > 160)
    throw new Error('需要 1–160 个合并字段');
  const names = dedup.map((k) => fields.indexOf(k));
  if (names.some((k) => k < 0)) throw new Error('去重字段不存在');
  let origin = '来源文件';
  while (fields.includes(origin)) origin += '名';
  const seen = new Set<string>(),
    rows: Grid['rows'] = [];
  for (const g of grids) {
    const indexes = fields.map((h) => g.headers.indexOf(h));
    if ((rows.length + g.rows.length) * fields.length > 2000000)
      throw new Error('合并后超过 200 万个单元格，请先映射同名列或分批操作');
    for (const line of g.rows) {
      const row = indexes.map((i) => line[i] ?? '');
      if (names.length) {
        const values = names.map((i) => String(row[i]).trim());
        if (values.every(Boolean)) {
          const id = key(...values);
          if (seen.has(id)) continue;
          seen.add(id);
        }
      }
      rows.push(source ? [...row, g.title] : row);
    }
  }
  return {
    title: '合并结果',
    headers: source ? [...fields, origin] : fields,
    rows,
  };
}
export function splitGrid(g: Grid, col: string): Sheet[] {
  const i = g.headers.indexOf(col);
  if (i < 0) return [{ name: g.title, rows: [g.headers, ...g.rows] }];
  const groups = group(g.rows, (r) => String(r[i]).trim());
  if (groups.size > 255) throw new Error('分组超过 255 个，请改选拆分列');
  const used = new Set<string>();
  return [...groups].map(([label, rows]) => {
    const base = cleanName(label || '空值')
      .replace(/[[\]']/g, '_')
      .slice(0, 26);
    let name = base,
      n = 1;
    while (used.has(name.toLowerCase())) name = base + '-' + ++n;
    used.add(name.toLowerCase());
    return { name, rows: [g.headers, ...rows] };
  });
}
export type Pair = {
  left: string;
  right: string;
  type: 'key' | 'sum' | 'text';
};
export function reconcile(a: Grid, b: Grid, pairs: Pair[], tolerance = 0) {
  if (!Number.isFinite(tolerance) || tolerance < 0)
    throw new Error('容差必须是非负数');
  const primary = pairs.filter((p) => p.type === 'key'),
    values = pairs.filter((p) => p.type !== 'key');
  if (!primary.length) throw new Error('至少选择一个匹配键');
  for (const side of ['left', 'right'] as const) {
    if (new Set(pairs.map((p) => p[side])).size !== pairs.length)
      throw new Error('每列只能使用一次');
    if (
      !pairs.every((p) => (side === 'left' ? a : b).headers.includes(p[side]))
    )
      throw new Error('存在未映射的列');
  }
  const organize = (g: Grid, side: 'left' | 'right') => {
    const idx = primary.map((k) => g.headers.indexOf(k[side]));
    return group(g.rows, (r) => {
      const parts = idx.map((i) => String(r[i]).trim());
      if (parts.some((v) => !v))
        throw new Error(g.title + ' 存在空匹配键，请先核对');
      return key(...parts);
    });
  };
  const left = organize(a, 'left'),
    right = organize(b, 'right');
  const rows: Cell[][] = [];
  const headers = [
    '结果',
    ...primary.map((f) => f.left),
    '左行数',
    '右行数',
    ...values.flatMap((p) => [
      '左 · ' + p.left,
      '右 · ' + p.right,
      p.type === 'sum' ? '差额（左减右）' : '是否一致',
    ]),
  ];
  function agg(g: Grid, items: Grid['rows'], col: string, type: Pair['type']) {
    if (!items.length) return null;
    const i = g.headers.indexOf(col);
    if (type === 'sum') {
      let sum = 0;
      for (const r of items) {
        const n = numberValue(r[i]);
        if (n == null)
          throw new Error(g.title + ' 的 ' + col + ' 存在空数值，无法求和');
        sum += n;
      }
      return sum;
    }
    return JSON.stringify(items.map((r) => String(r[i]).trim()).sort());
  }
  for (const k of new Set([...left.keys(), ...right.keys()])) {
    const l = left.get(k) ?? [],
      r = right.get(k) ?? [];
    let status = !l.length ? '仅右表' : !r.length ? '仅左表' : '一致';
    const row: Cell[] = [...JSON.parse(k), l.length, r.length];
    for (const p of values) {
      const x = agg(a, l, p.left, p.type),
        y = agg(b, r, p.right, p.type);
      const difference =
        typeof x === 'number' && typeof y === 'number'
          ? Number((x - y).toPrecision(14))
          : null;
      const equal =
        difference != null
          ? Math.abs(difference) <=
            tolerance +
              Math.max(Math.abs(Number(x)), Math.abs(Number(y)), 1) *
                Number.EPSILON *
                4
          : x === y;
      if (!equal && l.length && r.length) status = '差异';
      row.push(x, y, p.type === 'sum' ? difference : equal ? '是' : '否');
    }
    if (status === '一致' && l.length !== r.length) status = '行数差异';
    rows.push([status, ...row]);
  }
  return { headers, rows };
}
export function transformText(
  raw: string,
  sep: string,
  trim: boolean,
  dedupe: boolean,
  upper: boolean,
  sort: boolean,
  mode: 'line' | 'delimiter' = 'delimiter',
) {
  let arr = raw
    .split(mode === 'line' ? /\r?\n/ : /[\s,，;；、|]+/)
    .map((s) => (trim ? s.trim() : s))
    .filter(Boolean);
  if (upper) arr = arr.map((s) => s.toUpperCase());
  if (dedupe) arr = Array.from(new Set(arr));
  if (sort) arr.sort((a, b) => a.localeCompare(b, 'zh', { numeric: true }));
  return { count: arr.length, text: arr.join(sep) };
}
