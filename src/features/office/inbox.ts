import { create } from 'zustand';
import { applyAlarms } from '../management/cases';
import { businessDay } from '@/lib/businessDate';
import { connectionKey, useKingdeeStore } from '@/store/useKingdeeStore';
import { isTauriRuntime } from '@/apis/kingdee/transport';
import {
  type DataSet,
  type Line,
  fmt,
  key,
  dimensionKey,
  group,
  itemLabel,
  vendorLabel,
  bills,
  pairKey,
  supplierKey,
  sum,
} from '../insights/lines';
import { priceGroups, rate, thresholdMet } from '../insights/stats';
import { catalog, defaultSettings, type Subject } from '../insights/registry';
import { move } from '../insights/dates';
import {
  type Office,
  type Ticket,
  useOffice,
  updateOffice,
  message,
} from './book';
import { nextContact } from './follow';
export type Alarm = {
  id: string;
  source: Subject | 'task';
  kind: string;
  title: string;
  detail: string;
  day: string;
  link: string;
  fingerprint: string;
};
export type CalendarEvent = {
  id: string;
  day: string;
  title: string;
  kind: string;
  link: string;
};
export interface Inbox {
  at?: number;
  busy: boolean;
  errors: string[];
  alerts: Alarm[];
  calendar: CalendarEvent[];
  localOnly: boolean;
  notice: string;
}
const initial = (): Inbox => ({
  busy: false,
  errors: [],
  alerts: [],
  calendar: [],
  localOnly: false,
  notice: '',
});
export const useInbox = create<Inbox>(() => initial());
export function marks(a: Alarm, book: Office, now = Date.now()) {
  const v = book.alarms[a.id];
  if (
    !v ||
    v.fingerprint !== a.fingerprint ||
    (v.state === '稍后' && Date.parse(v.until) <= now)
  )
    return '新提醒';
  return v.state;
}
export function taskEvents(tickets: Ticket[], today: string) {
  const cal: CalendarEvent[] = [],
    list: Alarm[] = [];
  for (const t of tickets) {
    if (t.status === '已完成') continue;
    const event = {
      id: 'task-' + t.id,
      day: nextContact(t),
      title: t.title,
      kind: t.bill ? '采购跟单' : '个人待办',
      link: t.bill ? '/work/follow' : '/work/todos',
    };
    if (!event.day) continue;
    cal.push(event);
    if (event.day <= today)
      list.push({
        ...event,
        source: 'task',
        detail: t.vendor || t.logs.at(-1)?.body || '',
        fingerprint: t.updated,
      });
  }
  return { cal, list };
}
export function evaluate(data: DataSet, p: Office['prefs'], today: string) {
  const alerts: Alarm[] = [],
    calendar: CalendarEvent[] = [];
  const { id, rows } = data;
  const target = (d: string) =>
    '/work/insight/' +
    id +
    (catalog[id].cadence === 'future'
      ? '?due=' + encodeURIComponent(d)
      : '?alerts=1');
  function add(
    r: Line,
    kind: string,
    title: string,
    detail: string,
    day: string,
    token = r.id,
    link = target(day),
  ) {
    alerts.push({
      id: key(id, kind, token),
      source: id,
      kind,
      title,
      detail,
      day,
      link,
      fingerprint: key(day, detail),
    });
  }
  if (id === 'spend') {
    for (const [segment, lines] of group(rows, (r) => dimensionKey(id, r))) {
      const total = sum(lines, (r) => r.amount!);
      if (total <= 0) continue;
      for (const [vendor, list] of group(lines, supplierKey)) {
        const share = (100 * sum(list, (r) => r.amount!)) / total;
        if (thresholdMet(share, p.concentration))
          add(
            list[0],
            '采购集中度',
            vendorLabel(list[0]),
            '近半年占比 ' + fmt(share, 1) + '% · ' + list[0].currency,
            today,
            key(segment, vendor),
          );
      }
    }
  } else if (id === 'prices') {
    for (const list of group(rows, (r) => dimensionKey(id, r)).values()) {
      const x = priceGroups(list);
      for (const c of x.changes)
        if (thresholdMet(c.value, p.price))
          add(
            c.rows[0],
            '同品涨价',
            c.label,
            fmt(c.value, 1) + '% · ' + c.detail,
            x.month + '-01',
            key(pairKey(c.rows[0]), list[0].currency, x.month),
          );
    }
  } else if (id === 'quality' || id === 'returns') {
    for (const [pair, g] of group(rows, pairKey)) {
      const r = g[0],
        title = vendorLabel(r) + ' · ' + itemLabel(r),
        day = g.reduce((s, v) => (v.date > s ? v.date : s), '');
      const count = bills(g);
      if (id === 'returns' && count >= p.repeats)
        add(r, '退料复发', title, count + ' 张不同退料单', day, pair);
      if (id === 'quality') {
        const n = rate(g);
        if (n != null && !thresholdMet(n, p.quality))
          add(
            r,
            '质量低于目标',
            title,
            '合格率 ' + fmt(n, 1) + '% · 目标 ' + p.quality + '%',
            day,
            pair,
          );
      }
    }
  } else
    for (const r of rows) {
      const title = [r.bill, vendorLabel(r), r.item && itemLabel(r)]
        .filter(Boolean)
        .join(' · ');
      const qty = fmt(r.balance, 6) + ' ' + (r.unit ?? '');
      if (id === 'subcontract' && r.stage === '完工') continue;
      if (
        id === 'expiry' ||
        id === 'packages' ||
        id === 'requests' ||
        id === 'receivable'
      ) {
        const due = r.due!;
        const kind = {
          expiry: '库存效期',
          packages: '包材入库',
          requests: '采购转单',
          receivable: '应收到期',
        }[id];
        const heading =
          id === 'expiry'
            ? [r.warehouse, itemLabel(r), r.lot].filter(Boolean).join(' · ')
            : title;
        const detail =
          id === 'expiry'
            ? '账面 ' + fmt(r.qty, 6) + ' ' + r.unit
            : id === 'receivable'
              ? fmt(r.amount, 2) + ' ' + r.currency
              : qty;
        calendar.push({
          id: r.id,
          day: due,
          title: heading,
          kind,
          link: target(due),
        });
        if (due <= move(today, p.days))
          add(
            r,
            kind +
              (due < today ? (id === 'expiry' ? '已过期' : '已逾期') : '提醒'),
            heading,
            detail,
            due,
          );
        continue;
      }
      if (id === 'receipts' && (r.duration ?? 0) >= 7) {
        add(r, '收料滞留满七天', title, '实收减入库 ' + qty, r.date);
        continue;
      }
      if (
        id === 'feeding' &&
        (r.picking === '超额领料' ||
          (r.picking !== '全部领料' && r.due! <= move(today, p.days)))
      ) {
        add(
          r,
          '委外' + (r.picking ?? '领料待核对'),
          title,
          '计划完工 ' + r.due,
          r.due!,
        );
        continue;
      }
      if (
        id === 'arrivals' ||
        id === 'subcontract' ||
        id === 'sales' ||
        id === 'payable'
      ) {
        const due = r.due!;
        if (id === 'sales' || id === 'payable') {
          const kind = id === 'sales' ? '销售交付' : '应付到期';
          calendar.push({ id: r.id, day: due, title, kind, link: target(due) });
          if (due <= move(today, p.days))
            add(
              r,
              kind + (due < today ? '已逾期' : '提醒'),
              title,
              id === 'sales' ? qty : fmt(r.amount, 2) + ' ' + r.currency,
              due,
            );
          continue;
        }
        calendar.push({
          id: r.id,
          day: due,
          title,
          kind: id === 'arrivals' ? '计划到货' : '委外完工',
          link: target(due),
        });
        if (due < move(today, -p.grace))
          add(
            r,
            id === 'arrivals' ? '交期逾期' : '委外逾期',
            title,
            (id === 'subcontract' ? '未入库 ' : '剩余 ') + qty,
            due,
          );
        else if (due <= move(today, p.days))
          add(
            r,
            id === 'arrivals' ? '交期临近' : '委外将到期',
            title,
            (id === 'subcontract' ? '未入库 ' : '剩余 ') + qty,
            due,
          );
      } else if (
        id === 'stock' &&
        r.balance! > 0 &&
        r.status !== '可用量待核对' &&
        !r.status?.startsWith('试算')
      )
        add(
          r,
          '低库存',
          r.warehouse + ' · ' + itemLabel(r),
          '缺口 ' + qty,
          today,
        );
      else if (
        id === 'claims' &&
        r.status === '未结' &&
        r.due &&
        r.due <= move(today, -p.claimsDays)
      )
        add(r, '客诉未结', title, r.category ?? '', r.due, r.id, '/aftersale');
      else if (
        id === 'batches' &&
        (r.status === '待核实' || r.status === '失败')
      )
        add(
          r,
          '批次' + r.status,
          title,
          r.stage ?? '',
          r.date,
          r.id,
          '/batches/' + encodeURIComponent(r.fid),
        );
    }
  return { alerts, calendar };
}
let current: AbortController | undefined;
useKingdeeStore.subscribe((s, prev) => {
  if (connectionKey(prev) !== connectionKey(s)) {
    current?.abort();
    current = undefined;
    useInbox.setState(initial(), true);
  }
});
export async function refreshInbox(localOnly = false) {
  const { ready, book } = useOffice.getState();
  if (!ready || !useKingdeeStore.getState().sessionId || current) return;
  const ctl = new AbortController();
  current = ctl;
  const today = businessDay(),
    next = initial();
  next.localOnly = localOnly;
  useInbox.setState({ busy: true });
  const targets: Subject[] = localOnly
    ? ['batches', 'claims']
    : [
        'batches',
        'claims',
        'arrivals',
        'prices',
        'spend',
        'returns',
        'quality',
        'stock',
        'subcontract',
        'sales',
        'payable',
        'packages',
        'requests',
        'receipts',
        'expiry',
        'receivable',
        'feeding',
      ];
  try {
    const { readData } = await import('../insights/read');
    for (const id of targets) {
      if (ctl.signal.aborted) return;
      try {
        const o = defaultSettings(id);
        if (catalog[id].cadence === 'future') {
          o.days = 90;
          o.basis = 'all';
        }
        if (id === 'batches') o.period = 'year';
        const data = await readData(o, ctl.signal, { today });
        if (ctl.signal.aborted) return;
        const batch = evaluate(data, book.prefs, today);
        for (const a of batch.alerts) next.alerts.push(a);
        for (const c of batch.calendar) next.calendar.push(c);
        if (
          id === 'claims' &&
          data.rows.some((r) => !r.due && r.status === '未结')
        )
          next.errors.push('部分未结客诉缺登记日，未推算超期');
        if (
          id === 'stock' &&
          data.notes.length &&
          data.rows.some((r) => r.threshold == null)
        )
          next.errors.push('部分库存缺少有效安全量，未判断缺口');
        if (
          id === 'stock' &&
          data.rows.some((r) => r.status === '可用量待核对')
        )
          next.errors.push('部分库存可用量待核对，未作低库存报警');
      } catch (e) {
        if (!ctl.signal.aborted)
          next.errors.push(catalog[id].name + ' · ' + message(e));
      }
    }
    if (!ctl.signal.aborted) {
      if (!localOnly && book.autoCase && next.alerts.length) {
        try {
          await updateOffice((d) => {
            applyAlarms(d, next.alerts, today);
          });
        } catch {
          next.errors.push('自动分派未完成，请在异常处理中心检查本机记录。');
        }
      }
      if (ctl.signal.aborted) return;
      next.at = Date.now();
      useInbox.setState(next, true);
    }
  } catch (e) {
    if (!ctl.signal.aborted)
      useInbox.setState({ busy: false, notice: message(e) });
  } finally {
    if (current === ctl) current = undefined;
  }
}
export function stopInbox() {
  current?.abort();
  current = undefined;
  useInbox.setState({ busy: false });
}
let notifying = false;
export async function notifyAlerts(alerts: Alarm[]) {
  const { book } = useOffice.getState();
  const { desktop, pet, speech } = book.prefs;
  if (notifying || (!desktop && !pet) || !alerts.length) return;
  const fresh = alerts.filter(
    (a) =>
      marks(a, book) === '新提醒' &&
      (!book.alarms[a.id]?.notified ||
        book.alarms[a.id].fingerprint !== a.fingerprint ||
        book.alarms[a.id].state === '稍后'),
  );
  if (!fresh.length) return;
  const generation = useKingdeeStore.getState().generation;
  notifying = true;
  try {
    const text = '有 ' + fresh.length + ' 条采购工作提醒，请打开预警中心查看。';
    let warning = '';
    if (desktop && isTauriRuntime()) {
      const api = await import('@tauri-apps/plugin-notification');
      if (
        (await api.isPermissionGranted()) ||
        (await api.requestPermission()) === 'granted'
      ) {
        if (useKingdeeStore.getState().generation === generation)
          api.sendNotification({ title: '采购工作台', body: text });
      } else warning = '系统通知未获授权，提醒仍在应用内可见';
    }
    if (
      pet &&
      typeof BroadcastChannel !== 'undefined' &&
      useKingdeeStore.getState().generation === generation
    ) {
      const c = new BroadcastChannel('whoosh-office-count');
      c.postMessage({ count: fresh.length, speech });
      c.close();
    }
    if (generation !== useKingdeeStore.getState().generation) return;
    if (warning) useInbox.setState({ notice: warning });
    await updateOffice((d) => {
      for (const a of fresh) {
        if (marks(a, d) === '新提醒')
          d.alarms[a.id] = {
            state: '新提醒',
            until: '',
            fingerprint: a.fingerprint,
            notified: new Date().toISOString(),
          };
      }
    }, generation);
  } catch (e) {
    if (generation === useKingdeeStore.getState().generation)
      useInbox.setState({ notice: '通知失败 · ' + message(e) });
  } finally {
    notifying = false;
  }
}
export function calendarText(events: CalendarEvent[], now = new Date()) {
  const escape = (s: string) =>
    s
      .replace(/\\/g, '\\\\')
      .replace(/\r\n|\r|\n/g, '\\n')
      .replace(/[,;]/g, (c) => '\\' + c);
  const fold = (line: string) => {
    let out = '',
      bytes = 0;
    const encoder = new TextEncoder();
    for (const char of line) {
      const size = encoder.encode(char).length;
      if (bytes + size > 75) {
        out += '\r\n ';
        bytes = 1;
      }
      out += char;
      bytes += size;
    }
    return out;
  };
  const stamp = now.toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Whoosh Rocket//Office//ZH',
    'CALSCALE:GREGORIAN',
    ...events.flatMap((e) => [
      'BEGIN:VEVENT',
      'UID:' + encodeURIComponent(e.id) + '@whoosh.local',
      'DTSTAMP:' + stamp,
      'DTSTART;VALUE=DATE:' + e.day.replaceAll('-', ''),
      'DTEND;VALUE=DATE:' + move(e.day, 1).replaceAll('-', ''),
      'SUMMARY:' + escape(e.kind + ' · ' + e.title),
      'END:VEVENT',
    ]),
    'END:VCALENDAR',
    '',
  ]
    .map(fold)
    .join('\r\n');
}
