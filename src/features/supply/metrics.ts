import { lineAmount } from '../procurement/amounts';
import type { Book } from './records';
import { money, round, shift } from '../procurement/model';
import { by, sum, daysBetween } from './planning';
import { performanceRate, sign, tracking } from './business';
import { skuKey, orderKey, type Entry } from './catalog';
export type Scope = { month: string; org: string; currency: string };
export const sameScope = (q: Scope, r: { org: string; currency: string }) =>
  r.org === q.org && r.currency === q.currency;
const dateFilter = (
  q: Scope,
  r: { org: string; currency: string; date: string },
) => sameScope(q, r) && r.date.startsWith(q.month);
export const prior = (q: Scope) => ({
  ...q,
  month: shift(q.month + '-01', -1).slice(0, 7),
});
const active = (p: Entry<'orders'>) => !['未审核', '已取消'].includes(p.status);
const po = (b: Book, q: Scope) =>
  b.data.orders.filter((t) => dateFilter(q, t) && active(t));
type Proof = {
  id: string;
  ref: string;
  line: string;
  item: string;
  qty: number;
  unit: string;
  price: number;
  amount: number;
  origin: string;
  at: string;
  date: string;
};
export const statuses = [
  '已核实',
  '已读取',
  '待核实',
  '数据不完整',
  '数据异常',
  '无业务数据',
] as const;
export function metrics(b: Book, q: Scope) {
  const orders = po(b, q),
    docs = b.data.ledger.filter((t) => dateFilter(q, t));
  const result: {
    name: string;
    source: string;
    formula: string;
    fields: string;
    proof: Proof[];
    amount?: number;
    status: (typeof statuses)[number];
    verification?: Entry<'standards'>;
    reason: string;
  }[] = [];
  const add = (
    name: string,
    source: string,
    fields: string,
    formula: string,
    proof: Proof[],
    reason = '',
  ) => {
    const verification = b.data.standards.find(
      (t) => sameScope(q, t) && t.month === q.month && t.metric === name,
    );
    const cents = proof.reduce(
      (total, v) => total + Math.round(v.amount * 100),
      0,
    );
    if (
      !Number.isSafeInteger(cents) ||
      proof.some((v) => !Number.isSafeInteger(Math.round(v.amount * 100)))
    )
      reason = '金额超出可按分核对的范围，请拆分业务范围';
    const amount = proof.length && !reason ? cents / 100 : undefined;
    const status = reason
      ? '数据不完整'
      : !proof.length
        ? verification?.amount === 0
          ? '无业务数据'
          : '待核实'
        : !verification
          ? '已读取'
          : proof.some(
                (p) => p.at > verification.at || p.date > verification.date,
              )
            ? '待核实'
            : money(verification.amount - amount!) !== 0
              ? '数据异常'
              : '已核实';
    result.push({
      name,
      source,
      formula,
      fields,
      proof,
      amount,
      status,
      verification,
      reason,
    });
  };
  const fromPO = (
    list: typeof orders,
    qty: (p: (typeof orders)[number]) => number,
    price: (p: (typeof orders)[number]) => number,
  ) =>
    list.map((p) => ({
      id: p.id,
      ref: p.bill,
      line: p.line,
      item: p.item,
      qty: qty(p),
      unit: p.unit,
      price: price(p),
      amount: lineAmount(qty(p), price(p)),
      origin: p.origin,
      at: p.at,
      date: p.date,
    }));
  const source = '采购执行 · PUR_PurchaseOrder 或导入明细';
  add(
    '采购下单金额',
    source,
    'FQty × FTaxPrice',
    '已审核且未取消，按分录含税单价乘数量，逐行舍入至分',
    fromPO(
      orders,
      (t) => t.qty,
      (t) => t.price,
    ),
  );
  const absent = orders.filter((v) => v.billAmount == null).length;
  add(
    '原单分录价税合计',
    source,
    'FAllAmount',
    '汇总原单分录价税合计，含折扣或尾差时与数量乘单价分别核对',
    orders
      .filter((t) => t.billAmount != null)
      .map((p) => ({
        id: p.id,
        ref: p.bill,
        line: p.line,
        item: p.item,
        qty: p.qty,
        unit: p.unit,
        price: p.price,
        amount: lineAmount(1, p.billAmount!),
        origin: p.origin,
        at: p.at,
        date: p.date,
      })),
    absent ? absent + ' 行缺原单分录价税合计' : '',
  );
  add(
    '未交采购金额',
    source,
    'FRemainStockINQty × FTaxPrice',
    '本期执行中订单对应未入库数量乘含税单价',
    fromPO(
      orders.filter((t) => t.status === '执行中'),
      (t) => t.pending,
      (t) => t.price,
    ),
  );
  for (const [name, kinds, formula] of [
    ['采购入库金额', ['入库'], '采购入库价税合计'],
    ['净采购入库金额', ['入库', '退货'], '入库扣减退货'],
    ['净开票金额', ['发票', '红票'], '发票扣减红票'],
    ['净应付金额', ['应付', '冲减'], '应付扣减冲减'],
    ['实际付款金额', ['付款', '退款'], '付款扣减退款'],
    [
      '净结算金额',
      ['入库', '退货', '折让', '扣款', '补差增加', '补差减少'],
      '入库减退货、折让和扣款，按方向计入补差',
    ],
  ] as [string, string[], string][]) {
    add(
      name,
      '内部发生明细 · 凭证分录',
      '类型、价税合计、日期',
      formula,
      docs
        .filter((t) => kinds.includes(t.kind))
        .map((t) => ({
          id: t.id,
          ref: t.doc,
          line: t.entry,
          item: t.item,
          qty: t.qty,
          unit: t.unit,
          price: t.price,
          amount: sign(t.kind) * lineAmount(1, t.amount),
          origin: t.origin,
          at: t.at,
          date: t.date,
        })),
    );
  }
  const missing = orders.filter((t) => t.reference == null).length;
  add(
    '预计采购节省',
    source,
    '可比基准价、含税单价、采购数量',
    '同币别同单位的基准差额乘订单数量，不含运费',
    fromPO(
      orders.filter((t) => t.reference != null),
      (t) => t.qty,
      (t) => round(t.reference! - t.price),
    ),
    missing ? missing + ' 行缺可比基准价' : '',
  );
  const actual = docs.filter((t) => ['入库', '退货'].includes(t.kind));
  const map = new Map(
    b.data.orders.filter(active).map((p) => [orderKey(p), p]),
  );
  let gaps = 0;
  const lines = actual.flatMap((t) => {
    const p = map.get(orderKey(t));
    if (
      !p ||
      p.reference == null ||
      skuKey(p) !== skuKey(t) ||
      p.supplier !== t.supplier ||
      p.currency !== t.currency
    ) {
      gaps++;
      return [];
    }
    return [
      {
        id: t.id,
        ref: t.doc,
        line: t.entry,
        item: t.item,
        qty: t.qty,
        unit: t.unit,
        price: p.reference,
        amount: money(
          sign(t.kind) *
            (lineAmount(t.qty, p.reference) - lineAmount(1, t.amount)),
        ),
        origin: t.origin,
        date: t.date,
        at: t.at > p.at ? t.at : p.at,
      },
    ];
  });
  add(
    '实际采购节省',
    '内部发生明细 × 采购执行',
    '订单号、分录、基准价、价税合计',
    '同口径入库基准货款减实际货款，退货冲回，不含运费',
    lines,
    gaps ? gaps + ' 行缺唯一可比原单' : '',
  );
  return result;
}
export function attribute(b: Book, q: Scope) {
  const old = by(po(b, prior(q)), skuKey),
    now = by(po(b, q), skuKey);
  return [...new Set([...old.keys(), ...now.keys()])].map((key) => {
    const a = old.get(key) ?? [],
      d = now.get(key) ?? [],
      t = d[0] || a[0];
    const volume = (l: typeof a) => sum(l, (t) => t.qty);
    const value = (l: typeof a) =>
      money(sum(l, (t) => lineAmount(t.qty, t.price)));
    const from = value(a),
      to = value(d),
      delta = money(to - from);
    const prev = volume(a),
      qty = volume(d),
      base = prev ? from / prev : 0;
    const priceBySupplier = new Map(
      [...by(a, (v) => v.supplier)].map(([supplier, rows]) => [
        supplier,
        value(rows) / volume(rows),
      ]),
    );
    const quantity = prev && qty ? money((qty - prev) * base) : 0;
    // 新供方没有同期对比价，差额归入供方结构。
    const price =
      prev && qty
        ? money(
            sum(d, (v) => {
              const price = priceBySupplier.get(v.supplier);
              return price != null ? (v.price - price) * v.qty : 0;
            }),
          )
        : 0;
    const added = prev ? 0 : to,
      removed = qty ? 0 : -from;
    const mix = money(delta - quantity - price - added - removed);
    return {
      item: t.item,
      spec: t.spec,
      unit: t.unit,
      from,
      to,
      delta,
      quantity,
      price,
      mix,
      added,
      removed,
      a,
      d,
    };
  });
}
export function balanceImpact(b: Book, q: Scope) {
  const p = prior(q);
  return [
    ...by(
      b.data.balances.filter(
        (v) => sameScope(q, v) && [p.month, q.month].includes(v.month),
      ),
      (t) => JSON.stringify([t.category, t.subject, t.unit]),
    ).values(),
  ].map((g) => {
    const a = g.find((t) => t.month === p.month),
      d = g.find((t) => t.month === q.month),
      v = a || d!;
    return {
      category: v.category,
      subject: v.subject,
      unit: v.unit,
      a,
      d,
      qty: a && d ? round(d.qty - a.qty) : undefined,
      amount: a && d ? money(d.amount - a.amount) : undefined,
    };
  });
}
export function buyers(b: Book, q: Scope, day: string) {
  const targets = new Map(
    b.data.targets
      .filter((v) => v.month === q.month && v.currency === q.currency)
      .map((v) => [v.buyer, v]),
  );
  const cases = by(
    b.data.remedy.filter((v) => v.due.startsWith(q.month)),
    (v) => v.assignee,
  );
  const groups = by(
    tracking(b, day).filter((t) => t.eligible && dateFilter(q, t.v)),
    (r) => r.v.buyer,
  );
  return [...groups].map(([buyer, list]) => {
    const target = targets.get(buyer);
    const amount = money(sum(list, (t) => lineAmount(t.v.qty, t.v.price)));
    const saving = list.every((t) => t.v.reference != null)
      ? money(
          sum(list, (t) =>
            lineAmount(t.v.qty, round(t.v.reference! - t.v.price)),
          ),
        )
      : undefined;
    const timeliness = performanceRate(list, (t) => t.original);
    const tasks = cases.get(buyer) ?? [];
    return {
      buyer,
      lines: list.length,
      amount,
      saving,
      timeliness,
      late: list.filter((t) => t.risk).length,
      completed: performanceRate(tasks, (v) => v.state === '已完成'),
      target,
      ratio: target?.budget ? money((amount * 100) / target.budget) : undefined,
    };
  });
}
export function answer(b: Book, q: Scope, question: string, day: string) {
  const rows = metrics(b, q);
  const keywords = [
    ['节省', '实际采购节省'],
    ['未交', '未交采购金额'],
    ['开票', '净开票金额'],
    ['入库', '净采购入库金额'],
    ['应付', '净应付金额'],
    ['付款', '实际付款金额'],
    ['采购', '采购下单金额'],
  ] as const;
  if (/谁|采购员/.test(question)) {
    const list = buyers(b, q, day).sort((a, b) => b.amount - a.amount);
    return {
      title: '按采购员汇总本期有效订单含税金额',
      text:
        list
          .slice(0, 10)
          .map((v) => v.buyer + ' ' + v.amount + ' ' + q.currency)
          .join('、') || '无样本',
      metric: rows[0],
    };
  }
  if (/延期|逾期/.test(question)) {
    const due = po(b, q).filter(
      (v) => v.status === '执行中' && v.pending && daysBetween(day, v.due) > 0,
    );
    return {
      title: '按原交期检查本期订单未入库量',
      text: due.length
        ? '逾期 ' +
          due.length +
          ' 行 · ' +
          due
            .slice(0, 20)
            .map((t) => t.bill + '/' + t.line)
            .join('、')
        : '没有命中逾期的执行中分录',
    };
  }
  if (/原因|为什么|归因/.test(question)) {
    const list = attribute(b, q).sort(
      (a, b) => Math.abs(b.delta) - Math.abs(a.delta),
    );
    return {
      title: '与上月相比，采购额变化最大的物料',
      text:
        list
          .slice(0, 5)
          .map(
            (v) =>
              v.item +
              ' ' +
              v.delta +
              ' ' +
              q.currency +
              '（量 ' +
              v.quantity +
              '，价 ' +
              v.price +
              '，供方结构 ' +
              v.mix +
              '，增减项 ' +
              money(v.added + v.removed) +
              '）',
          )
          .join('、') || '未取得可比记录',
    };
  }
  const metric =
    rows.find((v) => question.includes(v.name)) ??
    rows.find(
      (v) => v.name === keywords.find(([w]) => question.includes(w))?.[1],
    );
  if (!metric)
    return {
      title: '问题超出当前指标范围',
      text: '请询问采购、节省、入库、开票、应付、付款、采购员或延期。',
    };
  return {
    title: metric.name + ' · ' + metric.status,
    text:
      (metric.amount == null
        ? metric.reason || '当前资料没有命中明细'
        : metric.amount + ' ' + q.currency) +
      '。' +
      metric.formula +
      '，来源 ' +
      metric.source +
      '，共 ' +
      metric.proof.length +
      ' 行。',
    metric,
  };
}
export function landedCost(
  qty: number,
  price: number,
  tax: number,
  included: boolean,
  freight: number,
  packing: number,
  rebate: number,
  loss: number,
) {
  if (
    [qty, price, tax, freight, packing, rebate, loss].some(
      (v) => !Number.isFinite(v) || v < 0 || v > 1e10,
    ) ||
    !qty ||
    !price ||
    tax > 100 ||
    loss >= 100
  )
    return;
  const gross = lineAmount(
      qty,
      included ? price : round(price * (1 + tax / 100)),
    ),
    net = included ? money(gross / (1 + tax / 100)) : lineAmount(qty, price);
  const landed = money(gross + freight + packing - rebate),
    usable = round(qty * (1 - loss / 100));
  if (
    landed < 0 ||
    usable <= 0 ||
    !Number.isSafeInteger(Math.round(landed * 100))
  )
    return;
  return {
    net,
    tax: money(gross - net),
    gross,
    landed,
    usable,
    cost: round(landed / usable),
  };
}
