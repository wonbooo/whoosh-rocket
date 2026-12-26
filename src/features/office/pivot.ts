import {
  key,
  numberValue,
  label,
  order,
  type DataSet,
} from '../insights/lines';
import { iso } from '../insights/dates';
import type { Grid } from './workbooks';
import type { Cell } from './files';
import {
  pivotSchema,
  calculations,
  type Pivot,
  type Value,
} from './pivotSchema';
type Row = Grid['rows'][number];
const prefix = '关联 · ';
export function dataGrid(data: DataSet): Grid {
  const cols = order.filter((k) =>
    data.rows.some((r) => r[k] != null && r[k] !== ''),
  );
  if (!cols.length)
    throw new Error(data.source + ' 本次没有返回明细，换个范围后重试');
  return {
    title: data.source,
    headers: cols.map((k) => label(data.id, k)),
    rows: data.rows.map((r) => cols.map((k) => r[k] ?? '')),
  };
}
function idx(g: Grid, k: string) {
  const n = g.headers.indexOf(k);
  if (n < 0) throw new Error('来源 ' + g.title + ' 缺少字段 ' + k);
  return n;
}
export function joinGrids(a: Grid, b: Grid, keys: Pivot['keys']) {
  if (!!a.demo !== !!b.demo) throw new Error('虚构示例只能和虚构示例关联');
  if (!keys.length) throw new Error('请指定关联键');
  const left = keys.map((k) => idx(a, k.left)),
    right = keys.map((k) => idx(b, k.right));
  if (
    new Set(left).size !== left.length ||
    new Set(right).size !== right.length
  )
    throw new Error('同一列不能重复作为关联键');
  const makeKey = (r: Row, ids: number[]) => {
    const parts = ids.map((i) => String(r[i]).trim());
    return parts.every(Boolean) ? key(...parts) : '';
  };
  const map = new Map<string, Row>();
  for (const r of b.rows) {
    const k = makeKey(r, right);
    if (!k) throw new Error('关联表有空键，请清理或调整组合键');
    if (map.has(k))
      throw new Error(
        '关联表的键没有唯一对应行，请使用组合键或先汇总。已停止关联以免重复计数。',
      );
    map.set(k, r);
  }
  const used = new Set<string>();
  let unmatched = 0,
    repeated = false;
  const headers = [...a.headers, ...b.headers.map((c) => prefix + c)];
  if (new Set(headers).size !== headers.length)
    throw new Error('关联后的字段重名');
  if (headers.length * a.rows.length > 4000000)
    throw new Error('关联后超过 400 万个单元格，请缩小范围');
  const empty = b.headers.map(() => '');
  const rows = a.rows.map((r) => {
    const k = makeKey(r, left),
      other = map.get(k);
    if (!other) unmatched++;
    else {
      if (used.has(k)) repeated = true;
      used.add(k);
    }
    return [...r, ...(other ?? empty)];
  });
  return {
    grid: {
      title: a.title + ' × ' + b.title,
      headers,
      rows,
      ...(a.guards || b.guards
        ? {
            guards: {
              ...a.guards,
              ...Object.fromEntries(
                Object.entries(b.guards ?? {}).map(([k, v]) => [
                  prefix + k,
                  v.map((label) => prefix + label),
                ]),
              ),
            },
            protectedFields: [
              ...(a.protectedFields ?? []),
              ...(b.protectedFields ?? []).map((label) => prefix + label),
            ],
          }
        : {}),
      ...(a.demo ? { demo: true } : {}),
    },
    unmatched,
    repeated,
    unused: b.rows.length - used.size,
  };
}
export function valueLabel(v: Value) {
  return (
    v.name.trim() ||
    (v.field === '*' ? '' : v.field + ' · ') + calculations[v.operation]
  );
}
export function percentage(v: Value) {
  return ['rate', 'share', 'completion'].includes(v.operation);
}
function nice(n: number) {
  if (!Number.isFinite(n)) throw new Error('透视值超出可计算范围');
  return Number(n.toPrecision(14));
}
type Part = { label: string; id: string; items: Row[]; total?: boolean };
export interface PivotCell {
  value?: number;
  items: Row[];
  alert: boolean;
  valueIndex: number;
  note?: string;
}
const total = '*';
function datePart(v: string, grain: Pivot['grain']) {
  if (!v) return '';
  const day = iso(/^\d{4}-\d\d$/.test(v) ? v + '-01' : v);
  if (grain === 'month') return day.slice(0, 7);
  if (grain === 'year') return day.slice(0, 4);
  if (grain === 'quarter')
    return day.slice(0, 4) + ' Q' + Math.ceil(+day.slice(5, 7) / 3);
  return day;
}
function distinctUnit(g: Grid, items: Row[], field: string) {
  if (g.guards && Object.hasOwn(g.guards, field)) {
    return g.guards[field].some((label) => {
      const i = idx(g, label);
      const first = items[0]?.[i];
      return (
        first == null ||
        String(first).trim() === '' ||
        items.some((row) => row[i] !== first)
      );
    });
  }
  const p = field.startsWith(prefix) ? prefix : '';
  const unitFields = [
    p + '组织',
    ...(/金额|单价|成本|价格|运费|赔付|余额/.test(field)
      ? [p + '币别', p + '币种']
      : []),
    ...(/数量|单价|入库|收料|库存|在途|补货|量$|合格数|检验数|采购价/.test(
      field,
    )
      ? [p + '单位', p + '计量单位']
      : []),
  ];
  return unitFields.some((label) => {
    const i = g.headers.indexOf(label);
    return i >= 0 && new Set(items.map((r) => r[i])).size > 1;
  });
}
function inspect(
  g: Grid,
  items: Row[],
  v: Value,
  base: Row[],
  shares: Map<Row[], Map<string, number | string>>,
): { value?: number; note?: string } {
  if (!items.length) return {};
  if (v.operation === 'count') return { value: items.length };
  const i = idx(g, v.field);
  const values = items.map((r) => r[i]).filter((n) => String(n).trim() !== '');
  if (v.operation === 'distinct')
    return { value: new Set(values.map(String)).size };
  if (!values.length) return { note: '无数值' };
  if (
    !['min', 'max', 'avg'].includes(v.operation) &&
    [v.field, v.other].some((k) => k && g.protectedFields?.includes(k))
  )
    return { note: '参数或单价不可直接合计' };
  if (v.operation !== 'share' && distinctUnit(g, items, v.field))
    return { note: '跨组织、币别或单位，不合计' };
  function numbers(rows: Row[], j: number) {
    return rows.flatMap((row) => numberValue(row[j]) ?? []);
  }
  const a = numbers(items, i);
  const sum = (arr: number[]) => arr.reduce((n, t) => n + t, 0);
  const n = sum(a);
  const complete = a.length === items.length;
  if (
    !complete &&
    ['rate', 'completion', 'difference', 'share'].includes(v.operation)
  )
    return { note: '计算字段有空值' };
  const result = (value: number) => ({
    value: nice(value),
    note: complete
      ? undefined
      : '已忽略 ' + (items.length - a.length) + ' 个空值',
  });
  if (v.operation === 'avg') return result(n / a.length);
  if (v.operation === 'min')
    return result(a.reduce((m, t) => (t < m ? t : m), Infinity));
  if (v.operation === 'max')
    return result(a.reduce((m, t) => (t > m ? t : m), -Infinity));
  if (v.operation === 'sum') return result(n);
  let denom = v.target;
  if (v.operation === 'share') {
    const cache = shares.get(base) ?? new Map<string, number | string>();
    shares.set(base, cache);
    if (!cache.has(v.field)) {
      const all = numbers(base, i);
      cache.set(
        v.field,
        all.length !== base.length
          ? '分母包含空值'
          : distinctUnit(g, base, v.field)
            ? '跨组织、币别或单位，不合计'
            : sum(all),
      );
    }
    const d = cache.get(v.field);
    if (typeof d === 'string') return { note: d };
    denom = d;
  } else if (
    v.operation === 'difference' ||
    v.operation === 'rate' ||
    v.other
  ) {
    if (!v.other) throw new Error('请选择第二个计算字段');
    if (
      g.guards &&
      Object.hasOwn(g.guards, v.field) &&
      Object.hasOwn(g.guards, v.other)
    ) {
      const units = (field: string) =>
        g.guards![field].map((k) => [
          k.replace(/^关联 · /, ''),
          items[0][idx(g, k)],
        ]);
      if (JSON.stringify(units(v.field)) !== JSON.stringify(units(v.other)))
        return { note: '两个计算字段的计量口径不一致' };
    }
    const b = numbers(items, idx(g, v.other));
    if (b.length !== items.length || distinctUnit(g, items, v.other))
      return { note: '对照列缺值或单位不一致' };
    denom = sum(b);
  }
  if (denom == null) throw new Error('请设置有效的目标值或目标字段');
  if (v.operation === 'difference') return result(n - denom);
  if (denom === 0) return { note: '分母为零' };
  return result((n / denom) * 100);
}
export function makePivot(g: Grid, raw: Pivot, repeated = false) {
  const o = pivotSchema.parse(raw);
  if (
    new Set([...o.rows, ...o.columns]).size !==
    o.rows.length + o.columns.length
  )
    throw new Error('行和列的维度不能重复');
  const fi = o.filter ? idx(g, o.filter.field) : -1,
    search = o.filter?.value.trim().toLowerCase() ?? '';
  const rows = search
    ? g.rows.filter((row) => {
        const v = String(row[fi]).toLowerCase();
        return o.filter!.exact ? v === search : v.includes(search);
      })
    : g.rows;
  if (!rows.length) throw new Error('没有符合条件的明细');
  for (const v of o.values) {
    if (v.operation !== 'count') idx(g, v.field);
    if (v.other) idx(g, v.other);
    if (
      repeated &&
      !['count', 'distinct', 'min', 'max'].includes(v.operation) &&
      [v.field, v.other].some((k) => k?.startsWith(prefix))
    )
      throw new Error(
        '多行主表引用了同一关联行，请使用主表数值或去重计数，以免将关联表的数值计算多次',
      );
  }
  const partition = (columns: string[]) => {
    const indexes = columns.map((col) => idx(g, col)),
      parts = new Map<string, Part>(),
      lookup = new Map<Row, string>();
    if (indexes.length)
      for (const r of rows) {
        const labels = indexes.map((i, n) => {
          const v = String(r[i]).trim();
          return columns[n] === o.date ? datePart(v, o.grain) : v;
        });
        const id = key(...labels);
        const part = parts.get(id) ?? {
          id,
          label: labels.map((l) => l || '（空白）').join(' / '),
          items: [] as Row[],
        };
        part.items.push(r);
        parts.set(id, part);
        lookup.set(r, id);
      }
    const ordered = Array.from(parts.values()).sort((a, b) =>
      a.label.localeCompare(b.label, 'zh', { numeric: true }),
    );
    if (!indexes.length || o.showTotals)
      ordered.push({ label: '合计', id: total, items: rows, total: true });
    return { ordered, lookup };
  };
  const { ordered: groups } = partition(o.rows),
    { ordered: cols, lookup } = partition(o.columns);
  if (
    groups.length * cols.length * o.values.length > 60000 ||
    cols.length * o.values.length > 200
  )
    throw new Error('交叉表过大，请减少维度、筛选明细或把高频字段放到行');
  const headers = [
    o.rows.join(' / ') || '全部记录',
    ...cols.flatMap((c) =>
      o.values.map(
        (v) =>
          (o.columns.length ? c.label + ' · ' : '') +
          valueLabel(v) +
          (percentage(v) ? ' (%)' : ''),
      ),
    ),
  ];
  const shares = new Map<Row[], Map<string, number | string>>();
  const results = groups.map((p) => {
    const buckets = new Map<string, Row[]>();
    for (const r of p.items) {
      const k = lookup.get(r);
      if (k) {
        const bucket = buckets.get(k) ?? [];
        bucket.push(r);
        buckets.set(k, bucket);
      }
    }
    const cells = cols.flatMap((c) =>
      o.values.map((v, valueIndex): PivotCell => {
        const items = c.total ? p.items : (buckets.get(c.id) ?? []);
        const computed = inspect(g, items, v, c.items, shares);
        const alert =
          computed.value != null &&
          v.threshold != null &&
          (v.warning === 'below'
            ? computed.value < v.threshold
            : v.warning === 'above' && computed.value > v.threshold);
        return { ...computed, alert, items, valueIndex };
      }),
    );
    return { ...p, cells };
  });
  const table: Cell[][] = [
    headers,
    ...results.map((p) => [p.label, ...p.cells.map((c) => c.value ?? c.note)]),
  ];
  return { headers, results, table, rows };
}
