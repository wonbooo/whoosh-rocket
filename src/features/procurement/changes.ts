import { money, round, num, type Field } from './model';
import type { Checked } from './gate';
export type Difference = {
  row: string;
  item: string;
  label: string;
  before: string;
  after: string;
  impact: string;
  field: Field;
};
export function compareChecks(previous: Checked | undefined, current: Checked) {
  const result: Difference[] = [];
  if (!previous || previous.draft.id !== current.draft.id) return result;
  const old = new Map(previous.draft.rows.map((v) => [v.id, v]));
  for (const r of current.draft.rows) {
    const a = previous.check.facts.get(r.id),
      b = current.check.facts.get(r.id);
    const before = old.get(r.id);
    const add = (
      label: string,
      x: number | string | undefined,
      y: number | string | undefined,
      field: Field,
      what: string,
    ) => {
      if (x === y) return;
      result.push({
        row: r.id,
        item: r.material,
        label,
        before: String(x ?? '待核'),
        after: String(y ?? '待核'),
        field,
        impact: what,
      });
    };
    const stock =
      a?.stock?.expected != null && b?.stock?.expected != null
        ? '预计可用变化 ' + round(b.stock.expected - a.stock.expected)
        : '重新确认库存';
    add(
      '可用库存',
      a?.stock?.available,
      b?.stock?.available,
      'warehouse',
      stock,
    );
    add('采购在途', a?.stock?.transit, b?.stock?.transit, 'warehouse', stock);
    add(
      '近 30 天均价',
      a?.prices.m30,
      b?.prices.m30,
      'price',
      '重新检查涨价风险',
    );
    add(
      '最近成交',
      a?.prices.latest,
      b?.prices.latest,
      'price',
      '可比依据变化',
    );
    const oldPrice = a?.choices[0],
      newPrice = b?.choices[0];
    const amount =
      oldPrice &&
      newPrice &&
      oldPrice.basis === newPrice.basis &&
      oldPrice.currency === newPrice.currency &&
      oldPrice.tax === newPrice.tax
        ? money(
            (newPrice.price - oldPrice.price) * (num(r.qty) ?? 0) +
              newPrice.freight -
              oldPrice.freight,
          )
        : undefined;
    add(
      '可选价格依据',
      oldPrice?.ref,
      newPrice?.ref,
      'priceRef',
      '重新匹配价格',
    );
    add(
      '优先价格',
      oldPrice?.price,
      newPrice?.price,
      'price',
      amount == null
        ? '核对价税和有效期'
        : '含运金额变化 ' + amount + ' ' + r.currency,
    );
    add(
      '合同余量',
      a?.choices.find((v) => v.id === before?.offerId)?.capacity,
      b?.choices.find((v) => v.id === r.offerId)?.capacity,
      'qty',
      '重新核对额度',
    );
    add('起订与包装', a?.proposed, b?.proposed, 'qty', '确认取整数量');
    add('本次数量', before?.qty, r.qty, 'qty', '需求变更');
    add('本次单价', before?.price, r.price, 'price', '核对定价依据');
    add(
      '预检问题',
      previous.check.byRow
        .get(r.id)
        ?.map((v) => v.message)
        .join('、') || '无',
      current.check.byRow
        .get(r.id)
        ?.map((v) => v.message)
        .join('、') || '无',
      'material',
      '请复核风险',
    );
    old.delete(r.id);
  }
  for (const r of old.values())
    result.push({
      row: r.id,
      item: r.material,
      label: '移除行',
      before: r.qty,
      after: '已移除',
      field: 'qty',
      impact: '需求已移除',
    });
  return result;
}
