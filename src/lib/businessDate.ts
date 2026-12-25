// 金蝶日历按组织时区计算。中国部署默认使用上海时间。
export const BUSINESS_TIME_ZONE =
  import.meta.env.VITE_KD_TIME_ZONE || 'Asia/Shanghai';
const formatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: BUSINESS_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
export function businessDay(now = new Date()) {
  const parts = Object.fromEntries(
    formatter.formatToParts(now).map(({ type, value }) => [type, value]),
  );
  return [parts.year, parts.month, parts.day].join('-');
}
export function toYmd(year: number, month: number, day: number) {
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    year < 1900 ||
    year > 9999 ||
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  )
    throw new Error('日期无效');
  return date.toISOString().slice(0, 10).replaceAll('-', '/');
}
export function excelSerialToYmd(serial: number, date1904 = false) {
  const day = Math.floor(serial);
  if (
    !Number.isFinite(day) ||
    (!date1904 && (day < 1 || day === 60)) ||
    day < 0
  )
    throw new Error('日期序号无效');
  const base = date1904
    ? Date.UTC(1904, 0, 1)
    : Date.UTC(1899, 11, day < 60 ? 31 : 30);
  const d = new Date(base + day * 86400000);
  return toYmd(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}
export function normalizeArrivalDate(
  value: unknown,
  formatted?: string,
  date1904 = false,
) {
  if (typeof value === 'number') return excelSerialToYmd(value, date1904);
  if (value instanceof Date)
    return toYmd(
      value.getUTCFullYear(),
      value.getUTCMonth() + 1,
      value.getUTCDate(),
    );
  const match = String(value ?? formatted ?? '')
    .trim()
    .match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/);
  if (match) return toYmd(Number(match[1]), Number(match[2]), Number(match[3]));
  throw new Error('到货日期格式无效');
}
