import { numberValue, key, group } from '../insights/lines';
import { cleanName, type Sheet, type Cell } from './files';
import { cleanHeaders, type Grid } from './gridFile';
export { asGrid, cleanHeaders, type Grid } from './gridFile';
export { readBooks } from './readBooks';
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
