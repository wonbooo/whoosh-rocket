import { useEffect, useState } from 'react';

// This is the only part of the course needed by the homepage. Neither lesson
// answers nor personal identifiers, business records or login details are stored.
export const lessons = [
  {
    id: 'order',
    name: '做第一张采购单',
    task: '部门要 20 个杯子，仓库里已经有一些。还要买多少？',
    steps: ['看库存', '算缺口', '填草稿', '做预检'],
    minutes: 3,
    route: '/orders',
    destination: '下单中心',
  },
  {
    id: 'excel',
    name: '把 Excel 导进来',
    task: '选对工作表，找出数量和编码里的错误。',
    steps: ['选工作表', '检查编码', '修好明细'],
    minutes: 2,
    route: '/orders',
    destination: '下单中心',
  },
  {
    id: 'receipt',
    name: '确认订单发出去了没有',
    task: '点完创建突然断网。先查哪一张单？',
    steps: ['找回执', '看原单', '确认结果'],
    minutes: 2,
    route: '/work/recovery',
    destination: '回执恢复中心',
  },
  {
    id: 'statement',
    name: '和供应商对账',
    task: '对方多算了 10 元，还有一条记录找不到。',
    steps: ['找差异', '算金额', '查漏单'],
    minutes: 2,
    route: '/work/supply/statements',
    destination: '供应商月度对账',
  },
  {
    id: 'chart',
    name: '把采购金额做成图',
    task: '比较三家供应商，看看哪家花费最多。',
    steps: ['选分组', '看金额', '读图表'],
    minutes: 2,
    route: '/work/charts',
    destination: '图表实验室',
  },
  {
    id: 'setup',
    name: '第一次连接公司系统',
    task: '认清账套、组织和只读保护，练习前不用账号。',
    steps: ['认账套', '查组织', '开只读'],
    minutes: 2,
    route: '/work/settings',
    destination: '系统设置',
  },
] as const;
export type Lesson = (typeof lessons)[number];
export type LessonId = Lesson['id'];
export const coursePath = (l: Lesson) => '/work/guide/' + l.id;
export const findLesson = (id?: string) => lessons.find((t) => t.id === id);
export type Progress = {
  steps: Partial<Record<LessonId, number>>;
  recent?: LessonId;
};
export const progressKey = 'whoosh.guide.progress.v1';
const welcomeKey = 'whoosh.hide-welcome.v1';
const changeEvent = 'whoosh-guide-progress';
const fallback = new Map<string, string>();
function get(key: string) {
  if (fallback.has(key)) return fallback.get(key);
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function put(key: string, s: string) {
  try {
    localStorage.setItem(key, s);
    fallback.delete(key);
  } catch {
    fallback.set(key, s);
  }
  if (typeof window !== 'undefined')
    window.dispatchEvent(new Event(changeEvent));
}
export function readProgress(): Progress {
  const steps: Progress['steps'] = {};
  try {
    const raw = JSON.parse(get(progressKey) || 'null');
    for (const l of lessons) {
      const n = raw?.steps?.[l.id];
      if (Number.isInteger(n) && n > 0 && n <= l.steps.length) steps[l.id] = n;
    }
    return { steps, recent: findLesson(raw?.recent)?.id };
  } catch {
    return { steps };
  }
}
export function markStep(l: Lesson, n: number) {
  const current = readProgress();
  const seen = current.steps[l.id] || 0;
  if (!Number.isInteger(n) || n > l.steps.length || n > seen + 1 || n < 0)
    return;
  if (n > seen) current.steps[l.id] = n;
  if ((current.recent === l.id || seen === l.steps.length) && n <= seen) return;
  put(progressKey, JSON.stringify({ ...current, recent: l.id }));
}
export const resetProgress = () =>
  put(progressKey, JSON.stringify({ steps: {} }));
export const hideWelcome = (hide: boolean) => put(welcomeKey, hide ? '1' : '0');
export const finished = (p: Progress, l: Lesson) =>
  (p.steps[l.id] || 0) === l.steps.length;
export function nextLesson(p: Progress) {
  const recent = findLesson(p.recent);
  if (recent && !finished(p, recent)) return recent;
  return lessons.find((l) => !finished(p, l));
}
const snapshot = () => ({
  progress: readProgress(),
  hidden: get(welcomeKey) === '1',
  temporary: fallback.has(progressKey),
});
export function useCourse() {
  const [value, set] = useState(snapshot);
  useEffect(() => {
    const sync = () => set(snapshot());
    const storage = (e: StorageEvent) => {
      if (!e.key || e.key === welcomeKey || e.key === progressKey) sync();
    };
    window.addEventListener('storage', storage);
    window.addEventListener(changeEvent, sync);
    sync();
    return () => {
      window.removeEventListener('storage', storage);
      window.removeEventListener(changeEvent, sync);
    };
  }, []);
  return {
    ...value,
    current: nextLesson(value.progress),
    count: lessons.filter((l) => finished(value.progress, l)).length,
  };
}
