import type { Todo } from '../../types';
import { spanText } from './todo-policy';

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

export type TodoUrgency = 'overdue' | 'soon' | 'today' | 'later' | 'undated';

const WEEKDAYS = [
  '周日',
  '周一',
  '周二',
  '周三',
  '周四',
  '周五',
  '周六',
] as const;

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function startOfDay(date: Date): number {
  return new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate(),
  ).getTime();
}

function dayDiff(target: Date, base: Date): number {
  return Math.round((startOfDay(target) - startOfDay(base)) / DAY_MS);
}

/** 到期时刻的绝对说法：「今天 18:00」「明天 09:00」「周五 20:00」「11月3日 09:00」。 */
export function dueLabel(dueAt: number | null, now: number): string {
  if (dueAt === null) return '无期限';
  const due = new Date(dueAt);
  const clock = `${pad2(due.getHours())}:${pad2(due.getMinutes())}`;
  const days = dayDiff(due, new Date(now));
  if (days === 0) return `今天 ${clock}`;
  if (days === 1) return `明天 ${clock}`;
  if (days === 2) return `后天 ${clock}`;
  if (days > 2 && days < 7) return `${WEEKDAYS[due.getDay()]} ${clock}`;
  return `${due.getMonth() + 1}月${due.getDate()}日 ${clock}`;
}

/** 相对说法：「还剩2小时」「已逾期3天」；无期限为空串。 */
export function remainingLabel(dueAt: number | null, now: number): string {
  if (dueAt === null) return '';
  if (dueAt <= now) return `已逾期${spanText(now - dueAt)}`;
  return `还剩${spanText(dueAt - now)}`;
}

export function todoUrgency(dueAt: number | null, now: number): TodoUrgency {
  if (dueAt === null) return 'undated';
  const remaining = dueAt - now;
  if (remaining <= 0) return 'overdue';
  if (remaining <= 6 * HOUR_MS) return 'soon';
  if (remaining <= DAY_MS) return 'today';
  return 'later';
}

/** 列表副标题：未完成 → 「今天 18:00 · 还剩2小时」；已完成 → 「已完成 · …」。 */
export function metaLabel(todo: Todo, now: number): string {
  if (todo.done) {
    return todo.dueAt === null
      ? '已完成'
      : `已完成 · ${dueLabel(todo.dueAt, now)}`;
  }
  if (todo.dueAt === null) return '无期限';
  const relative = remainingLabel(todo.dueAt, now);
  if (todo.dueAt <= now) return relative;
  return `${dueLabel(todo.dueAt, now)} · ${relative}`;
}

/** epoch 毫秒 → `datetime-local` 认的本地字符串。 */
export function formatDateTimeLocal(ms: number): string {
  const date = new Date(ms);
  return (
    `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}` +
    `T${pad2(date.getHours())}:${pad2(date.getMinutes())}`
  );
}

/** `datetime-local` 的值 → epoch 毫秒；空串/非法/不存在的日期返回 null。 */
export function parseDateTimeLocal(value: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(value.trim());
  if (!match) return null;
  const [year, month, day, hour, minute] = [
    Number(match[1]),
    Number(match[2]),
    Number(match[3]),
    Number(match[4]),
    Number(match[5]),
  ];
  if (
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31 ||
    hour > 23 ||
    minute > 59
  )
    return null;
  const date = new Date(year, month - 1, day, hour, minute, 0, 0);
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return null;
  }
  return date.getTime();
}
