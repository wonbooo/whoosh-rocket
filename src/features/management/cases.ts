import { iso, move } from '../insights/dates';
import type { Office, Ticket } from '../office/book';
import type { Alarm, CalendarEvent } from '../office/inbox';
import { issueSchema, type Case, type CaseEvent, type Origin } from './records';

export const lastEvent = (c: Case) => c.events[c.events.length - 1];
export const overDue = (c: Case, today: string) =>
  lastEvent(c).state !== '已关闭' && lastEvent(c).due < today;
export function alarmOrigin(a: Alarm): Origin {
  return {
    type: '预警',
    key: a.id,
    title: (a.kind + ' · ' + a.title).slice(0, 800),
    evidence: a.detail.slice(0, 990),
    source: a.source,
    day: a.day,
    fingerprint: a.fingerprint.slice(0, 2048),
  };
}
export function ticketOrigin(t: Ticket): Origin {
  return {
    type: '跟单',
    key: t.id,
    title: t.title,
    bill: t.bill,
    entry: t.entry,
    vendor: t.vendor,
    org: t.org,
    day: t.due,
    evidence: t.logs.at(-1)?.body || t.status,
  };
}
type Assignment = {
  owner: string;
  due: string;
  note: string;
  actor: string;
  promise?: string;
};
function checkAssignment(a: Assignment) {
  if (!a.owner.trim() || !a.actor.trim())
    throw new Error('请填写负责人和经办人');
  if (iso(a.due) !== a.due || (a.promise && iso(a.promise) !== a.promise))
    throw new Error('请核对截止日或承诺日期');
}
export function sameIssue(a: Origin, b: Origin) {
  return a.type === b.type && a.key === b.key && !!a.demo === !!b.demo;
}
export function makeCase(origin: Origin, a: Assignment): Case {
  checkAssignment(a);
  if (!origin.title.trim() || !origin.key)
    throw new Error('请填写异常标题及来源');
  return issueSchema.parse({
    ...origin,
    id: crypto.randomUUID(),
    events: [
      { ...a, state: '待处理', at: new Date().toISOString(), check: '待核' },
    ],
  });
}
export type Recheck = Pick<CaseEvent, 'check' | 'note' | 'remaining'>;
export function transition(
  c: Case,
  a: Assignment,
  state: CaseEvent['state'],
  proof?: Recheck,
  manual = false,
) {
  checkAssignment(a);
  const prev = lastEvent(c);
  if (prev.state === '已关闭' && state !== '已重开')
    throw new Error('已关闭事项需先重开');
  if (prev.state !== '已关闭' && state === '已重开')
    throw new Error('仅已关闭的异常可以重开');
  if (state === '已关闭') {
    if (prev.state !== '待复核') throw new Error('请先提交复核');
    if (prev.check === '仍有异常')
      throw new Error('回读仍有异常，请先处理后重新复核');
    if (!manual && prev.check !== '已消除')
      throw new Error('尚未取得消除依据，请回读或记录人工复核依据');
    if (!a.note.trim()) throw new Error('请填写复核结论及依据');
  }
  if (!proof && !a.note.trim()) throw new Error('请记录本次处理内容或依据');
  const next: CaseEvent = {
    ...a,
    state,
    at: new Date().toISOString(),
    check: state === '已关闭' ? (manual ? '人工复核' : '已消除') : '待核',
    ...proof,
  };
  return issueSchema.parse({ ...c, events: [...c.events, next] });
}
export function recordEvidence(c: Case, proof: Recheck, actor: string) {
  const last = lastEvent(c);
  if (last.state === '已关闭' && proof.check !== '仍有异常') return c;
  const state =
    last.state === '已关闭'
      ? '已重开'
      : proof.check === '已消除'
        ? '待复核'
        : proof.check === '仍有异常'
          ? '处理中'
          : last.state;
  return transition(
    c,
    {
      actor,
      owner: last.owner,
      due: last.due,
      note: proof.note,
      promise: last.promise,
    },
    state,
    proof,
  );
}
export function saveCase(book: Office, c: Case, prior?: Case) {
  if (c.demo) throw new Error('虚构演练不写入个人记录');
  const list = book.cases ?? [];
  const current = list.find((v) => v.id === c.id);
  if (
    prior &&
    (!current ||
      current.events.length !== prior.events.length ||
      lastEvent(current).at !== lastEvent(prior).at)
  )
    throw new Error('其他操作已更新此记录，请重新打开');
  if (!prior && list.some((x) => sameIssue(x, c)))
    throw new Error('同一来源已有异常，请打开原记录处理或重开');
  book.cases = [c, ...list.filter((x) => x.id !== c.id)];
}
export function applyAlarms(book: Office, alerts: Alarm[], today: string) {
  const plan = book.autoCase;
  if (!plan) return 0;
  let changed = 0;
  const saved = new Map(
    book.cases?.filter((c) => c.type === '预警').map((c) => [c.key, c]),
  );
  for (const a of alerts) {
    if (
      !plan.kinds.includes(a.kind) ||
      a.id.startsWith('case-') ||
      a.source === 'task'
    )
      continue;
    const old = saved.get(a.id);
    const origin = alarmOrigin(a);
    if (old) {
      if (old.fingerprint === origin.fingerprint) continue;
      const next = recordEvidence(
        old,
        { check: '仍有异常', note: '预警已变化 · ' + a.detail.slice(0, 950) },
        '预警扫描',
      );
      next.fingerprint = origin.fingerprint;
      saveCase(book, next, old);
      saved.set(a.id, next);
    } else {
      if (
        book.alarms[a.id]?.fingerprint === a.fingerprint &&
        ['忽略', '完成'].includes(book.alarms[a.id].state)
      )
        continue;
      const c = makeCase(origin, {
        owner: plan.owner,
        actor: '预警扫描',
        due: move(today, plan.days),
        note: '由已启用的预警分派规则创建',
      });
      saveCase(book, c);
      saved.set(c.key, c);
    }
    changed++;
  }
  return changed;
}
export function caseEvents(cases: Case[], today: string) {
  const cal: CalendarEvent[] = [],
    list: Alarm[] = [];
  for (const c of cases) {
    const current = lastEvent(c);
    if (c.demo || current.state === '已关闭') continue;
    const event = {
      id: 'case-' + c.id,
      kind: '异常到期',
      link: '/work/cases?case=' + encodeURIComponent(c.id),
      title: c.title,
      day: current.due,
    };
    cal.push(event);
    if (current.due <= today)
      list.push({
        ...event,
        source: 'task',
        detail: current.owner + ' · ' + current.state,
        fingerprint: current.at,
      });
  }
  return { cal, list };
}
export function caseSheets(items: Case[]) {
  return [
    {
      name: '异常清单',
      rows: [
        [
          '编号',
          '类型',
          '事项',
          '来源单号',
          '原始依据',
          '负责人',
          '截止日期',
          '状态',
          '最近复核',
        ],
        ...items.map((c) => {
          const l = lastEvent(c);
          return [
            c.id,
            c.type,
            c.title,
            c.bill,
            c.evidence,
            l.owner,
            l.due,
            l.state,
            l.check,
          ];
        }),
      ],
    },
    {
      name: '处理记录',
      rows: [
        [
          '编号',
          '时间',
          '经办人',
          '负责人',
          '截止日',
          '承诺日',
          '状态',
          '复核',
          '剩余',
          '处理记录',
        ],
        ...items.flatMap((c) =>
          c.events.map((e) => [
            c.id,
            e.at,
            e.actor,
            e.owner,
            e.due,
            e.promise,
            e.state,
            e.check,
            e.remaining,
            e.note,
          ]),
        ),
      ],
    },
  ];
}
