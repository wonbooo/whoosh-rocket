import { z } from 'zod';
import { lineAmount } from '../procurement/amounts';
import { dayText } from '../procurement/model';
import {
  columns,
  keys,
  tables,
  type Data,
  type Entry,
  type Topic,
  type Tables,
} from './catalog';
import type { Sheet } from '../office/files';
import type { Grid } from '../office/workbooks';

const text = z.string().max(512),
  uid = text.min(1),
  finite = z.number().finite().min(-1e14).max(1e14);
export const facts = [
  '库存可用量',
  '缺口数量',
  '采购单价',
  '30天均价',
  '采购金额',
  '在途量',
  '安全库存',
  '预计逾期天数',
  '合格率',
  '连续不合格批次',
] as const;
export const actions = [
  '提醒',
  '创建待办',
  '要求说明',
  '主管复核',
  '阻止下单',
] as const;
export const operators = [
  '大于',
  '大于等于',
  '小于',
  '小于等于',
  '等于',
  '不等于',
] as const;
const condition = z
  .object({
    field: z.enum(facts),
    op: z.enum(operators),
    value: finite,
    relative: z.enum(['固定值', ...facts]),
  })
  .strict();
export const ruleSchema = z
  .object({
    id: uid,
    title: uid,
    org: text,
    user: text,
    start: uid,
    end: uid,
    priority: finite,
    enabled: z.boolean(),
    version: z.number().int().positive(),
    conditions: z.array(condition).min(1).max(15),
    mode: z.enum(['同时满足', '满足任一']),
    action: z.enum(actions),
  })
  .strict();
export type Rule = z.infer<typeof ruleSchema>;
const settings = z
  .object({
    days: finite,
    lead: finite,
    cover: finite,
    cost: finite,
    holding: finite,
    season: finite,
    holiday: finite,
    service: finite,
    growth: finite,
    delay: finite,
    price: finite,
    exclude: text,
    window: finite,
    mode: z.enum(['均衡', '成本优先', '交付优先']),
    basis: z.enum(['取较大值', '独立叠加', '仅明确需求', '仅预测']),
    safety: finite,
  })
  .strict();
export type Simulation = z.infer<typeof settings>;
const detail = z
  .object({
    key: uid,
    item: text,
    unit: text,
    qty: finite,
    price: finite,
    currency: text,
    due: text,
    available: finite,
    forecast: finite,
    safety: finite,
    inbound: finite,
    short: finite,
  })
  .strict();
const metadata = { id: uid, at: uid, by: uid };
const event = z
  .object({
    ...metadata,
    kind: uid,
    ref: uid,
    title: uid,
    memo: z.string().max(4096),
    status: text,
    amount: finite.optional(),
    currency: text.optional(),
    binding: text.optional(),
  })
  .strict();
const stamp = z.object({ ...metadata, origin: uid }).strict();
const extras = z
  .object({
    version: z.literal(1),
    events: z.array(event).max(30000),
    rules: z.array(ruleSchema).max(500),
    priorRules: z.array(ruleSchema).max(1000),
    versions: z
      .array(
        z
          .object({
            ...metadata,
            name: uid,
            day: uid,
            options: settings,
            lines: z.array(detail).max(20000),
          })
          .strict(),
      )
      .max(120),
    weights: z.array(finite.min(0).max(100)).length(6),
    files: z
      .array(
        z
          .object({
            ...metadata,
            name: uid,
            ref: uid,
            type: text,
            size: z.number().int().positive().max(8388608),
            digest: uid,
            kind: uid,
          })
          .strict(),
      )
      .max(2000),
    views: z
      .array(
        z
          .object({
            ...metadata,
            title: uid,
            topic: z.enum(keys as [Topic, ...Topic[]]),
            query: text,
            fields: z.array(uid).max(128),
            order: text,
            descending: z.boolean(),
            autoExport: z.boolean(),
          })
          .strict(),
      )
      .max(200),
    baselines: z
      .array(
        z
          .object({
            id: uid,
            key: z.string().min(1).max(8192),
            value: uid,
            at: uid,
          })
          .strict(),
      )
      .max(50000),
  })
  .strict();
