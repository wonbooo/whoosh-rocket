import { currentQuotes } from './quotePolicy';
import { inputColumns } from '@/lib/excelLayout';
import type { ScoreRow } from '../supplier/scorecard';
import { iso, move } from '../insights/dates';
import { key, group, numberValue } from '../insights/lines';
import { round } from '../operations/model';
import type { Grid } from '../office/workbooks';
import type { Quote } from '../office/quotes';
import { actions, supplierEvent, type VendorEvent } from './records';
import type { Sheet } from '../office/files';
export const documents = [
  '营业执照',
  '合作协议',
  '质量证明',
  '结算资料',
  '其他',
] as const;
export const priceChange = (v: VendorEvent) =>
  v.kind === '报价' || v.kind === '价格调整';
export function newVendorEvent(
  today: string,
  actor: string,
  patch: Partial<VendorEvent> = {},
): VendorEvent {
  return {
    id: crypto.randomUUID(),
    at: new Date().toISOString(),
    date: today,
    vendor: '',
    name: '',
    kind: '准入申请',
    ref: '',
    reference: '',
    details: '',
    item: '',
    spec: '',
    unit: '',
    qty: 0,
    price: 0,
    freight: 0,
    lead: 0,
    currency: 'CNY',
    until: '',
    owner: actor,
    alternative: '',
    document: '',
    demo: false,
    ...patch,
  };
}
export function vendorNotice(e: VendorEvent): Sheet[] {
  return [
    {
      name: '供应商处置联络单',
      rows: [
        ['项目', '待确认内容'],
        ['供应商', e.name + ' / ' + e.vendor],
        ['处理类型', e.kind],
        ['记录编号', e.ref],
        ['业务日期', e.date],
        ['原记录', e.reference],
        ['物料与规格', [e.item, e.spec].join(' ')],
        ['数量', e.qty ? e.qty + ' ' + e.unit : ''],
        ['索赔或扣款', e.price ? e.price + ' ' + e.currency : ''],
        ['问题与处理要求', e.details],
        ['经办人', e.owner],
        ['回复截止日', e.until],
        ['原因分析', ''],
        ['改善措施和责任人', ''],
        ['完成日期与佐证', ''],
        ['复核结果', ''],
        [
          '说明',
          e.demo
            ? '虚构示例，禁止用于实际业务'
            : '供沟通及线下复核使用，未发送给供应商。',
        ],
      ],
    },
  ];
}
const actionSet = new Set(['不合格', '整改', '索赔', '退货', '补货', '扣款']);
const stamp = (v: VendorEvent) => v.date + 'T' + v.at;
export const orderEvents = (a: VendorEvent, b: VendorEvent) =>
  stamp(b).localeCompare(stamp(a));
