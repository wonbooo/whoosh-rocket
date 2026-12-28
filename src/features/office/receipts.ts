import { kingdeeApi } from '@/apis/kingdee/api';
import { completeQuery, queryGuard } from '@/apis/kingdee/pagination';
import { group, key, numberValue } from '../insights/lines';
import { checkProfile } from '../insights/read';
import { safeKey } from '../insights/sources';
import type { Ticket } from './book';

// 回读当前余额只给出提示。关闭、撤销或已失去权限的单据不得自动完成跟单。
export async function verifyReceipts(tickets: Ticket[], signal: AbortSignal) {
  const all = await readReceiptBalances(tickets, signal);
  return new Set([...all].filter(([, n]) => n === 0).map(([id]) => id));
}
export async function readReceiptBalances(
  tickets: Ticket[],
  signal: AbortSignal,
) {
  const check = queryGuard(signal);
  const found = new Map<string, number>(),
    active = tickets.filter((t) => t.status !== '已完成' && t.bill);
  if (!active.length) return found;
  const profile = await checkProfile('arrivals', signal);
  check();
  if (!profile) throw new Error('缺少采购订单表单');
  const { entry, org, balance, bill, item, fid, approved, cancel } =
    profile.fields;
  const fields = [fid, entry, balance, bill, item, org];
  if (
    !entry ||
    !org ||
    !balance ||
    !bill ||
    !item ||
    !fid ||
    !approved ||
    !cancel ||
    ![...fields, approved, cancel].every((k) => k && safeKey(k)) ||
    new Set(fields).size !== fields.length
  )
    throw new Error('请先核对采购订单字段');
  for (const [orgId, lines] of group(active, (t) => t.org)) {
    if (
      !/^[1-9]\d*$/.test(orgId) ||
      lines.some((t) => !/^[1-9]\d*$/.test(t.entry))
    )
      throw new Error('来源分录或组织内码无效');
    for (let i = 0; i < lines.length; i += 200) {
      check();
      const chunk = lines.slice(i, i + 200);
      const match = new Map(chunk.map((t) => [t.id, t]));
      const filter =
        org +
        ' = ' +
        orgId +
        ' AND ' +
        entry +
        ' IN (' +
        chunk.map((t) => t.entry).join(',') +
        ') AND ' +
        approved +
        " = 'C' AND " +
        cancel +
        " = 'A'";
      const rows = await completeQuery(
        (q) => kingdeeApi.queryBill(q),
        profile.p.form,
        filter,
        fields.join(','),
        signal,
        true,
      );
      check();
      const seen = new Set<string>();
      for (const row of rows) {
        if (
          !Array.isArray(row) ||
          row.length !== fields.length ||
          String(row[5]) !== orgId
        )
          throw new Error('原单组织或返回字段与预期不符');
        const id = key(orgId, String(row[0]), String(row[1]));
        if (seen.has(id)) throw new Error('原单分录重复，无法确认余额');
        seen.add(id);
        const t = match.get(id);
        if (t && String(row[3]) === t.bill && String(row[4]) === t.item) {
          const n = numberValue(row[2]);
          if (n != null && n >= 0) found.set(t.id, n);
        }
      }
    }
  }
  return found;
}
