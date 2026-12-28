import type { Book } from './records';
import { skuKey } from './catalog';
import { by } from './planning';

// 订阅、供方风险和采购分配使用同一轮报价。最新轮失效后不能回用旧轮次。
export function activeBids(b: Book, day: string) {
  const rows = b.data.quotes.filter((q) => q.date <= day);
  const groups = by(rows, (v) =>
    JSON.stringify([v.enquiry, v.supplier, skuKey(v), v.currency]),
  );
  return [...groups.values()].flatMap((list) => {
    const last = list.reduce((n, t) => Math.max(n, t.round), 0);
    return list.filter(
      (v) =>
        v.round === last &&
        v.until >= day &&
        v.approved === '已核' &&
        (!v.contract || v.balance != null),
    );
  });
}
