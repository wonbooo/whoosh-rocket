import type { ChartDatum } from './chartSpec';

/** 每个输入点是某个数值及其出现次数，不能按唯一值的个数再计数。 */
export function histogramBins(rows: ChartDatum[]): ChartDatum[] {
  const points = rows
    .map((d) => ({ x: Number(d.dimension), weight: d.value }))
    .sort((a, b) => a.x - b.x);
  if (!points.length) return [];
  const min = points[0].x;
  const max = points[points.length - 1].x;
  const n = points.reduce((total, d) => total + d.weight, 0);
  if (min === max) return [{ dimension: String(min), series: '', value: n }];

  const integers = points.every((d) => Number.isSafeInteger(d.x));
  const count = Math.min(24, Math.ceil(Math.log2(n)) + 1);
  const width = integers
    ? Math.ceil((max - min + 1) / count)
    : (max - min) / count;
  const length = integers ? Math.floor((max - min) / width) + 1 : count;
  // 小数区间左闭右开，末区间包含最大值。消除浮点运算产生的尾数后再比较和标注。
  const edges = Array.from({ length }, (_, i) =>
    i === 0
      ? min
      : integers
        ? min + i * width
        : Number((min + i * width).toPrecision(14)),
  );
  const distinct = edges.filter(
    (edge, i) =>
      i === 0 ||
      (edge > edges[i - 1] && edge < max) ||
      (integers && edge === max),
  );
  let cursor = 0;
  return distinct.map((left, i) => {
    const next = distinct[i + 1];
    const right = next == null ? max : integers ? next - 1 : next;
    let value = 0;
    while (
      cursor < points.length &&
      (next == null || points[cursor].x < next)
    ) {
      value += points[cursor++].weight;
    }
    const dimension = integers
      ? left === right
        ? String(left)
        : left + '–' + right
      : '[' + left + ', ' + right + (next == null ? ']' : ')');
    return { dimension, series: '', value };
  });
}
