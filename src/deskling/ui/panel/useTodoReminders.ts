import { type RefObject, useEffect, useRef } from 'react';
import type { Pet } from '../../engine/pet';
import type { Todo } from '../../types';
import type { BubbleApi } from '../contracts';
import { pickReminder, reminderText } from './todo-policy';

type ReminderOptions = {
  enabled: boolean;
  todos: Todo[];
  markReminded: (id: string, at: number) => void;
  petRef: RefObject<Pet | null>;
  bubble: BubbleApi;
  panelOpen: boolean;
  menuOpen: boolean;
  onLog: (tag: string, data: Record<string, unknown>) => void;
  /** 可选：把提醒念出来（语音开关由调用方判断）。 */
  speak?: (text: string) => void;
  /** 可选：窗口失焦时弹系统通知。 */
  notify?: (title: string, body: string) => void;
};

/** 提醒气泡停留 15 秒，与 dsh-pet 一致。 */
const REMINDER_HOLD_MS = 15 * 1000;
const TICK_MS = 60 * 1000;

/**
 * 待办提醒循环：60 秒一拍，最多提醒一条；睡觉、面板/菜单打开或页面不可见时跳过且不推进，
 * 下一拍再补，不会把提醒吞掉。
 */
export function useTodoReminders(options: ReminderOptions): void {
  const current = useRef(options);
  current.current = options;

  useEffect(() => {
    if (!options.enabled) return;
    let timer: number | null = null;

    const tick = (): void => {
      const {
        todos,
        markReminded,
        petRef,
        bubble,
        panelOpen,
        menuOpen,
        onLog,
      } = current.current;
      if (document.visibilityState !== 'visible') return;
      if (panelOpen || menuOpen) return;
      const pet = petRef.current;
      if (!pet || !pet.canSpeak()) return;
      const now = Date.now();
      const due = pickReminder(todos, now);
      if (due === null) return;
      const text = reminderText(due.todo, now);
      bubble.show(text, REMINDER_HOLD_MS);
      current.current.speak?.(text);
      if (!document.hasFocus()) current.current.notify?.('待办提醒', text);
      markReminded(due.todo.id, now);
      onLog('todo-remind', {
        id: due.todo.id,
        scheduledAt: due.at,
        dueAt: due.todo.dueAt,
      });
    };

    // 启动后先等一拍再检查，给待办异步加载留出时间；之后每分钟一次。
    const kick = window.setTimeout(tick, 1500);
    timer = window.setInterval(tick, TICK_MS);
    return () => {
      window.clearTimeout(kick);
      if (timer !== null) window.clearInterval(timer);
    };
  }, [options.enabled]);
}
