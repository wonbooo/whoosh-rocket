import type { Metric, Scenario } from './definition';
import type { ScenarioRow } from './rows';
import { detailKeys, measures, type ScenarioSettings } from './settings';
import { numeric, rounded } from './reviews';

export function chooseMetric(
  scene: Scenario,
  measure: ScenarioSettings['measure'],
): Metric {
  if (!measure || measure === 'metric') return scene.metric;
  return {
    kind: measure === 'documents' ? 'documents' : 'rows',
    label: measures[measure],
  };
}
export function partitionOf(metric: Metric, row: ScenarioRow) {
  if (!metric.unit) return '';
  const unit = row.values[metric.unit];
  const book = row.source === 'voucher' ? row.values.book : '';
  if (!unit || (row.source === 'voucher' && !book)) return '缺少计量口径';
  return (book ? String(book) + ' / ' : '') + String(unit);
}
export const groupOf = (row: ScenarioRow, group: string) =>
  String(row.values[group] ?? '（未填）');
class Sum {
  total = 0;
  error = 0;
  add(x: number) {
    const n = this.total + x;
    this.error +=
      Math.abs(this.total) >= Math.abs(x)
        ? this.total - n + x
        : x - n + this.total;
    this.total = n;
  }
  get value() {
    const n = this.total + this.error;
    if (!Number.isFinite(n))
      throw new Error('统计结果超出范围，请缩小查询范围');
    return n;
  }
}
class Bucket {
  docs = new Set<string>();
  numerator = new Sum();
  denominator = new Sum();
  rows = 0;
  attention = 0;
  skipped = 0;
  add(row: ScenarioRow, m: Metric) {
    this.docs.add(row.doc);
    this.rows++;
    if (row.attention) this.attention++;
    if (m.field) {
      const n = numeric(row.values, m.field);
      const d = m.denominator ? numeric(row.values, m.denominator) : 1;
      if (
        n === null ||
        d === null ||
        d <= 0 ||
        (m.unit && !row.values[m.unit]) ||
        (row.source === 'voucher' && !row.values.book)
      ) {
        this.skipped++;
        return;
      }
      this.numerator.add(n);
      this.denominator.add(d);
    }
  }
  stats(m: Metric, attention: boolean) {
    const value = attention
      ? this.attention
      : m.kind === 'rows'
        ? this.rows
        : m.kind === 'documents'
          ? this.docs.size
          : this.rows === this.skipped
            ? null
            : m.kind === 'rate'
              ? rounded((this.numerator.value / this.denominator.value) * 100)
              : rounded(this.numerator.value);
    if (value !== null && !Number.isFinite(value))
      throw new Error('指标结果超出范围');
    return {
      rows: this.rows,
      docs: this.docs.size,
      attention: this.attention,
      skipped: this.skipped,
      value,
    };
  }
}
export interface SliceOptions {
  group: string;
  measure: ScenarioSettings['measure'];
  only?: boolean;
  search?: string;
  filters?: Record<string, string>;
  partition?: string;
  category?: string;
  source?: string;
}
export function aggregate(
  scene: Scenario,
  rows: ScenarioRow[],
  o: SliceOptions,
) {
  const metric = chooseMetric(scene, o.measure);
  const keys = detailKeys(scene);
  const term = o.search?.trim().toLowerCase();
  const parts = new Map<string, ScenarioRow[]>();
  let matches = 0;
  for (const row of rows) {
    if ((o.only && !row.attention) || (o.source && o.source !== row.source))
      continue;
    if (
      term &&
      !keys.some((k) =>
        String(row.values[k] ?? '')
          .toLowerCase()
          .includes(term),
      )
    )
      continue;
    const part = partitionOf(metric, row);
    const arr = parts.get(part);
    if (arr) arr.push(row);
    else parts.set(part, [row]);
    matches++;
  }
  if (metric.unit && o.partition && !parts.has(o.partition))
    parts.set(o.partition, []);
  const partitions = Array.from(parts, ([name, v]) => ({
    name,
    count: v.length,
  })).sort(
    (a, b) =>
      Number(a.name === '缺少计量口径') - Number(b.name === '缺少计量口径') ||
      b.count - a.count ||
      a.name.localeCompare(b.name, 'zh-CN'),
  );
  const unit =
    o.partition != null && parts.has(o.partition)
      ? o.partition
      : (partitions[0]?.name ?? '');
  const visible = parts.get(unit) ?? [];
  const buckets = new Map<string, Bucket>();
  const all = new Bucket();
  for (const row of visible) {
    all.add(row, metric);
    const label = groupOf(row, o.group);
    let group = buckets.get(label);
    if (!group) {
      group = new Bucket();
      buckets.set(label, group);
    }
    group.add(row, metric);
  }
  const byAttention = o.measure === 'attention';
  const stats = all.stats(metric, byAttention);
  const date =
    /^(?:month|date|until|due|made|start|end|from|created|posted|license)$/.test(
      o.group,
    );
  const groups = Array.from(buckets, ([name, b]) => ({
    name,
    ...b.stats(metric, byAttention),
  })).sort((a, b) =>
    date
      ? a.name.localeCompare(b.name)
      : a.value === b.value
        ? b.rows - a.rows
        : a.value === null
          ? 1
          : b.value === null
            ? -1
            : Math.abs(b.value) - Math.abs(a.value),
  );
  const category =
    o.category && buckets.has(o.category) ? o.category : undefined;
  const details = category
    ? visible.filter((row) => groupOf(row, o.group) === category)
    : visible;
  return {
    stats,
    metric,
    partitions,
    unit,
    groups,
    details,
    category,
    matches,
    visible,
  };
}
export type Summary = ReturnType<typeof aggregate>;
const format = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 6 });
export function display(value: number | null, metric?: Metric) {
  if (value == null) return '—';
  const n =
    value !== 0 && Math.abs(value) < 0.000001
      ? value.toExponential(3)
      : format.format(value);
  return n + (metric?.kind === 'rate' ? '%' : '');
}
