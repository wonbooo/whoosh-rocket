import { type RefObject, useEffect, useMemo, useRef, useState } from 'react';
import { dueLabel } from './todo-format';

/** 周一为一周首日，与国内日历习惯一致（对齐 dsh-pet）。 */
const WEEK_HEAD = ['一', '二', '三', '四', '五', '六', '日'] as const;

/** 分钟档位：与提醒的最短间隔一致。 */
const MINUTE_STEP = 5;

/** 没选过日期时的默认时分：早上九点。 */
const DEFAULT_HOUR = 9;

type Mode = 'day' | 'hour' | 'minute';

type MonthCell = { date: Date; out: boolean };

/** 某月的日历格：周一起算，补满整周。 */
export function monthCells(year: number, month: number): MonthCell[] {
  const first = new Date(year, month, 1);
  const lead = (first.getDay() + 6) % 7;
  const days = new Date(year, month + 1, 0).getDate();
  const rows = Math.ceil((lead + days) / 7);
  const cells: MonthCell[] = [];
  for (let index = 0; index < rows * 7; index += 1) {
    const date = new Date(year, month, 1 - lead + index);
    cells.push({ date, out: date.getMonth() !== month });
  }
  return cells;
}

function sameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

/**
 * 自绘到期时间选择器：日期 / 小时 / 分钟三种网格，周一起算，分钟 5 分钟一档。
 * 交互对齐 dsh-pet：点日期选日、点时分标签切网格、今天/清除/完成。
 */
