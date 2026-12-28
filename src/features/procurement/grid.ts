import { editRow, type Patch } from './drafts';
import { fields, round, type Field, type Row, type GridLayout } from './model';
import { parseClipboard, pasteBlock, patchOf } from './text';

export type Entry = { r: Row; i: number };
export type Box = { top: number; bottom: number; left: number; right: number };
export type Ordering = { key: Field; desc: boolean };
export const plainLayout = (): GridLayout => ({
  order: [],
  hidden: [],
  sizes: {},
  freeze: 1,
});
export const box = (i: number, j: number, a = i, b = j): Box => ({
  top: Math.min(i, a),
  bottom: Math.max(i, a),
  left: Math.min(j, b),
  right: Math.max(j, b),
});
export const contains = (b: Box, i: number, j: number) =>
  i >= b.top && i <= b.bottom && j >= b.left && j <= b.right;
const compare = new Intl.Collator('zh-CN', {
  numeric: true,
  sensitivity: 'base',
});
export function orderGrid(entries: Entry[], sort: Ordering[], filters: Patch) {
  const cols = Object.entries(filters)
    .filter(([, v]) => v.trim())
    .map(([k, v]) => [k as Field, v.trim().toLowerCase()] as const);
  let next = cols.length
    ? entries.filter(({ r }) =>
        cols.every(([k, v]) =>
          v === '空白'
            ? !r[k]
            : v.startsWith('=')
              ? r[k].toLowerCase() === v.slice(1)
              : r[k].toLowerCase().includes(v),
        ),
      )
    : entries;
  if (!sort.length) return next;
  next = next.slice();
  return next.sort((a, b) => {
    for (const { key, desc } of sort) {
      const l = a.r[key],
        r = b.r[key];
      if (!l || !r) {
        if (l !== r) return l ? -1 : 1;
        continue;
      }
      const numeric = [
        'qty',
        'price',
        'tax',
        'freight',
        'usage',
        'lead',
        'minimum',
        'available',
        'pack',
        'safety',
        'originalQty',
        'originalPrice',
      ].includes(key);
      const diff =
        numeric && Number.isFinite(Number(l) - Number(r))
          ? Number(l) - Number(r)
          : compare.compare(l, r);
      if (diff) return desc ? -diff : diff;
    }
    return a.i - b.i;
  });
}
const bound = (list: Entry[], keys: Field[], b: Box) => {
  if (!list[b.top] || !list[b.bottom] || !keys[b.left] || !keys[b.right])
    throw Error('选区已改变，请重新选取');
};
export function eachCell(
  list: Entry[],
  keys: Field[],
  boxes: Box[],
  fn: (entry: Entry, k: Field, i: number, j: number) => void,
) {
  const seen = new Set<number>();
  for (const b of boxes) {
    bound(list, keys, b);
    for (let i = b.top; i <= b.bottom; i++)
      for (let j = b.left; j <= b.right; j++) {
        const id = i * keys.length + j;
        if (seen.has(id)) continue;
        seen.add(id);
        fn(list[i], keys[j], i, j);
      }
  }
}
export function totals(list: Entry[], keys: Field[], boxes: Box[]) {
  let cells = 0,
    count = 0,
    min = Infinity,
    max = -Infinity,
    sum = 0;
  eachCell(list, keys, boxes, ({ r }, k) => {
    cells++;
    if (!/^[+-]?\d+(\.\d+)?$/.test(r[k])) return;
    const n = Number(r[k]);
    if (!Number.isFinite(n)) return;
    count++;
    min = Math.min(min, n);
    max = Math.max(max, n);
    sum += n;
  });
  return {
    cells,
    count,
    sum: round(sum),
    min: count ? min : null,
    max: count ? max : null,
    avg: count ? round(sum / count) : null,
  };
}
export function copyGrid(list: Entry[], keys: Field[], boxes: Box[]) {
  return boxes
    .map((b) => {
      bound(list, keys, b);
      return list
        .slice(b.top, b.bottom + 1)
        .map(({ r }) =>
          keys
            .slice(b.left, b.right + 1)
            .map((k) => {
              const v = r[k];
              return /["\n\r\t]/.test(v)
                ? '"' + v.replaceAll('"', '""') + '"'
                : v;
            })
            .join('\t'),
        )
        .join('\r\n');
    })
    .join('\r\n');
}

export function applyGrid(
  rows: Row[],
  list: Entry[],
  keys: Field[],
  boxes: Box[],
  act: 'erase' | 'down' | 'replace' | 'paste',
  text = '',
  replacement = '',
) {
  const changes = new Map<number, Patch>();
  const stage = (i: number, k: Field, v: string) => {
    const before = changes.get(i) ?? {};
    if (before[k] !== undefined && before[k] !== v)
      throw Error('重叠选区包含不同的修改，请分别操作');
    before[k] = v;
    changes.set(i, before);
  };
  if (
    act === 'paste' &&
    boxes.length === 1 &&
    boxes[0].top === boxes[0].bottom &&
    boxes[0].left === boxes[0].right
  ) {
    const b = boxes[0];
    bound(list, keys, b);
    if (list.length === rows.length && list.every((e, i) => e.i === i))
      return pasteBlock(rows, b.top, keys.slice(b.left), text);
    const block = parseClipboard(text, true);
    if (
      !block.length ||
      b.top + block.length > list.length ||
      block.some((v) => v.length + b.left > keys.length)
    )
      throw Error('超出筛选结果，清除排序和筛选后可追加行');
    for (const [n, line] of block.entries()) {
      const cols = keys.slice(b.left, b.left + line.length);
      changes.set(
        list[b.top + n].i,
        patchOf(
          cols.map((k) => fields[k]),
          cols,
          line,
        ),
      );
    }
  } else {
    const block = act === 'paste' ? parseClipboard(text, true) : [];
    for (const b of boxes) {
      if (
        act === 'paste' &&
        (!block.length ||
          !block[0].length ||
          block.some((t) => t.length !== block[0].length) ||
          (b.bottom - b.top + 1) % block.length ||
          (b.right - b.left + 1) % block[0].length)
      )
        throw Error('粘贴区域大小与选区不匹配，请只点起始格或选择整倍数区域');
      eachCell(list, keys, [b], ({ r, i }, k, y, x) => {
        let v = '';
        if (act === 'down') {
          if (y === b.top) return;
          v = list[b.top].r[k];
        }
        if (act === 'paste')
          v = block[(y - b.top) % block.length][(x - b.left) % block[0].length];
        if (act === 'replace') {
          if (!text || !r[k].includes(text)) return;
          v = r[k].split(text).join(replacement);
        }
        stage(i, k, patchOf([fields[k]], [k], [v])[k] ?? '');
      });
    }
  }
  return rows.map((r, i) => (changes.has(i) ? editRow(r, changes.get(i)!) : r));
}

export function matches(
  list: Entry[],
  keys: Field[],
  find: string,
  scope?: Field,
  boxes?: Box[],
) {
  const result: { i: number; j: number; old: string }[] = [];
  if (find && list.length && keys.length)
    eachCell(
      list,
      keys,
      boxes ?? [box(0, 0, list.length - 1, keys.length - 1)],
      ({ r }, k, i, j) => {
        if ((!scope || scope === k) && r[k].includes(find))
          result.push({ i, j, old: r[k] });
      },
    );
  return result;
}
