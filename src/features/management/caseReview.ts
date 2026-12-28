import { queryGuard } from '@/apis/kingdee/pagination';
import { useKingdeeStore } from '@/store/useKingdeeStore';
import { useOffice } from '../office/book';
import type { Case } from './records';
import type { Recheck } from './cases';
import { sceneById } from '../scenarios/registry';
import { dated } from '../scenarios/settings';
import { catalog, defaultSettings, insightId } from '../insights/registry';
import { evaluate } from '../office/inbox';

export async function recheck(
  c: Case,
  today: string,
  signal: AbortSignal,
  progress: (v: string) => void,
): Promise<Recheck> {
  const state = useKingdeeStore.getState(),
    guard = queryGuard(signal);
  const book = useOffice.getState().book;
  const unknown = (note: string): Recheck => ({ check: '无法确认', note });
  if (
    c.demo ||
    !state.sessionId ||
    !state.orgId ||
    (c.org && c.org !== String(state.orgId))
  )
    return unknown('未连接对应组织或来自虚构示例，不能自动核销。');
  if (c.type === '跟单' || (c.type === '预警' && c.source === 'task')) {
    const ticket = book.tickets.find(
      (t) => t.id === (c.type === '预警' ? c.key.slice(5) : c.key),
    );
    if (!ticket) return unknown('待办来源未找到，需人工复核。');
    if (!ticket.bill) {
      const open = ticket.status !== '已完成';
      return {
        check: open ? '仍有异常' : '已消除',
        note: '个人待办 · ' + ticket.status,
      };
    }
    if (ticket.org !== String(state.orgId))
      return unknown('原单与当前组织不一致。');
    const { readReceiptBalances } = await import('../office/receipts');
    guard();
    const values = await readReceiptBalances(
      [{ ...ticket, status: '待联系' }],
      signal,
    );
    guard();
    const remaining = values.get(ticket.id);
    if (remaining == null)
      return unknown(
        '未读取到有效订单分录，原单可能已关闭、作废或不在权限范围。',
      );
    return {
      check: remaining === 0 ? '已消除' : '仍有异常',
      remaining,
      note:
        '原单 ' +
        ticket.bill +
        ' / ' +
        ticket.entry +
        '，剩余待收量 ' +
        remaining,
    };
  }
  if (c.type === '场景' && c.scene && c.bill) {
    const scene = sceneById(c.scene);
    if (!scene || (dated(scene) && !c.day))
      return unknown('请在原场景确认日期和来源。');
    const { readScenario } = await import('../scenarios/run');
    guard();
    const data = await readScenario(
      dated(scene)
        ? { id: scene.id, period: 'custom', start: c.day, end: c.day }
        : { id: scene.id },
      signal,
      progress,
      c.bill,
      false,
      true,
    );
    guard();
    const same = data.rows.filter(
      (r) => JSON.stringify([scene.id, r.source, r.key]) === c.key,
    );
    if (same.length !== 1 || !scene.check)
      return unknown('无法确定同一行或场景缺少校验规则。');
    const row = same[0];
    return {
      check: row.attention ? '仍有异常' : '已消除',
      note: scene.name + ' · ' + String(row.values.status),
    };
  }
  if (c.type === '预警') {
    const id = insightId(c.source ?? '');
    if (!id) return unknown('请核对预警来源。');
    const { readData } = await import('../insights/read');
    guard();
    const o = defaultSettings(id);
    if (catalog[id].cadence === 'future') {
      o.days = 90;
      o.basis = 'all';
    }
    if (id === 'batches') o.period = 'year';
    const data = await readData(o, signal, { today, verifyEnd: true });
    guard();
    const event = evaluate(data, book.prefs, today).alerts.find(
      (v) => v.id === c.key,
    );
    return event
      ? { check: '仍有异常', note: event.detail }
      : unknown(
          '同一预警在本次范围内未触发，可能与日期或规则变化有关。请复核原单后确认。',
        );
  }
  if (c.type === '采购勾稽' && c.bill) {
    const { queryMatching } = await import('./matchSources');
    const { matchOrders, issueKey } = await import('./matching');
    guard();
    const d = await queryMatching(c.bill, today, signal, progress);
    guard();
    const r = matchOrders(d, today);
    const f = r.findings.find((x) => issueKey(x) === c.key);
    if (f) return { check: '仍有异常', note: f.issue + ' · ' + f.detail };
    return unknown(
      '按默认容差未再次命中，请核对来源覆盖、单据范围以及最初的容差。',
    );
  }
  return unknown('此项需要再次对照独立证据，请注明复核结果和依据。');
}