export type Book = z.infer<typeof extras> & { data: Tables };
export type Journal = Book['events'][number];
export const meta = (by: string) => ({
  id: crypto.randomUUID(),
  at: new Date().toISOString(),
  by,
});
export function journal(
  book: Book,
  by: string,
  kind: string,
  ref: string,
  title: string,
  memo = '',
  status = '',
  extra: Partial<Pick<Journal, 'amount' | 'currency' | 'binding'>> = {},
) {
  const ev = { ...meta(by), kind, ref, title, memo, status, ...extra };
  book.events.unshift(ev);
  return ev;
}
export function blank(): Book {
  return {
    version: 1,
    data: Object.fromEntries(keys.map((k) => [k, []])) as unknown as Tables,
    events: [],
    rules: [],
    priorRules: [],
    files: [],
    views: [],
    baselines: [],
    versions: [],
    weights: [30, 25, 20, 10, 10, 5],
  };
}
export function parseData<T extends Topic>(
  topic: T,
  raw: Record<string, unknown>,
): Data<T> {
  const out: Record<string, string | number | undefined> = {};
  for (const c of columns(topic)) {
    const cell = raw[c.key];
    const val =
      typeof cell === 'number' &&
      c.numeric &&
      Number.isFinite(cell) &&
      cell !== 0 &&
      Math.abs(cell) < 1e-6 &&
      Number(cell.toFixed(8)) === cell
        ? cell.toFixed(8)
        : String(cell ?? '').trim();
    if (!val && c.required) throw Error('缺少' + c.title);
    if (
      val.length > (c.key === 'content' || c.key === 'terms' ? 4000 : 256) ||
      /\p{Cc}/u.test(val.replace(/[\r\n\t]/g, ''))
    )
      throw Error(c.title + '过长或含控制字符');
    if (!val) {
      out[c.key] = c.numeric ? undefined : '';
      continue;
    }
    if (c.choices && !c.choices.includes(val))
      throw Error(c.title + '须选择 ' + c.choices.join(' / '));
    if (c.type === 'd' && dayText(val) !== val)
      throw Error(c.title + '请填写有效日期 YYYY-MM-DD');
    if (c.type === 'm' && !/^\d{4}-(0[1-9]|1[0-2])$/.test(val))
      throw Error('月份应为 YYYY-MM');
    if (c.numeric) {
      const n = Number(val);
      if (
        !/^\d+(\.\d{1,8})?$/.test(
          c.type === 's' ? val.replace(/^-/, '') : val,
        ) ||
        !Number.isFinite(n) ||
        Math.abs(n) > 1e12 ||
        (c.type === 'p' && !n) ||
        (c.type === 'i' && !Number.isInteger(n)) ||
        (/百分点|评分|得分/.test(c.title) && n > 100)
      )
        throw Error(c.title + '超出范围或格式不正确');
      if (
        (['amount', 'tax'].includes(c.key) &&
          ['ledger', 'statement', 'standards'].includes(topic)) ||
        (c.key === 'freight' && topic === 'quotes')
      ) {
        if (lineAmount(1, n) !== n) throw Error(c.title + '最多两位小数');
      }
      const [whole, frac = ''] = val.replace(/^-/, '').split('.');
      const decimal = BigInt(whole) * 100000000n + BigInt(frac.padEnd(8, '0'));
      const plain = String(Math.abs(n));
      const [units, places = ''] = (
        plain.includes('e') ? Math.abs(n).toFixed(8) : plain
      ).split('.');
      if (
        decimal !==
        BigInt(units) * 100000000n + BigInt(places.padEnd(8, '0'))
      )
        throw Error(c.title + '超出可用精度');
      out[c.key] = n;
    } else out[c.key] = val;
  }
  const num = (k: string) => Number(out[k]);
  const check = (condition: boolean, reason: string) => {
    if (condition) throw Error(reason);
  };
  if (topic === 'stock') {
    check(
      num('locked') > num('qty') ||
        num('free') > num('qty') - num('locked') + 1e-7,
      '库存可用量超过账面减预留',
    );
    check(
      num('lead') > 3650 ||
        (!!out.since && String(out.since) > String(out.date)),
      '周期或耗用核对范围无效',
    );
  }
  if (topic === 'invitations' && String(out.due) < String(out.date))
    throw Error('希望交期不能早于询价日期');
  if (topic === 'performance')
    check(num('good') > num('tested'), '合格数量超过检验数量');
  if (topic === 'orders')
    check(
      !Number.isSafeInteger(
        Math.round(lineAmount(num('qty'), num('price')) * 100),
      ),
      '采购金额超出可按分核对范围',
    );
  if (topic === 'orders')
    check(
      num('returned') > num('stocked') || num('pending') > num('qty'),
      '入退数量或未入库量异常，请核对原单',
    );
  if (topic === 'quotes' || topic === 'invitations')
    check(
      num('round') < 1 ||
        String(out.until) < String(out.date) ||
        num('max') < num('min') ||
        num('lead') > 3650,
      '轮次、日期或数量区间无效',
    );
  if (topic === 'transfer') check(out.from === out.to, '调入调出仓库须不同');
  if (topic === 'substitutes')
    check(
      out.from! > out.until! ||
        (out.item === out.sub &&
          out.spec === out.subSpec &&
          out.unit === out.subUnit),
      '请检查替代关系和日期',
    );
  if (topic === 'disposal')
    check(num('actual') > num('qty'), '处理数量超过计划数量');
  if (topic === 'ledger' || topic === 'statement')
    check(num('tax') > num('amount'), '税额超过价税合计');
  return out as Data<T>;
}
export function entry<T extends Topic>(
  topic: T,
  raw: Record<string, unknown>,
  by: string,
  origin = '手工',
): Entry<T> {
  return { ...parseData(topic, raw), ...meta(by), origin };
}
export function unique<T extends Topic>(topic: T, rows: Entry<T>[]) {
  const seen = new Set<string>(),
    ids = new Set<string>(),
    ks = tables[topic].key as readonly string[];
  for (const r of rows) {
    const k = JSON.stringify(ks.map((f) => r[f as keyof typeof r]));
    if (ids.has(r.id) || (ks.length && seen.has(k)))
      throw Error(
        tables[topic].title + '存在重复记录，请检查 ' + k.slice(0, 160),
      );
    ids.add(r.id);
    seen.add(k);
  }
  if (rows.length > 50000)
    throw Error(tables[topic].title + '最多 50,000 行，请按业务范围分批处理');
}
export function parseBook(raw: unknown): Book {
  const { data, ...rest } = z
    .object({ data: z.record(z.array(z.record(z.unknown())).max(50000)) })
    .passthrough()
    .parse(raw);
  const parsed = extras.parse(rest);
  const result: Book = { ...parsed, data: blank().data };
  if (Object.keys(data).some((k) => !keys.includes(k as Topic)))
    throw Error('业务记录版本不兼容');
  for (const k of keys) {
    if (!data[k] && (k === 'balances' || k === 'standards')) continue;
    if (!data[k]) throw Error('缺少资料表 ' + tables[k].title);
    const rows = data[k].map((v) => ({
      ...parseData(k, v),
      ...stamp.parse({ id: v.id, at: v.at, by: v.by, origin: v.origin }),
    }));
    unique(k, rows);
    (result.data as unknown as Record<Topic, typeof rows>)[k] = rows;
  }
  return result;
}
export function sheet<T extends Topic>(
  topic: T,
  rows: Partial<Data<T>>[] = [],
  input = true,
  fields?: FieldList,
): Sheet {
  const cols = columns(topic).filter((c) => !fields || fields.includes(c.key));
  return {
    name: tables[topic].title,
    role: input ? 'input' : undefined,
    columns: cols.map((c) => ({
      required: c.required,
      choices: c.choices,
      format:
        c.type === 'd'
          ? 'date'
          : c.type === 'i'
            ? 'integer'
            : c.numeric
              ? c.title.endsWith('百分点')
                ? 'points'
                : /^(新?含税单价|单位成本|单位运费|可比基准价)$/.test(c.title)
                  ? 'price'
                  : /金额|额$|运费|价税|收入/.test(c.title)
                    ? 'amount'
                    : 'quantity'
              : 'text',
      hint:
        c.choices?.join(' / ') ||
        (c.type === 'm'
          ? 'YYYY-MM'
          : c.type === 'p'
            ? '必须大于零'
            : undefined),
    })),
    rows: [
      cols.map((c) => c.title),
      ...rows.map((r) =>
        cols.map((c) => r[c.key] as string | number | undefined),
      ),
    ],
  };
}
type FieldList = string[];
export function importRows<T extends Topic>(
  k: T,
  g: Grid,
  by: string,
  training = false,
) {
  const cols = columns(k);
  const missing = cols.filter(
    (c) => c.required && !g.headers.includes(c.title),
  );
  if (missing.length)
    throw Error('缺少列 ' + missing.map((c) => c.title).join('、'));
  if (!training && (g.demo || g.title.startsWith('演练·')))
    throw Error('演练文件不可导入正式资料');
  const rows = g.rows.map((line, i) => {
    try {
      const raw = Object.fromEntries(
        cols.map((c) => [c.key, line[g.headers.indexOf(c.title)]]),
      );
      if (k === 'quotes') raw.approved = '待核';
      return entry(k, raw, by, g.title.slice(0, 220) + ' #' + (i + 2));
    } catch (e) {
      throw Error(g.title + ' 第 ' + (i + 2) + ' 行 · ' + (e as Error).message);
    }
  });
  if (!rows.length) throw Error('工作表没有业务数据');
  unique(k, rows);
  return rows;
}