function validate(e: VendorEvent) {
  supplierEvent.parse(e);
  if (
    [e.vendor, e.ref, e.item, e.spec, e.unit, e.currency, e.reference].some(
      (s) => s !== s.trim(),
    )
  )
    throw new Error('请清除编码、单位和编号首尾的空格');
  if (!e.ref.trim() || !e.vendor.trim() || !e.name.trim() || !e.owner.trim())
    throw new Error('请填写供应商编码、名称、记录编号和经办人');
  if (
    iso(e.date) !== e.date ||
    (e.until && (iso(e.until) !== e.until || e.until < e.date))
  )
    throw new Error('请核对业务日期和截止日');
  if (
    (priceChange(e) || ['交付承诺', '到货记录'].includes(e.kind)) &&
    (!e.item || !e.unit)
  )
    throw new Error('请填写物料和计量单位');
  if (priceChange(e) && (!e.price || !e.currency || !e.until))
    throw new Error('报价和价格调整需要含税单价、币别及有效期');
  if (e.kind === '资质更新' && !documents.some((d) => d === e.document))
    throw new Error('请选择资料类别');
  if (e.kind === '价格调整' && !e.details.trim())
    throw new Error('请注明价格调整原因');
  if (
    (e.kind === '交付承诺' && !e.until) ||
    (['交付承诺', '到货记录'].includes(e.kind) && !e.qty)
  )
    throw new Error('承诺需填交付日和数量，到货需填实际到货量');
  if (['到货记录', '改善复核'].includes(e.kind) && !e.reference)
    throw new Error('请填写关联的原始记录编号');
  if (['整改', '索赔'].includes(e.kind) && !e.until)
    throw new Error('请填写处理截止日');
  if (['索赔', '扣款'].includes(e.kind) && (!e.price || !e.currency))
    throw new Error('请填写金额及币别');
  if (
    ['改善复核', '整改', '不合格', '暂停合作', '准入驳回'].includes(e.kind) &&
    !e.details.trim()
  )
    throw new Error('请记录具体原因或复核证据');
}
export function addEvents(existing: VendorEvent[], add: VendorEvent[]) {
  const ids = new Set(existing.map((e) => e.id));
  const known = new Map(existing.map((e) => [key(e.vendor, e.ref), e]));
  for (const v of add) {
    validate(v);
    if (ids.has(v.id) || known.has(key(v.vendor, v.ref)))
      throw new Error('同供应商的记录编号重复 · ' + v.ref);
    ids.add(v.id);
    known.set(key(v.vendor, v.ref), v);
  }
  for (const v of add) {
    if (!v.reference) continue;
    const prior = known.get(key(v.vendor, v.reference));
    if (!prior || prior.date > v.date || prior.id === v.id)
      throw new Error(v.ref + ' 找不到同供应商在先的关联记录');
    if (
      v.kind === '价格调整' &&
      (!priceChange(prior) ||
        prior.item !== v.item ||
        prior.unit !== v.unit ||
        prior.spec !== v.spec ||
        prior.currency !== v.currency ||
        prior.qty !== v.qty)
    )
      throw new Error('关联调价应与原报价的物料、规格、起订量、单位及币别一致');
    if (
      v.kind === '到货记录' &&
      (prior.kind !== '交付承诺' ||
        prior.item !== v.item ||
        prior.unit !== v.unit ||
        prior.spec !== v.spec)
    )
      throw new Error('到货记录需与交付承诺的物料、规格、单位相同');
    if (v.kind === '改善复核' && !actionSet.has(prior.kind))
      throw new Error('改善复核请关联不合格、整改、索赔或处置记录');
  }
  return [...add.slice().reverse(), ...existing].sort(orderEvents);
}
export function summarizeVendors(
  events: VendorEvent[],
  day: string,
  scores?: Map<string, ScoreRow>,
) {
  const byVendor = group(
    events.filter((r) => r.date <= day),
    (v) => v.vendor,
  );
  for (const code of scores?.keys() ?? [])
    if (!byVendor.has(code)) byVendor.set(code, []);
  return Array.from(byVendor, ([code, rows]) => {
    const list = rows.slice().sort(orderEvents);
    const score = scores?.get(code);
    const name = list[0]?.name ?? score?.supplier ?? code;
    const approval =
      list.find((v) => v.kind.startsWith('准入') || v.kind === '暂停合作')
        ?.kind ?? '未登记准入';
    const docs = documents.slice(0, 4).map((label) => {
      const v = list.find((e) => e.kind === '资质更新' && e.document === label);
      const status = !v
        ? '未登记'
        : !v.until
          ? '已登记'
          : v.until < day
            ? '已到期'
            : v.until <= move(day, 30)
              ? '即将到期'
              : '有效';
      return { label, v, status };
    });
    const expired = docs.filter((d) => d.status === '已到期').length;
    const fulfilled = new Set(
      list.filter((r) => r.kind === '改善复核').map((r) => r.reference),
    );
    const actions = list.filter(
      (r) => actionSet.has(r.kind) && !fulfilled.has(r.ref),
    );
    const overdue = actions.filter((r) => r.until && r.until < day);
    const received = group(
      list.filter((r) => r.kind === '到货记录'),
      (r) => r.reference,
    );
    const promises = list
      .filter((r) => r.kind === '交付承诺')
      .map((r) => {
        const arrivals = received.get(r.ref) ?? [];
        const onTime = round(
          arrivals.reduce((s, e) => s + (e.date <= r.until ? e.qty : 0), 0),
        );
        const total = round(arrivals.reduce((s, e) => s + e.qty, 0));
        return {
          r,
          onTime,
          total,
          left: Math.max(0, round(r.qty - total)),
          status:
            r.until >= day
              ? '未到期'
              : onTime >= r.qty
                ? '如期兑现'
                : total >= r.qty
                  ? '延期收齐'
                  : '仍有欠货',
        };
      });
    const mature = promises.filter((p) => p.status !== '未到期');
    const kept = mature.length
      ? mature.filter((p) => p.status === '如期兑现').length / mature.length
      : null;
    const reasons = [
      ...(['暂停合作', '准入驳回'].includes(approval) ? [approval] : []),
      ...(expired ? ['资料过期'] : []),
      ...(overdue.length ? ['整改或索赔逾期'] : []),
      ...(score?.rating === 'C' ? ['月度评价 C'] : []),
      ...(mature.length >= 3 && kept != null && kept < 0.8
        ? ['承诺兑现率低于 80%']
        : []),
    ];
    const risk = reasons.length
      ? '高关注'
      : actions.length ||
          docs.some((v) => v.status === '即将到期') ||
          (kept != null && kept < 1)
        ? '需跟进'
        : approval !== '准入通过' ||
            docs.some((v) => !v.v) ||
            (!mature.length && !score?.rating)
          ? '资料待核'
          : '常规';
    return {
      code,
      name,
      approval,
      docs,
      expired,
      filled: docs.filter((v) => v.v).length,
      actions,
      overdue,
      kept,
      mature,
      promises,
      risk,
      reasons,
      score,
      list,
    };
  }).sort(
    (a, b) =>
      b.reasons.length - a.reasons.length ||
      b.overdue.length - a.overdue.length ||
      a.code.localeCompare(b.code),
  );
}
export type Profile = ReturnType<typeof summarizeVendors>[number];
export function alternatives(
  vendors: Profile[],
  item: string,
  spec: string,
  unit: string,
  currency: string,
  qty: number,
  day: string,
  allowAlt: boolean,
) {
  if (!item || !unit || !currency || !Number.isFinite(qty) || qty <= 0)
    return [];
  return vendors
    .flatMap((p) => {
      const quotes = p.list.filter(
        (v) =>
          priceChange(v) &&
          v.date <= day &&
          v.unit === unit &&
          v.currency === currency &&
          v.qty <= qty,
      );
      const rows = currentQuotes(quotes, day)
        .map(({ v }) => v)
        .filter(
          (v) =>
            (v.item === item && v.spec === spec) ||
            (allowAlt && v.alternative === item && v.item !== item),
        );
      return [...group(rows, (r) => key(r.item, r.spec)).values()].map(
        (list) => {
          list.sort((a, b) => b.qty - a.qty || orderEvents(a, b));
          const v = list[0];
          const conflict = list.some(
            (x) =>
              x.qty === v.qty &&
              x.date === v.date &&
              (x.price !== v.price ||
                x.freight !== v.freight ||
                x.lead !== v.lead),
          );
          const eligible =
            p.approval === '准入通过' &&
            p.filled === 4 &&
            !p.expired &&
            p.risk !== '高关注' &&
            !conflict;
          return {
            v,
            p,
            conflict,
            eligible,
            cost: round(v.price * qty + v.freight),
          };
        },
      );
    })
    .sort(
      (a, b) =>
        Number(b.eligible) - Number(a.eligible) ||
        a.cost - b.cost ||
        a.v.lead - b.v.lead,
    );
}
export function toEvent(q: Quote, day: string, actor: string, until: string) {
  return newVendorEvent(day, actor, {
    vendor: q.vendor,
    name: q.company || q.vendor,
    item: q.code,
    unit: q.unit,
    spec: q.spec,
    price: q.price,
    qty: q.minimum,
    lead: q.days ?? 0,
    freight: q.shipping,
    currency: q.currency,
    until,
    kind: '报价',
    ref: 'Q-' + day + '-' + q.code + '-' + q.minimum,
    details: '询价比价转入，请核对报价有效期',
  });
}
const headers = {
  vendor: '供应商编码',
  name: '供应商名称',
  ref: '记录编号',
  kind: '类型',
  date: '业务日期',
  owner: '经办人',
  reference: '关联记录编号',
  until: '截止日',
  document: '资料类别',
  item: '物料编码',
  spec: '规格',
  unit: '单位',
  qty: '数量或起订量',
  price: '含税单价或索赔扣款总额',
  currency: '币别',
  freight: '含税运费',
  lead: '交期天数',
  alternative: '可替代的原物料编码',
  details: '原因与处理依据',
};
const fields = Object.keys(headers) as Array<keyof typeof headers>;
export function vendorSheets(list: VendorEvent[]): Sheet[] {
  return [
    {
      name: '供应商记录',
      role: 'input',
      columns: inputColumns(
        Object.values(headers),
        [headers.vendor, headers.name, headers.ref, headers.date, headers.kind],
        {
          类型: { choices: actions },
          资料类别: { choices: documents, hint: '资质更新时请选择对应资料。' },
          数量或起订量: { format: 'quantity' },
          含税单价或索赔扣款总额: {
            format: 'price',
            hint: '报价填含税单价，索赔或扣款填写整笔含税金额。',
          },
          截止日: { hint: '填写报价有效期、承诺交货日或处理截止日。' },
          原因与处理依据: { width: 36 },
        },
      ),
      rows: [
        Object.values(headers),
        ...list.map((v) => fields.map((k) => v[k])),
      ],
    },
    {
      name: '使用说明',
      headerRow: null,
      rows: [
        [
          '填写',
          '深蓝列必填，其他列按记录类型填写。供应商编码和记录编号按文本填写。',
        ],
        ['类型', actions.join('、')],
        ['材料', documents.join('、')],
        ['交付', '一笔承诺可分批到货。到货记录的关联编号填承诺记录编号。'],
        ['复核', '改善复核必须填写对应异常或处置的记录编号。'],
        ['报价', '单价均含税，运费按整单一次计入。每个数量阶梯单独一行。'],
        ['金额', '索赔或扣款在单价列填写该记录含税总金额。'],
      ],
    },
  ];
}
export function parseVendorFile(grid: Grid, day: string, actor: string) {
  return grid.rows.map((r, i) => {
    const v = newVendorEvent(day, actor);
    for (const k of fields) {
      const index = grid.headers.indexOf(headers[k]);
      if (index < 0) continue;
      const value = r[index];
      try {
        if (typeof v[k] === 'number')
          Object.assign(v, { [k]: numberValue(value) ?? 0 });
        else if (value !== '' && value != null)
          Object.assign(v, {
            [k]: ['date', 'until'].includes(k)
              ? iso(String(value))
              : String(value).trim(),
          });
      } catch {
        throw new Error('请核对第 ' + (i + 2) + ' 行的' + headers[k]);
      }
    }
    if (
      !['vendor', 'name', 'ref', 'date', 'kind'].every((k) =>
        String(
          r[grid.headers.indexOf(headers[k as keyof typeof headers])] ?? '',
        ).trim(),
      )
    )
      throw new Error('第 ' + (i + 2) + ' 行缺少供应商、记录编号、日期或类型');
    return v;
  });
}
export function vendorExample(day: string) {
  const list: VendorEvent[] = [];
  for (const [n, name] of ['云杉包装', '晴川纸业', '云朵制品'].entries()) {
    let j = 0;
    function add(
      kind: VendorEvent['kind'],
      ago: number,
      patch: Partial<VendorEvent> = {},
    ) {
      const r = newVendorEvent(move(day, -ago), '示例采购员', {
        demo: true,
        kind,
        vendor: 'DEMO-0' + (n + 1),
        name,
        ref: 'V' + n + '-' + ++j,
        ...patch,
      });
      list.push(r);
      return r.ref;
    }
    add('准入通过', 100);
    for (const document of documents.slice(0, 4))
      add('资质更新', 94, {
        document,
        until: move(day, n === 2 && document === '合作协议' ? -1 : 90),
      });
    const item = { item: 'M-DEMO', unit: '箱' };
    add('报价', 60, {
      ...item,
      price: 20 + n,
      qty: 50,
      freight: n * 25,
      lead: 5 + n,
      until: move(day, 10),
    });
    add('价格调整', 30, {
      ...item,
      qty: 100,
      price: 17 + n,
      details: '批量采购折扣',
      lead: 6,
      until: move(day, 50),
    });
    const ref = add('交付承诺', 20, {
      ...item,
      qty: 100,
      until: move(day, -12),
    });
    add('到货记录', 14, { ...item, reference: ref, qty: n === 2 ? 70 : 100 });
    if (n === 2)
      add('索赔', 9, {
        price: 350,
        until: move(day, -1),
        details: '外箱破损待确认',
      });
  }
  return addEvents([], list);
}
