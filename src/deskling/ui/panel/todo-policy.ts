import type { Todo } from '../../types';

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/** 到期前的提醒档位：`[至少还剩多少毫秒, 提醒间隔]`，从宽到窄匹配。 */
const AHEAD_STEPS: ReadonlyArray<readonly [number, number]> = [
  [3 * DAY_MS, DAY_MS],
  [DAY_MS, 12 * HOUR_MS],
  [6 * HOUR_MS, 4 * HOUR_MS],
  [HOUR_MS, HOUR_MS],
  [15 * MINUTE_MS, 20 * MINUTE_MS],
  [0, 5 * MINUTE_MS],
];

const OVERDUE_FRESH_INTERVAL_MS = 30 * MINUTE_MS;
const OVERDUE_OLD_INTERVAL_MS = 6 * HOUR_MS;
const OVERDUE_STOP_MS = 7 * DAY_MS;
const AHEAD_START_MS = 7 * DAY_MS;
const REMINDER_TEXT_MAX = 18;

/** 按「距到期还有多久」取提醒间隔；Infinity 表示这一阶段不再提醒。 */
export function reminderIntervalMs(remainingMs: number): number {
  if (remainingMs <= 0) {
    const overdueBy = -remainingMs;
    if (overdueBy >= OVERDUE_STOP_MS) return Number.POSITIVE_INFINITY;
    return overdueBy >= DAY_MS
      ? OVERDUE_OLD_INTERVAL_MS
      : OVERDUE_FRESH_INTERVAL_MS;
  }
  if (remainingMs > AHEAD_START_MS) return Number.POSITIVE_INFINITY;
  for (const [minRemaining, interval] of AHEAD_STEPS) {
    if (remainingMs >= minRemaining) return interval;
  }
  return 5 * MINUTE_MS;
}

/** 这一条待办下一次该在什么时候提醒（对齐 dsh-pet 的排期规则）。 */
export function nextReminderAt(todo: Todo, now: number): number | null {
  if (todo.done || todo.dueAt === null) return null;
  const intervalNow = reminderIntervalMs(todo.dueAt - now);
  if (!Number.isFinite(intervalNow)) return null;
  if (todo.lastRemindedAt !== null) return todo.lastRemindedAt + intervalNow;
  const remainingAtCreation = todo.dueAt - todo.createdAt;
  if (remainingAtCreation > AHEAD_START_MS) return todo.createdAt + intervalNow;
  const intervalAtCreation = reminderIntervalMs(remainingAtCreation);
  const step = Math.min(
    Number.isFinite(intervalAtCreation) ? intervalAtCreation : 0,
    Math.max(0, remainingAtCreation),
  );
  return todo.createdAt + step;
}

export type DueReminder = { todo: Todo; at: number };

/** 从清单里挑一条到点的提醒：一拍最多一条，按提醒时刻、再按到期先后。 */
export function pickReminder(
  todos: readonly Todo[],
  now: number,
): DueReminder | null {
  let best: DueReminder | null = null;
  for (const todo of todos) {
    const at = nextReminderAt(todo, now);
    if (at === null || at > now) continue;
    if (best === null || at < best.at) {
      best = { todo, at };
      continue;
    }
    if (at === best.at) {
      const due = todo.dueAt ?? Number.POSITIVE_INFINITY;
      const bestDue = best.todo.dueAt ?? Number.POSITIVE_INFINITY;
      if (due < bestDue) best = { todo, at };
    }
  }
  return best;
}

/** 毫秒差 → 人话（25分钟 / 3小时 / 2天）。 */
export function spanText(ms: number): string {
  const minutes = Math.max(1, Math.round(Math.abs(ms) / MINUTE_MS));
  if (minutes < 60) return `${minutes}分钟`;
  const hours = Math.max(1, Math.round(minutes / 60));
  if (hours < 24) return `${hours}小时`;
  return `${Math.max(1, Math.round(hours / 24))}天`;
}

export function truncateTodoText(text: string, max: number): string {
  const chars = Array.from(text);
  return chars.length <= max ? text : chars.slice(0, max).join('') + '…';
}

/** 一条提醒的气泡文案。 */
export function reminderText(todo: Todo, now: number): string {
  const label = truncateTodoText(todo.text, REMINDER_TEXT_MAX);
  const dueAt = todo.dueAt ?? now;
  if (dueAt <= now) {
    if (now - dueAt < MINUTE_MS) return `「${label}」到点啦，记得处理`;
    return `「${label}」已经逾期${spanText(now - dueAt)}啦，记得处理`;
  }
  return `「${label}」还有${spanText(dueAt - now)}就到点啦`;
}

/** 展示排序：未完成在前；有手动 order 时按 order，否则到期近的在前、无期限垫底。 */
export function sortTodos(list: readonly Todo[]): Todo[] {
  const manual = list.some(
    (todo) => todo.order !== null && todo.order !== undefined,
  );
  return [...list].sort((a, b) => {
    if (a.done !== b.done) return a.done ? 1 : -1;
    if (a.done) return (b.completedAt ?? 0) - (a.completedAt ?? 0);
    if (manual) {
      const aOrder = a.order ?? Number.MAX_SAFE_INTEGER;
      const bOrder = b.order ?? Number.MAX_SAFE_INTEGER;
      if (aOrder !== bOrder) return aOrder - bOrder;
    }
    const aDue = a.dueAt ?? Number.POSITIVE_INFINITY;
    const bDue = b.dueAt ?? Number.POSITIVE_INFINITY;
    if (aDue !== bDue) return aDue - bDue;
    return a.createdAt - b.createdAt;
  });
}
