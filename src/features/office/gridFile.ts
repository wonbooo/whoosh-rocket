import * as XLSX from 'xlsx';
import { readFirstSheet, sheetRange } from '@/lib/excel';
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
    // 原生百分比用 0.13 表示 13%。引号或反斜杠中的 % 只是显示后缀。
    if (
      /税率|^税点$|百分点|百分比/.test(head) &&
      raw.z?.replace(/"[^"]*"|\\./g, '').includes('%')
    )
      return Number((raw.v * 100).toPrecision(15));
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
  const { sheet, date1904, demo } = readFirstSheet(bytes),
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
  return { title: name, headers, rows, ...(demo ? { demo: true } : {}) };
}
