import { blank, entry, type Book } from './records';
import { shift } from '../procurement/model';
import type { Topic, Entry } from './catalog';
export function rehearsal(day: string) {
  const b = blank();
  const add = <T extends Topic>(k: T, raw: Record<string, unknown>) =>
    (b.data[k] as Entry<T>[]).push(entry(k, raw, '模拟采购员', '演练'));
  const zone = { org: '练习组织', owner: '自有', warehouse: '华东仓' },
    sku = { item: 'T-101', spec: '白色 350ml', unit: '件' };
  const base = { ...zone, ...sku },
    terms = { supplier: '青禾瓷业', currency: 'CNY' };
  const skuB = { ...base, item: 'T-102', spec: '白色 360ml' };
  const stock = {
    ...base,
    date: day,
    name: '陶瓷水杯',
    group: '日用品',
    state: '可用',
    qty: 48,
    locked: 8,
    free: 40,
    cost: 6,
    safety: 18,
    currency: 'CNY',
    lead: 7,
    min: 10,
    pack: 5,
    status: '在售',
    barcode: '00123000001',
    since: shift(day, -90),
    horizon: shift(day, 120),
    last: shift(day, -1),
    bought: shift(day, -10),
  };
  add('stock', stock);
  add('stock', {
    ...stock,
    warehouse: '华北仓',
    qty: 260,
    free: 252,
    rate: 1,
    last: shift(day, -103),
  });
  add('stock', {
    ...stock,
    ...skuB,
    barcode: '00123000002',
    qty: 96,
    free: 88,
    rate: 0,
    last: shift(day, -126),
    until: shift(day, 55),
  });
  for (let i = 1; i <= 90; i++)
    add('usage', {
      ...base,
      date: shift(day, -i),
      kind: '销售',
      qty: 5 + (i % 6),
      outlier: '否',
    });
  add('demand', {
    ...base,
    bill: 'SO-21',
    line: '1',
    kind: '销售',
    qty: 110,
    due: shift(day, 5),
    priority: '紧急',
  });
  for (const [i, supplier] of ['青禾瓷业', '南风制造', '云杉供应'].entries()) {
    const common = {
      ...sku,
      supplier,
      currency: 'CNY',
      enquiry: 'RFQ-12',
      date: shift(day, -2),
      round: 1,
      until: shift(day, 40),
    };
    add('invitations', { ...common, qty: 200, due: shift(day, 12) });
    add('quotes', {
      ...common,
      price: [5.8, 6.1, 6.2][i],
      tax: 13,
      min: 10,
      max: [130, 300, 70][i],
      pack: 5,
      freight: 12,
      lead: [7, 3, 5][i],
      quality: 97 + i,
      reliable: 90 + 4 * i,
      quota: [50, 30, 20][i],
      tier: i ? '备选' : '主供',
      approved: '已核',
    });
    add('performance', {
      supplier,
      month: day.slice(0, 7),
      item: sku.item,
      tested: 100,
      good: 97 + i,
      defects: i === 0 ? 2 : 0,
      service: 92,
      response: 95,
      credential: shift(day, i ? 95 : 10),
      note: '演练检验批次',
    });
  }
  for (const i of [1, 2, 3, 4]) {
    const open = i === 1,
      date = shift(day, open ? -2 : i === 2 ? -4 : -35 - i);
    add('orders', {
      ...base,
      ...terms,
      date,
      bill: 'PO-0' + i,
      line: '10',
      buyer: '林青',
      qty: 100,
      price: i === 1 ? 7 : 5.5,
      reference: 6.5,
      due: shift(day, open ? 4 : -i),
      arrived: open ? '' : shift(day, -i + 1),
      stocked: open ? 0 : 100,
      returned: i === 2 ? 5 : 0,
      pending: open ? 100 : 0,
      status: open ? '执行中' : '已完成',
      link: open ? 'SO-21' : '',
      sale: 780,
      contract: 'CT-7',
      deadline: shift(day, 20),
    });
  }
  add('promises', {
    org: base.org,
    bill: 'PO-01',
    line: '10',
    date: day,
    revision: 1,
    due: shift(day, 8),
    operator: '林青',
    reason: '窑炉维护',
  });
  add('transfer', {
    org: zone.org,
    owner: zone.owner,
    from: '华北仓',
    to: '华东仓',
    unit: '件',
    days: 2,
    currency: 'CNY',
    cost: 0.2,
    fixed: 8,
    limit: 120,
  });
  add('substitutes', {
    ...sku,
    sub: skuB.item,
    subSpec: skuB.spec,
    subUnit: sku.unit,
    mode: '单向',
    ratio: 1,
    from: shift(day, -10),
    until: shift(day, 90),
    technical: '通过',
    quality: '通过',
    ref: 'ECN-7',
  });
  const receipt = {
    ...base,
    ...terms,
    bill: 'PO-02',
    line: '10',
    doc: 'IN-10',
    entry: '1',
    kind: '入库',
    qty: 100,
    price: 5.5,
    amount: 550,
    tax: 63.27,
    date: day,
  };
  add('ledger', receipt);
  add('statement', { ...receipt, amount: 560, price: 5.6 });
  add('ledger', { ...receipt, doc: 'AP-7', kind: '应付', due: shift(day, 5) });
  add('changes', {
    org: zone.org,
    bill: 'PO-01',
    line: '10',
    ref: 'CH-1',
    kind: '延期',
    date: day,
    due: shift(day, 8),
    reason: '供方确认延期',
    applicant: '林青',
  });
  add('knowledge', {
    ref: 'K01',
    item: sku.item,
    topic: '质量标准',
    title: '水杯入厂抽检',
    content: '核对杯口及把手，按已批准的抽检方案登记缺陷。',
    author: '林青',
    date: day,
  });
  return b as Book;
}