export function DuePicker({
  initial,
  triggerRef,
  onConfirm,
  onClear,
  onClose,
}: {
  initial: number | null;
  triggerRef: RefObject<HTMLButtonElement | null>;
  onConfirm: (at: number) => void;
  onClear: () => void;
  onClose: () => void;
}) {
  const start = initial !== null ? new Date(initial) : null;
  const [picked, setPicked] = useState<Date | null>(() =>
    start
      ? new Date(start.getFullYear(), start.getMonth(), start.getDate())
      : null,
  );
  const [hour, setHour] = useState(start ? start.getHours() : DEFAULT_HOUR);
  const [minute, setMinute] = useState(
    start
      ? Math.min(55, Math.floor(start.getMinutes() / MINUTE_STEP) * MINUTE_STEP)
      : 0,
  );
  const [view, setView] = useState(() => {
    const anchor = start ?? new Date();
    return new Date(anchor.getFullYear(), anchor.getMonth(), 1);
  });
  const [mode, setMode] = useState<Mode>('day');
  const [error, setError] = useState('');
  const rootRef = useRef<HTMLDivElement>(null);

  // 点选择器外面就收起；触发按钮自己负责开/关，不算「外面」。
  useEffect(() => {
    const onDown = (event: PointerEvent): void => {
      const target = event.target as Node | null;
      if (target === null) return;
      if (rootRef.current?.contains(target)) return;
      if (triggerRef.current?.contains(target)) return;
      onClose();
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => document.removeEventListener('pointerdown', onDown, true);
  }, [onClose, triggerRef]);

  const cells = useMemo(
    () => monthCells(view.getFullYear(), view.getMonth()),
    [view],
  );
  const today = new Date();
  const dueMs =
    picked === null
      ? null
      : new Date(
          picked.getFullYear(),
          picked.getMonth(),
          picked.getDate(),
          hour,
          minute,
        ).getTime();

  const pickDay = (date: Date): void => {
    setPicked(new Date(date.getFullYear(), date.getMonth(), date.getDate()));
    setView(new Date(date.getFullYear(), date.getMonth(), 1));
    setMode('day');
    setError('');
  };

  const done = (): void => {
    if (dueMs === null) {
      onClear();
      return;
    }
    if (dueMs < Date.now()) {
      setError('这个时间已经过去了，换一个吧');
      return;
    }
    onConfirm(dueMs);
  };

  const title =
    mode === 'day'
      ? `${view.getFullYear()}年${view.getMonth() + 1}月`
      : mode === 'hour'
        ? '选择小时'
        : '选择分钟';

  const cellBase =
    'flex h-[28px] items-center justify-center rounded-[8px] text-[13px] leading-none';
  const chipBase =
    'flex h-[28px] items-center justify-center rounded-[8px] text-[13px] leading-none';

  return (
    <div
      id="todo-due-picker"
      ref={rootRef}
      className="cute-card absolute left-3 right-3 top-[42px] z-10 p-3"
      role="dialog"
      aria-label="选择提醒时间"
    >
      <div className="flex items-center gap-1">
        {mode === 'day' ? (
          <button
            type="button"
            aria-label="上个月"
            className="h-6 w-6 rounded text-[15px] leading-none text-[rgba(43,43,43,0.55)] hover:bg-black/[0.06]"
            onClick={() =>
              setView(new Date(view.getFullYear(), view.getMonth() - 1, 1))
            }
          >
            ‹
          </button>
        ) : (
          <span className="h-6 w-6" />
        )}
        <span className="flex-1 text-center text-[13px] font-semibold text-[#2b2b2b]">
          {title}
        </span>
        {mode === 'day' ? (
          <button
            type="button"
            aria-label="下个月"
            className="h-6 w-6 rounded text-[15px] leading-none text-[rgba(43,43,43,0.55)] hover:bg-black/[0.06]"
            onClick={() =>
              setView(new Date(view.getFullYear(), view.getMonth() + 1, 1))
            }
          >
            ›
          </button>
        ) : (
          <span className="h-6 w-6" />
        )}
      </div>

      {mode === 'day' ? (
        <>
          <div className="mt-1 grid grid-cols-7 gap-0.5 text-center text-[11px] text-[rgba(43,43,43,0.4)]">
            {WEEK_HEAD.map((name) => (
              <span key={name}>{name}</span>
            ))}
          </div>
          <div
            id="todo-calendar-grid"
            className="mt-0.5 grid grid-cols-7 gap-0.5"
          >
            {cells.map((cell) => {
              const selected = picked !== null && sameDay(picked, cell.date);
              const isToday = sameDay(today, cell.date);
              return (
                <button
                  key={cell.date.getTime()}
                  type="button"
                  className={`${cellBase} ${
                    selected
                      ? 'bg-[#4a7dff] font-semibold text-white'
                      : cell.out
                        ? 'text-[rgba(43,43,43,0.25)] hover:bg-black/[0.05]'
                        : 'text-[#2b2b2b] hover:bg-black/[0.05]'
                  } ${isToday && !selected ? 'ring-1 ring-inset ring-[#4a7dff]/60' : ''}`}
                  aria-label={`${cell.date.getMonth() + 1}月${cell.date.getDate()}日`}
                  aria-pressed={selected}
                  onClick={() => pickDay(cell.date)}
                >
                  {cell.date.getDate()}
                </button>
              );
            })}
          </div>
        </>
      ) : mode === 'hour' ? (
        <div className="mt-1.5 grid grid-cols-6 gap-0.5">
          {Array.from({ length: 24 }, (_, value) => (
            <button
              key={value}
              type="button"
              className={`${chipBase} ${
                hour === value
                  ? 'bg-[#4a7dff] font-semibold text-white'
                  : 'text-[#2b2b2b] hover:bg-black/[0.05]'
              }`}
              aria-label={`${value} 时`}
              onClick={() => {
                setHour(value);
                setMode('day');
              }}
            >
              {pad2(value)}
            </button>
          ))}
        </div>
      ) : (
        <div className="mt-1.5 grid grid-cols-4 gap-0.5">
          {Array.from(
            { length: 60 / MINUTE_STEP },
            (_, index) => index * MINUTE_STEP,
          ).map((value) => (
            <button
              key={value}
              type="button"
              className={`${chipBase} ${
                minute === value
                  ? 'bg-[#4a7dff] font-semibold text-white'
                  : 'text-[#2b2b2b] hover:bg-black/[0.05]'
              }`}
              aria-label={`${value} 分`}
              onClick={() => {
                setMinute(value);
                setMode('day');
              }}
            >
              {pad2(value)}
            </button>
          ))}
        </div>
      )}

      <div className="mt-1.5 flex items-center gap-1">
        <button
          type="button"
          className="rounded px-1.5 py-0.5 text-[13px] text-[#4a7dff] hover:bg-[rgba(74,125,255,0.1)]"
          onClick={() => pickDay(new Date())}
        >
          今天
        </button>
        <button
          type="button"
          className="rounded px-1.5 py-0.5 text-[13px] text-[#4a7dff] hover:bg-[rgba(74,125,255,0.1)]"
          onClick={() => onClear()}
        >
          清除
        </button>
        <span className="flex-1" />
        <button
          type="button"
          className={`rounded-[8px] border px-1.5 py-0.5 text-[13px] ${
            mode === 'hour'
              ? 'border-[#4a7dff]/55 bg-[rgba(74,125,255,0.08)] font-semibold text-[#4a7dff]'
              : 'border-black/[0.13] bg-white/90 text-[#2b2b2b] hover:bg-black/[0.05]'
          }`}
          aria-label="选择小时"
          onClick={() => setMode(mode === 'hour' ? 'day' : 'hour')}
        >
          {pad2(hour)}
        </button>
        <span className="text-[13px] text-[rgba(43,43,43,0.4)]">:</span>
        <button
          type="button"
          className={`rounded-[8px] border px-1.5 py-0.5 text-[13px] ${
            mode === 'minute'
              ? 'border-[#4a7dff]/55 bg-[rgba(74,125,255,0.08)] font-semibold text-[#4a7dff]'
              : 'border-black/[0.13] bg-white/90 text-[#2b2b2b] hover:bg-black/[0.05]'
          }`}
          aria-label="选择分钟"
          onClick={() => setMode(mode === 'minute' ? 'day' : 'minute')}
        >
          {pad2(minute)}
        </button>
        <button type="button" className="cute-btn-primary" onClick={done}>
          完成
        </button>
      </div>

      {dueMs !== null && (
        <div
          className="mt-1 truncate text-[11px] text-[rgba(43,43,43,0.42)]"
          title={dueLabel(dueMs, Date.now())}
        >
          {dueLabel(dueMs, Date.now())}
        </div>
      )}
      {error && <div className="mt-1 text-[11px] text-[#d94f3d]">{error}</div>}
    </div>
  );
}
