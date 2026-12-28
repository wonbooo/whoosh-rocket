import { stockConstraint } from '../insights/controls';
import { distance } from '../insights/dates';
import { keys, type Check, type Finding, type Values } from './definition';
export const result = (
  status: string,
  attention = false,
  calculated?: number | null,
): Finding => ({ status, attention, calculated });
export const missing = () => result('字段不全', true, null);
const blank = (value: unknown) =>
  value == null || value === '' || value === '未填';
export function numeric(row: Values, key: string) {
  const v = row[key];
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}
export const rounded = (n: number) => Number(n.toPrecision(14));
export const delta = (x: number, y: number) =>
  Math.abs(x - y) <= Math.max(1, Math.abs(x), Math.abs(y)) * Number.EPSILON * 8
    ? 0
    : rounded(x - y);
export const review = (
  fields: string,
  run: Check['run'],
  calculated?: string,
  due?: string,
): Check => ({ fields: keys(fields), run, calculated, due });
export const compare = (
  a: string,
  b: string,
  above: string,
  below: string,
  label: string,
  normal = '一致',
  only?: 'above' | 'below',
) =>
  review(
    a + ' ' + b,
    (r) => {
      const x = numeric(r, a),
        y = numeric(r, b);
      if (x === null || y === null) return missing();
      const d = delta(x, y);
      return result(
        d > 0 ? above : d < 0 ? below : normal,
        d > 0 ? only !== 'below' : d < 0 ? only !== 'above' : false,
        d,
      );
    },
    label,
  );
export const expires = (end = 'until', start?: string) =>
  review(
    [end, start].filter(Boolean).join(' '),
    (r, today, horizon) => {
      const from = start ? r[start] : null;
      if (from && r[end] && from > r[end]) return result('日期倒置', true);
      if (!r[end]) return result('未填截止日', true);
      const days = distance(String(r[end]), today);
      if (days < 0) return result('已到期', true, days);
      if (days === 0) return result('今日到期', true, days);
      if (from && from > today) return result('尚未开始', false, days);
      return days <= horizon
        ? result('即将到期', true, days)
        : result('窗口外', false, days);
    },
    '距截止（天）',
    end,
  );
export const duration = (from: string, to: string, label: string) =>
  review(
    from + ' ' + to,
    (r, day, horizon) => {
      if (!r[from]) return result('缺起始日', true);
      const d = distance(String(r[to] || day), String(r[from]));
      if (d < 0) return result(r[to] ? '日期倒置' : '尚未开始', !!r[to], d);
      if (!r[to])
        return result(d > horizon ? '等待时间较长' : '尚未登记', true, d);
      return result(d > horizon ? '超过观察天数' : '已登记', d > horizon, d);
    },
    label,
  );
export const inspect = (fields: string, done = '已填写', lack = '待补充') =>
  review(fields, (r) => {
    const empty = keys(fields).some((k) => blank(r[k]));
    return result(empty ? lack : done, empty);
  });
export const positive = (key: string, label: string, other = '未发生') =>
  review(key, (r) => {
    const v = numeric(r, key);
    return v === null
      ? missing()
      : v < 0
        ? result('反向记录', true)
        : v > 0
          ? result(label, true)
          : result(other);
  });
export const marked = (
  k: string,
  yes: string,
  no: string,
  check: 'yes' | 'no' = 'yes',
) =>
  review(k, (r) =>
    r[k] === '是'
      ? result(yes, check === 'yes')
      : r[k] === '否'
        ? result(no, check === 'no')
        : result('标记待核', true),
  );
export const bridge = (flag = 'sent', ticket = 'ticket') =>
  review(flag + ' ' + ticket, (r) => {
    const has = !blank(r[ticket]);
    if (r[flag] === '是')
      return has ? result('已标记且有单号') : result('已标记缺单号', true);
    if (r[flag] === '否')
      return has ? result('有单号未标记', true) : result('未标记无单号');
    return result('提交标记待核', true);
  });
export const verifyTax = review(
  'amount net taxAmount',
  (r) => {
    const x = numeric(r, 'amount'),
      y = numeric(r, 'net'),
      z = numeric(r, 'taxAmount');
    if (x === null || y === null || z === null) return missing();
    const d = delta(x, y + z);
    return result(d ? '价税差异' : '一致', !!d, d);
  },
  '价税合计减未税和税额',
);
export const verifyStock = review(
  'qty locked available',
  (r) => {
    const x = numeric(r, 'qty'),
      l = numeric(r, 'locked'),
      a = numeric(r, 'available');
    if (x === null || l === null || a === null) return missing();
    const d = delta(x - l, a);
    return result(
      d
        ? '可用量待核'
        : stockConstraint(x, l, a, String(r.state ?? '')) || '账面试算相符',
      !!d || !!stockConstraint(x, l, a, String(r.state ?? '')),
      d,
    );
  },
  '基本库存减预留再减来源可用量',
);
export const verifyCount = review(
  'book actual gain loss',
  (r) => {
    const b = numeric(r, 'book'),
      a = numeric(r, 'actual'),
      g = numeric(r, 'gain'),
      l = numeric(r, 'loss');
    if (b === null || a === null) return missing();
    const d = delta(a, b);
    if (g === null || l === null) return result('盈亏字段缺失', true, d);
    if (delta(d, g - l) !== 0 || g < 0 || l < 0 || (g > 0 && l > 0))
      return result('盈亏量待核', true, d);
    return result(
      d > 0 ? '实盘多于账存' : d < 0 ? '实盘少于账存' : '一致',
      !!d,
      d,
    );
  },
  '实盘减账存',
);
export const postedCount = (gain: boolean) =>
  review(
    'book actual qty',
    (r) => {
      const b = numeric(r, 'book'),
        a = numeric(r, 'actual'),
        q = numeric(r, 'qty');
      if (b === null || a === null || q === null) return missing();
      const d = delta(gain ? a - b : b - a, q);
      return result(d || q < 0 ? '数量待核' : '数量相符', !!d || q < 0, d);
    },
    '理论盈亏减单据数量',
  );
