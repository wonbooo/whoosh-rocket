import { businessDay } from '@/lib/businessDate';
import { move } from '../insights/dates';
import {
  fmt,
  group,
  itemLabel,
  key,
  supplierKey,
  vendorLabel,
  type Line,
} from '../insights/lines';
import { type Office, type Ticket } from './book';
export const nextContact = (t: Ticket) => t.next || t.promise || t.due;
export function dueTicket(t: Ticket, today: string) {
  const day = nextContact(t);
  return t.status !== '已完成' && !!day && day <= today;
}
export function drafts(rows: Line[], kind = '到货') {
  const out = [] as {
    id: string;
    title: string;
    message: string;
    rows: Line[];
  }[];
  for (const [id, lines] of group(rows, supplierKey)) {
    const party = lines[0];
    const title = vendorLabel(party);
    const text = lines
      .map((r) =>
        [
          r.due,
          r.bill,
          itemLabel(r),
          (kind === '完工' ? '未入库 ' : '剩余 ') +
            fmt(r.balance, 8) +
            ' ' +
            (r.unit ?? ''),
        ]
          .filter(Boolean)
          .join('　'),
      )
      .join('\n');
    out.push({
      id,
      title,
      rows: lines,
      message:
        (party.vendorName ?? party.vendor ?? '') +
        '，您好！请确认以下物料的' +
        kind +
        '安排。\n' +
        text +
        '\n请回复预计' +
        kind +
        '时间。如需分批，请注明每批数量和时间。谢谢！',
    });
  }
  return out;
}
export function ticketOf(r: Line, at = new Date()): Ticket {
  if (!r.vendor || !r.due || !r.entry || !r.org)
    throw new Error('缺少订单关联信息，无法建立跟单');
  const now = at.toISOString();
  return {
    id: key(r.org, r.fid, r.entry),
    title: r.bill + ' · ' + itemLabel(r),
    vendor: vendorLabel(r),
    bill: r.bill,
    entry: r.entry,
    item: r.item ?? '',
    org: r.org,
    due: r.due,
    promise: '',
    next: move(businessDay(at), 1),
    status: '待联系',
    logs: [],
    created: now,
    updated: now,
  };
}
export function addTickets(book: Office, lines: Line[]) {
  const ids = new Set(book.tickets.map((t) => t.id)),
    added: Ticket[] = [];
  for (const r of lines) {
    const ticket = ticketOf(r);
    if (ids.has(ticket.id)) continue;
    added.push(ticket);
    ids.add(ticket.id);
  }
  book.tickets.unshift(...added);
  return added.length;
}
export function changes(t: Ticket) {
  let d = t.due,
    n = 0;
  for (const log of t.logs)
    if (log.promise && d !== log.promise) {
      n++;
      d = log.promise;
    }
  return n;
}
