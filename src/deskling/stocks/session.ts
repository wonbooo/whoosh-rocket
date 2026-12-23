/** 各市场交易时段：A 股北京时间、港股香港时间、美股纽约时间。 */
import type { StockMarket } from './model';

const SHANGHAI = 'Asia/Shanghai';
const NEW_YORK = 'America/New_York';
const WEEKDAY: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

type ZoneClock = { weekday: number; date: string; minutes: number };

function zoneClock(now: Date, timeZone: string): ZoneClock {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    weekday: 'short',
  }).formatToParts(now);
  const get = (type: string): string =>
    parts.find((part) => part.type === type)?.value ?? '';
  const hour = Number(get('hour'));
  const minute = Number(get('minute'));
  return {
    weekday: WEEKDAY[get('weekday')] ?? 1,
    date: `${get('year')}-${get('month')}-${get('day')}`,
    minutes: hour * 60 + minute,
  };
}

function timeZoneOf(market: StockMarket): string {
  return market === 'US' ? NEW_YORK : SHANGHAI;
}

export function todayInShanghai(now = new Date()): string {
  return zoneClock(now, SHANGHAI).date;
}

export function todayInMarket(market: StockMarket, now = new Date()): string {
  return zoneClock(now, timeZoneOf(market)).date;
}

export type StockSession = { open: boolean; label: string };

/**
 * A 股：9:30–11:30、13:00–15:00，9:15–9:30 是集合竞价。
 * 港股：9:30–12:00、13:00–16:00。
 * 美股：纽约时间 9:30–16:00。
 * 周末直接休市；法定节假日由行情日期判断。
 */
export function marketSession(
  market: StockMarket,
  now = new Date(),
): StockSession {
  const clock = zoneClock(now, timeZoneOf(market));
  if (clock.weekday === 0 || clock.weekday === 6)
    return { open: false, label: '休市' };
  const minutes = clock.minutes;
  if (market === 'US') {
    if (minutes < 9 * 60 + 30) return { open: false, label: '未开盘' };
    if (minutes < 16 * 60) return { open: true, label: '交易中' };
    return { open: false, label: '已收盘' };
  }
  if (market === 'HK') {
    if (minutes < 9 * 60 + 30) return { open: false, label: '未开盘' };
    if (minutes < 12 * 60) return { open: true, label: '交易中' };
    if (minutes < 13 * 60) return { open: false, label: '午休' };
    if (minutes < 16 * 60) return { open: true, label: '交易中' };
    return { open: false, label: '已收盘' };
  }
  if (minutes < 9 * 60 + 15) return { open: false, label: '未开盘' };
  if (minutes < 9 * 60 + 30) return { open: false, label: '集合竞价' };
  if (minutes < 11 * 60 + 30) return { open: true, label: '交易中' };
  if (minutes < 13 * 60) return { open: false, label: '午休' };
  if (minutes < 15 * 60) return { open: true, label: '交易中' };
  return { open: false, label: '已收盘' };
}

/** 兼容 A 股专用调用。 */
export function stockSession(now = new Date()): StockSession {
  return marketSession('SH', now);
}
