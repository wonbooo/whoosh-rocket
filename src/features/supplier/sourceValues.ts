// 对应 ERP 的日期和数值字段。空值与非法值不能按 0 进入评级。
export function sourceDay(value: string) {
  const day = /^(\d{4}-\d{2}-\d{2})(?:$|[T ])/u.exec(value.trim())?.[1];
  if (!day) return '';
  const t = Date.parse(day);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === day
    ? day
    : '';
}
export function sourceNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string') return null;
  const input = value.trim();
  if (
    !/^[+-]?(?:(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(
      input,
    )
  )
    return null;
  const parsed = Number(input.replaceAll(',', ''));
  return Number.isFinite(parsed) ? parsed : null;
}
export function sourceQuantity(value: unknown, source: string) {
  const n = sourceNumber(value);
  if (n == null)
    throw new Error(
      source + '数据不完整，数量缺失或格式错误，请核对金蝶分录。',
    );
  return n;
}
