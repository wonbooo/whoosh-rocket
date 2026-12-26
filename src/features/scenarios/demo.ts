import { businessDay } from '@/lib/businessDate';
import { move, distance } from '../insights/dates';
import { sources, type SourceId } from './sources';
import { sceneById } from './registry';
import { sceneRange, type ScenarioSettings } from './settings';
import { assess } from './rows';
import type { Values, Scenario } from './definition';
import type { Run } from './run';
import { relatedScenes, type Selection } from './related';

const samples: Record<string, string[]> = {
  supplier: [
    '青禾原料',
    '小满包装',
    '山岚食品',
    '北辰工坊',
    '晴川制造',
    '星雨印务',
  ],
  customer: [
    '橙子市集',
    '南街便利',
    '月光超市',
    '森屿商店',
    '晴日百货',
    '山谷优选',
  ],
  warehouse: ['原料仓', '成品仓', '电商仓', '周转仓', '华东仓'],
  item: [
    '燕麦脆片 250g',
    '牛皮纸盒',
    '海盐饼干 80g',
    '烘焙麦粉',
    '手提袋',
    '坚果礼盒',
    '蓝莓果干',
    '封口膜',
  ],
  parent: ['春日组合装', '谷物礼盒', '下午茶套装', '试吃套装'],
  shop: ['一号自营店', '直播小店', '城市团购', '品牌旗舰店', '线下门店'],
  stage: ['上架', '准备中', '已下架', '试售'],
  subject: ['主营业务收入', '库存商品', '其他应付款', '应收账款', '应付账款'],
  group: ['零售一组', '批发二组', '区域三组', '核心组'],
  method: ['现结', '转账', '月结'],
  category: ['标准装', '试用装', '组合装'],
  series: ['每日谷物', '分享装', '午后小食'],
  brand: ['微风', '五月', '初晨'],
  purpose: ['货款', '预付款', '服务费', '运费'],
  carrier: ['云朵配送', '清风快递', '自提'],
  reason: ['包装破损', '临期', '规格不符', '抽样', '退换申请'],
  status: ['已通过', '待核对'],
  channel: ['电商', '商超', '经销', '自营'],
  settlement: ['已核销', '未核销', '部分核销'],
  partyType: ['供应商', '客户', '其他单位'],
  property: ['普通仓', '虚拟仓', '寄售仓'],
  cooperation: ['合作中', '评估中', '暂停合作'],
  type: ['来料检验', '完工检验', '出货检验'],
  test: ['外观', '净含量', '密封性'],
  level: ['轻微', '一般', '严重'],
  defect: ['破损', '表面瑕疵', '尺寸偏差'],
  kind: ['货款', '费用', '预付'],
  progress: ['已下单', '待下单', '已入库'],
  state: ['可用', '待检', '冻结'],
  sourceType: ['采购订单', '委外订单', '手工录入'],
  businessType: ['常规', '委外', '退换'],
  province: ['示例一省', '示例二省', '示例三省'],
  city: ['示例甲市', '示例乙市', '示例丙市'],
};
const pick = (key: string, n: number) => samples[key][n % samples[key].length];
const sharedFields = [
  'supplier',
  'customer',
  'shop',
  'businessType',
  'currency',
  'channel',
  'closed',
  'partyType',
  'billDate',
];
const serial = (n: number) => String(n + 1).padStart(3, '0');
function sample(
  scene: Scenario,
  id: SourceId,
  i: number,
  day: string,
  options: ScenarioSettings,
) {
  const s = sources[id],
    offset = scene.sources.indexOf(id);
  const n = i + offset * 5;
  const single = scene.header || !s.entry;
  const docNo = single ? i : Math.floor(i / 2);
  const head = docNo + offset * 5;
  const fid = serial(docNo),
    doc = id + '-' + fid;
  const entry = single ? null : String((i % 2) + 1);
  const range = sceneRange(options, day);
  const date = s.date
    ? move(
        range.to,
        -(
          (docNo * 7 + offset * 2 + (s.detail ? (i % 2) * 3 : 0)) %
          (1 + distance(range.to, range.from))
        ),
      )
    : null;
  const v: Values = {
    form: s.label,
    bill: '示例-' + (offset + 1) + '-' + fid,
    fid,
    entry,
    date,
    month: date?.slice(0, 7) ?? null,
    org: '示例组织',
    audit:
      s.mode === 'draft'
        ? n % 2
          ? '创建'
          : '审核中'
        : s.mode === 'master' && head % 11 === 0
          ? '创建'
          : '已审核',
  };
  for (const key of scene.columns) {
    const f = s.fields[key];
    if (!f) continue;
    v[key] = samples[key]
      ? pick(key, n)
      : f.kind === 'number'
        ? (n % 6) + 2
        : f.kind === 'flag'
          ? n % 3
            ? '是'
            : '否'
          : f.kind === 'presence'
            ? n % 4
              ? '有值'
              : '未填'
            : f.kind === 'date'
              ? move(day, n - 16)
              : f.label + ' ' + String((n % 4) + 1);
  }
  const qty = 8 + ((n * 23) % 116),
    price = 6 + (n % 7),
    paid = qty * price,
    off = n % 4 === 1 ? 2 : 0,
    short = n % 5 === 2 ? 5 : 0;
  const difference = n % 4 === 0 ? -3 : n % 5 === 1 ? 5 : 0;
  const draft = n % 5 === 1;
  const fixed: Values = {
    name:
      (['vendor', 'certification'].includes(id)
        ? pick('supplier', head)
        : id === 'customer'
          ? pick('customer', head)
          : ['inspectionFile', 'product'].includes(id)
            ? pick('item', head)
            : id === 'department'
              ? '示例部门'
              : pick('warehouse', head)) +
      ' ' +
      fid,
    planned: paid,
    unsettled: short,
    applied: paid - short + off,
    fee: n % 4,
    rebate: n % 5,
    posted: n % 5 && n % 7 ? date : null,
    invoiced: paid - short,
    pr: qty - off,
    notified: qty - short,
    linked: paid - off,
    unbilled: short,
    canReturn: qty - off,
    transfer: short,
    prepay: paid,
    perBox: 12,
    minimums: n % 6 === 2 ? null : '80 / 160',
    packRatio: '1:12',
    storage: ['阴凉通风', '冷藏', '常温'][n % 3],
    recipe: n % 6 ? '基础配方' : null,
    suppliedDate: move(day, -140 + n + off),
    businessLicense: n % 5 ? move(day, -200) : null,
    unit: n % 7 === 1 ? '箱' : '件',
    parentUnit: '套',
    priceUnit: '件',
    currency: head % 8 === 3 ? 'USD' : 'CNY',
    price,
    qty,
    plan: qty + off,
    need: qty,
    received: qty - short,
    delivered: qty,
    rejected: off,
    stocked: qty - short,
    ordered: qty - short,
    joined: qty - short + off,
    balance: short,
    pending: short,
    shipped: qty - short,
    returned: off,
    out: qty - short,
    arriving: short,
    amount: paid,
    net: paid - 10,
    taxAmount: 10 + off,
    taxPrice: price + 1,
    total: paid * 2,
    discount: off,
    allowance: short,
    cleared: paid - off,
    quoted: paid + short,
    estimate: paid - short,
    variance: short + off,
    systemDiff: short,
    surcharge: 1,
    value: paid,
    paid: paid * 2 - short,
    requested: paid,
    unpaid: short * 10,
    supplier: head % 13 === 8 ? null : pick('supplier', head),
    shop: head % 11 === 7 ? null : pick('shop', head),
    customer: pick('customer', head),
    businessType: pick('businessType', head),
    channel: pick('channel', head),
    partyType: pick('partyType', head),
    billDate: move(range.from, -((head % 14) + 1)),
    source: '示例-来源-' + serial(n % 12),
    lot: n % 9 === 7 ? null : 'LOT-' + serial(n % 9),
    origin: pick('warehouse', n),
    destination: pick('warehouse', n + 1),
    made: move(day, -140 + n),
    from: move(day, n % 12 === 3 ? 2 : -45),
    start: move(day, -25 + (n % 11)),
    end: n % 5 ? move(day, -8 + (n % 7)) : null,
    placed: n % 6 ? move(date ?? day, n % 4) : null,
    until: n % 12 === 8 ? null : move(day, ((n * 17) % 105) - 22),
    due: move(day, (n % 20) - 5),
    issue: move(day, -220),
    license: move(day, n * 4 - 35),
    created: move(day, -42 - n),
    closed: head % 5 === 1 ? '已关闭' : '未关闭',
    disabled: n % 7 ? '未禁用' : '已禁用',
    stage:
      id === 'outsource' || id === 'production'
        ? ['下达', '计划', '完工', '结案'][n % 4]
        : pick('stage', n),
    sent: n % 4 ? '是' : '否',
    wms: n % 3 ? '是' : '否',
    ticket: n % 5 ? '有值' : '未填',
    wmsTicket: n % 4 ? '有值' : '未填',
    actual: qty + difference,
    book: qty,
    gain: Math.max(0, difference),
    loss: Math.max(0, -difference),
    safe: 20,
    low: 8,
    high: draft ? 10 : 80,
    life: 180,
    lifeUnit: '天',
    capacity: n % 6 === 0 ? '200 件' : 240,
    lead: n % 5 ? 12 : null,
    minQty: 20,
    numerator: 2,
    denominator: 4,
    picked: qty + off - short,
    added: off,
    scrap: short,
    inspected: qty,
    good: qty - off,
    bad: off,
    accepted: qty - off,
    result: off ? '不合格' : '合格',
    carrier: n % 7 ? pick('carrier', n) : null,
    tracking: n % 4 ? '有值' : '未填',
    shipping: n % 3 ? '未填' : '有值',
    audited: n % 7 ? date : null,
    invalid: '否',
    files: n % 6,
    year: date?.slice(0, 4) ?? null,
    period: date?.slice(5, 7) ?? null,
    debit: paid,
    credit: paid + off,
    debitLine: n % 2 ? paid : 0,
    creditLine: n % 2 ? 0 : paid,
    ceiling: 100,
    floor: 10,
    lowest: price + off - 1,
    outer: 1,
    inner: 1,
    part: 2,
    processing: 2,
    freight: 1,
    box: 1,
    other: 1,
    cost: 10 + off,
  };
  if (['purchase', 'salesOrder', 'outgoing', 'saleReturn'].includes(id))
    fixed.posted = paid - short;
  if (id === 'purchaseDelivery' || id === 'saleDelivery') {
    fixed.actual = qty - short;
    fixed.plan = qty;
    fixed.pending = short;
    fixed.expected = date ? move(date, -1 + off) : null;
  }
  if (id === 'voucher') {
    fixed.book = head % 9 ? '示例主账簿' : '示例分账簿';
    fixed.category = head % 2 ? '记' : '转';
  }
  if (id === 'stock') {
    fixed.qty = n % 11 === 7 ? -1 : n % 8 ? qty : 0;
    fixed.locked = n % 5;
    fixed.available = Number(fixed.qty) - (n % 5) - off;
  }
  if (id === 'gain' || id === 'loss') {
    fixed.actual = qty + (id === 'gain' ? 1 : -1) * 3;
    fixed.qty = 3 + off;
  }
  if (id === 'moveOut' || id === 'moveIn') fixed.loss = short;
  for (const k of scene.columns) if (Object.hasOwn(fixed, k)) v[k] = fixed[k];
  return assess(
    scene,
    id,
    doc,
    doc + '-' + entry,
    v,
    day,
    options.horizon ?? 30,
  );
}
export function demoRelated({ run, row }: Selection, target: Scenario): Run {
  const origin = sceneById(run.options.id);
  if (
    !run.demo ||
    !run.rows.includes(row) ||
    !origin ||
    !relatedScenes(origin, row.source).includes(target)
  )
    throw new Error('请选择同一表单的示例');
  const source = target.sources[0],
    index = Number(row.values.fid) - 1;
  const count = target.header || !sources[source].entry ? 1 : 2;
  const { period, start, end, horizon } = run.options;
  const options = { id: target.id, period, start, end, horizon };
  const rows = Array.from({ length: count }, (_, i) => {
    const record = sample(target, source, index * count + i, run.day, options);
    const v = record.values;
    v.bill = row.values.bill;
    const oldDate = sources[row.source].date,
      otherDate = sources[source].date;
    if (
      otherDate === oldDate &&
      (!sources[source].detail || row.values.entry === v.entry)
    ) {
      v.date = row.values.date;
      v.month = row.values.month;
    }
    if (
      sources[source].mode === 'master' &&
      Object.hasOwn(v, 'name') &&
      row.values.name
    )
      v.name = row.values.name;
    for (const k of sharedFields)
      if (Object.hasOwn(v, k) && Object.hasOwn(row.values, k))
        v[k] = row.values[k];
    if (otherDate === 'FDate' && row.values.billDate) {
      v.date = row.values.billDate;
      v.month = String(v.date).slice(0, 7);
    }
    if (oldDate === 'FDate' && Object.hasOwn(v, 'billDate'))
      v.billDate = row.values.date;
    if (source === row.source && v.entry === row.values.entry) {
      for (const k of target.columns)
        if (
          Object.hasOwn(sources[source].fields, k) &&
          Object.hasOwn(row.values, k)
        )
          v[k] = row.values[k];
    }
    return assess(
      target,
      source,
      record.doc,
      record.key,
      v,
      run.day,
      options.horizon ?? 30,
    );
  });
  return {
    options,
    day: run.day,
    org: run.org,
    demo: true,
    single: true,
    exact: String(row.values.bill),
    omitted: 0,
    perSource: [{ source, count, omitted: 0 }],
    rows,
  };
}
export function demoRun(options: ScenarioSettings, day = businessDay()): Run {
  const scene = sceneById(options.id);
  if (!scene) throw new Error('未找到业务场景');
  const count = scene.sources.length > 1 ? 12 : 32;
  return {
    options,
    day,
    org: '示例组织',
    demo: true,
    omitted: 0,
    perSource: scene.sources.map((source) => ({ source, count, omitted: 0 })),
    rows: scene.sources.flatMap((id) =>
      Array.from({ length: count }, (_, i) =>
        sample(scene, id, i, day, options),
      ),
    ),
  };
}