export const qtyBridge = (
  first: string,
  second: string,
  last: string,
  kind = '数量',
  label = '数量核对差额',
) =>
  review(
    [first, second, last].join(' '),
    (r) => {
      const a = numeric(r, first),
        b = numeric(r, second),
        c = numeric(r, last);
      if (a === null || b === null || c === null) return missing();
      const diff = delta(a - b, c);
      return result(kind + (diff ? '待核' : '相符'), !!diff, diff);
    },
    label,
  );
export const deliveryCheck = review(
  'qty out balance returned',
  (r) => {
    const q = numeric(r, 'qty'),
      o = numeric(r, 'out'),
      b = numeric(r, 'balance'),
      returned = numeric(r, 'returned');
    if (q === null || o === null || b === null || returned === null)
      return missing();
    const d = delta(q - o, b);
    if (returned !== 0) return result('涉及退货，另核补发', true, d);
    return result(d ? '剩余量待核' : '数量相符', !!d, d);
  },
  '订单减出库再减来源剩余',
);
export const stageCheck = review(
  'stage due balance',
  (r, today) => {
    const left = numeric(r, 'balance');
    if (left === null || !r.stage) return missing();
    if (
      ['6', '7', '结案', '结算', '已结案', '已结算'].includes(String(r.stage))
    )
      return result(left > 0 ? '已结案或结算有余额' : '已结束', left > 0);
    if (['5', '完工', '已完工'].includes(String(r.stage)))
      return result(left > 0 ? '完工待入库' : '已完工', left > 0);
    if (
      !['1', '2', '3', '计划', '计划确认', '下达', '已下达'].includes(
        String(r.stage),
      )
    )
      return result('状态待核', true);
    if (!r.due) return result('缺计划完工日', true);
    if (left <= 0)
      return result(left < 0 ? '余额为负' : '无未入库量', left < 0);
    const d = distance(String(r.due), today);
    return result(
      d < 0 ? '超过计划完工日' : d === 0 ? '今日计划完工' : '计划中',
      d <= 0,
      d,
    );
  },
  '距计划完工（天）',
  'due',
);
export const costParts = review(
  'outer inner part processing freight surcharge box other cost',
  (r) => {
    const parts = keys(
      'outer inner part processing freight surcharge box other',
    ).map((k) => numeric(r, k));
    const cost = numeric(r, 'cost');
    if (cost === null || parts.some((x) => x === null)) return missing();
    const d = delta(
      cost,
      parts.reduce<number>((s, v) => s + v!, 0),
    );
    return result(d ? '成本组成待核' : '分项与成本价相符', !!d, d);
  },
  '采购成本价减八项合计',
);
export const ratioCheck = review(
  'numerator denominator',
  (r) => {
    const a = numeric(r, 'numerator'),
      b = numeric(r, 'denominator');
    return a === null || b === null
      ? missing()
      : b <= 0 || a < 0
        ? result('分子分母异常', true)
        : result(a === 0 ? '零用量' : '已设用量', !a, rounded(a / b));
  },
  '用量分子 ÷ 分母',
);
export const stockBounds = review('low safe high', (r) => {
  const low = numeric(r, 'low'),
    safe = numeric(r, 'safe'),
    high = numeric(r, 'high');
  if (low === null || safe === null || high === null) return missing();
  if (low < 0 || safe < 0 || high < 0) return result('存在负数', true);
  if (!high) return result('未设正上限', true);
  if (safe < low || safe > high) return result('安全量在上下限外', true);
  return result('范围内');
});
export const cashDirection = review(
  'amount',
  (r, _d, _h, source) => {
    const v = numeric(r, 'amount');
    if (v === null) return missing();
    const incoming = source === 'receipt' || source === 'payRefund';
    if (v < 0) return result('反向金额另核', true, null);
    return result(incoming ? '流入方向' : '流出方向', false, incoming ? v : -v);
  },
  '收付方向金额',
);
export const agingCheck = (date: string) =>
  review(
    date,
    (r, today, horizon) => {
      if (!r[date]) return result('未登记日期', true);
      const n = distance(today, String(r[date]));
      return result(
        n < 0 ? '日期晚于今天' : n > horizon ? '超过观察天数' : '观察期内',
        n < 0 || n > horizon,
        n,
      );
    },
    '距今天数',
  );
