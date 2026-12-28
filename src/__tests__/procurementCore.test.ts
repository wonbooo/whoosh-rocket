import { describe, expect, it } from 'vitest';
import {
  day,
  due,
  evidence,
  makeDraft,
  offer,
  order,
  product,
  settings,
  used,
} from './procurementFixtures';
import {
  change,
  copyRows,
  splitRow,
  periodic,
  convertUnit,
  storeDraft,
  versionDiff,
  replaceScene,
  bulkEdit,
  editRow,
  poolRows,
  assignDemand,
} from '@/features/procurement/drafts';
import {
  calcPrice,
  applyOffer,
  offerMatches,
  lot,
  priceTotals,
  priceChoices,
  reference,
} from '@/features/procurement/pricing';
import {
  draft,
  emptyWorkspace,
  key,
  shift,
  defaultRule,
  type Row,
} from '@/features/procurement/model';
import { partition } from '@/features/procurement/plan';
import { inspectDraft } from '@/features/procurement/risk';
import {
  allocationKey,
  demandLedger,
  stockBalance,
} from '@/features/procurement/evidence';

describe('草稿、版本和可追溯分单', () => {
  it('记录修正字段、保留来源，限制版本数量，归档后不能被延时保存覆盖', () => {
    const w = emptyWorkspace(),
      a = product({ issues: { qty: '格式错误' } }),
      b = product({ material: 'M02' });
    const first = draft('purchase', [a, b]);
    storeDraft(w, first, '甲', true);
    const rows = bulkEdit(first.rows, new Set([a.id]), {
      qty: '20',
      price: '12',
    });
    const second = change(
      first,
      { rows: [rows[0], product({ material: 'M03' })] },
      '甲',
      '修正',
    );
    expect(rows[0].issues).toEqual({});
    expect(rows[1]).toBe(b);
    expect(rows[0].origin).toEqual(a.origin);
    expect(second.edits.map((x) => x.field).sort()).toEqual(
      ['删除', '新增', '数量', '单价'].sort(),
    );
    expect(versionDiff(first, second)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ field: '数量', before: '10', after: '20' }),
        expect.objectContaining({ field: '删除', material: 'M02' }),
      ]),
    );
    for (let i = 1; i <= 20; i++)
      storeDraft(w, { ...second, rev: i }, '甲', true);
    expect(w.drafts[0].versions.map((v) => v.rev)).toEqual(
      Array.from({ length: 12 }, (_, i) => i + 9),
    );
    w.drafts[0].archived = true;
    expect(() => storeDraft(w, second, '甲')).toThrow('已归档');
    expect(() => change(first, { rows: [a, a] }, '甲', '错误粘贴')).toThrow(
      '重复',
    );
  });
  it('分配必须守恒，换供方清价，同报价运费只计一次', () => {
    const a = applyOffer(product(), offer(), day);
    const part = (qty: string, supplier = 'S01') => ({ qty, supplier, due });
    expect(() => splitRow(a, [part('9'), part('2')])).toThrow('必须等于');
    const rows = splitRow(a, [part('3'), part('4'), part('3', 'S2')]);
    expect(rows[0].id).toBe(a.id);
    expect(new Set(rows.map((r) => r.id))).toHaveLength(3);
    expect(rows[2]).toMatchObject({
      price: '',
      freight: '',
      priceSource: '手工',
      tax: '',
    });
    expect(rows[2].offerId).toBeUndefined();
    const amounts = priceTotals(rows, settings());
    expect(amounts.amounts[0]).toMatchObject({
      amount: 28,
      freight: 8,
      total: 36,
    });
    expect(amounts.amounts[1].unpriced).toBe(1);
    const repeat = copyRows(rows, due);
    expect(repeat[0].freightId).not.toBe(a.freightId);
    expect(repeat[0].freightId).toBe(repeat[1].freightId);
    expect(priceTotals(repeat, settings()).amounts[0].freight).toBe(8);
    expect(
      priceTotals([a, { ...rows[1], department: '其他' }], settings()).conflicts
        .size,
    ).toBe(2);
  });
  it('周期、复购均保留日期间隔，已绑定需求不可重复展开', () => {
    const a = product();
    const rows = periodic([a], 3, 7);
    expect(rows.map((v) => v.due)).toEqual([
      due,
      shift(due, 7),
      shift(due, 14),
    ]);
    const copied = copyRows(rows, day);
    expect(copied.map((v) => v.due)).toEqual([
      day,
      shift(day, 7),
      shift(day, 14),
    ]);
    expect(copied.every((v) => v.id !== a.id && !v.demand && !v.offerId)).toBe(
      true,
    );
    expect(() => periodic([{ ...a, demand: 'D' }], 3, 7)).toThrow('分配');
    expect(() => periodic([a], 53, 7)).toThrow('52');
    expect(partition(draft('cycle', rows))).toHaveLength(3);
  });
  it('按必需表头、优先级、限行和可选字段分组，合并保留每条原行', () => {
    const rows = [
      product(),
      product({ qty: '2' }),
      product({ supplier: 'S2' }),
      product({ buyer: 'B2' }),
      product({ priority: '紧急' }),
      product({ currency: 'USD' }),
      product({ warehouse: 'W2' }),
      product({ department: 'D2' }),
    ];
    const d = draft('purchase', rows);
    expect(partition(d)).toHaveLength(6);
    d.grouping.merge = true;
    d.grouping.fields = ['warehouse'];
    const plan = partition(d);
    expect(plan).toHaveLength(7);
    expect(plan[0].entries[0]).toMatchObject({
      row: { qty: '12' },
      sources: rows.slice(0, 2),
    });
    d.grouping.merge = false;
    d.grouping.limit = 50;
    d.rows = Array.from({ length: 201 }, () => product());
    expect(partition(d).map((v) => v.entries.length)).toEqual([
      50, 50, 50, 50, 1,
    ]);
    d.grouping.limit = 201;
    expect(() => partition(d)).toThrow('200');
  });
  it('换算需依据且金额不变，原来源单位绑定时拒绝换算', () => {
    const a = product({
      price: '12',
      pack: '2',
      available: '5',
      usage: '0.5',
      safety: '8',
    });
    const c = { material: 'M01', from: 'PCS', to: '件', ref: 'U-01', ratio: 4 };
    const b = convertUnit(a, c);
    expect(b).toMatchObject({
      price: '3',
      qty: '40',
      pack: '8',
      usage: '2',
      safety: '32',
      available: '20',
      unit: '件',
    });
    expect(calcPrice(b)?.amount).toBe(calcPrice(a)?.amount);
    expect(() => convertUnit(a, { ...c, ref: '' })).toThrow();
    expect(() => convertUnit({ ...a, demand: 'd' }, c)).toThrow();
    expect(() =>
      convertUnit(product({ price: '10.075', qty: '1' }), { ...c, ratio: 3 }),
    ).toThrow('精度');
    expect(() =>
      convertUnit(product({ qty: '5000000', price: '1' }), { ...c, ratio: 3 }),
    ).toThrow('精度');
  });
  it('不把优先级、来源、运费或金额舍入差异静默合并', () => {
    const d = draft('purchase', [
      product({ price: '0.005', qty: '1' }),
      product({ price: '0.005', qty: '1' }),
    ]);
    d.grouping.merge = true;
    expect(
      inspectDraft(d, settings()).blocked.some((i) => i.code === 'rounding'),
    ).toBe(true);
  });
});

describe('价格、预算和合同执行口径', () => {
  it('按十进制精确到分，避免浮点临界舍入和静默截断', () => {
    expect(calcPrice(product({ price: '10.075', qty: '1' }))?.amount).toBe(
      10.08,
    );
    expect(calcPrice(product({ price: '1.005', qty: '1' }))?.amount).toBe(1.01);
    expect(calcPrice(product({ price: '0.1', qty: '3' }))?.amount).toBe(0.3);
    expect(calcPrice(product({ price: '3.123456789' }))).toBeUndefined();
    expect(calcPrice(product({ freight: '10.075' }))).toBeUndefined();
    expect(
      calcPrice(product({ basis: '未税', tax: '13', price: '1.5', qty: '1' })),
    ).toMatchObject({ gross: 1.695, net: 1.5, amount: 1.7 });
  });
  it('统一含税口径且拒绝负价和缺税率的未税价格', () => {
    expect(
      calcPrice(product({ basis: '未税', price: '100', tax: '13' })),
    ).toMatchObject({ gross: 113, net: 100, amount: 1130 });
    expect(
      calcPrice(product({ basis: '未税', price: '100', tax: '' })),
    ).toBeUndefined();
    for (const value of [
      '',
      '0',
      '-1',
      'NaN',
      'Infinity',
      '1e+11',
      '1000000000001',
    ])
      expect(calcPrice(product({ price: value }))).toBeUndefined();
    expect(calcPrice(product({ freight: 'n/a' }))).toBeUndefined();
    expect(lot(7, 12, 5)).toBe(15);
    expect(lot(0.3, 0, 0.1)).toBe(0.3);
  });
  it('仅同料、同规格、同币别、同供应商、同单位在有效期内的最高适用阶梯可选', () => {
    const r = product(),
      base = offer(),
      tier = offer({ minimum: 10, price: 3 }),
      quote = offer({ source: '报价', ref: 'q' });
    const offers = [
      base,
      tier,
      quote,
      offer({ until: shift(day, -1) }),
      offer({ maximum: 9 }),
      offer({ currency: 'USD' }),
      offer({ supplier: 'S2' }),
      offer({ unit: 'BOX' }),
      offer({ spec: '大' }),
      offer({ approved: false }),
      offer({ capacity: 5 }),
    ];
    expect(priceChoices(r, offers, day)).toEqual([tier, quote]);
    expect(() => applyOffer(r, offers.at(-1)!, day)).toThrow('失效');
    const s = { ...settings(), offers };
    const d = draft('contract', [applyOffer(r, base, day)]);
    expect(inspectDraft(d, s).blocked.map((t) => t.code)).toContain('offer');
    d.rows = [applyOffer(r, tier, day)];
    expect(inspectDraft(d, s).blocked).toHaveLength(0);
    d.rows[0] = editRow(d.rows[0], { price: '2' });
    expect(d.rows[0].offerId).toBeUndefined();
    expect(d.rows[0].priceSource).toBe('手工');
    expect(inspectDraft(d, s).blocked.map((t) => t.code)).toContain('contract');
  });
  it('报价未附税率允许补齐并保留依据，改动已核税率需要重新定价', () => {
    const from = offer({ tax: undefined, source: '报价' });
    const a = applyOffer(product(), from, day);
    expect(a.tax).toBe('');
    const b = editRow(a, { tax: '13' });
    expect(offerMatches(b, from, day)).toBe(true);
    expect(editRow(b, { tax: '6' }).offerId).toBeUndefined();
  });
  it('单行可用但整单超合同余量或合并跨阶梯时拦截', () => {
    const o = offer({ capacity: 18 });
    const d = draft('contract', [
      applyOffer(product(), o, day),
      applyOffer(product(), o, day),
    ]);
    expect(
      inspectDraft(d, { ...settings(), offers: [o] }).blocked.map(
        (t) => t.code,
      ),
    ).toContain('capacity');
    d.grouping.merge = true;
    expect(
      inspectDraft(d, { ...settings(), offers: [o] }).blocked.map(
        (t) => t.code,
      ),
    ).toContain('tier');
  });
  it('同供应商同币别分部门计算预算，合计不跨币别，金额触发主管复核', () => {
    const rows = [
      product(),
      product({ currency: 'USD' }),
      product({ department: 'D2' }),
      product({ supplier: 'S2' }),
    ];
    const rule = {
      id: '1',
      supplier: 'S01',
      department: 'D01',
      currency: 'CNY',
      limit: 49,
      review: 50,
    };
    const check = inspectDraft(draft('purchase', rows), {
      ...settings(),
      budgets: [rule],
    });
    expect(check.totals.checks[0]).toMatchObject({
      sum: 50,
      over: true,
      review: true,
    });
    expect(check.review).toBe(true);
    expect(check.confirm.map((v) => v.code)).toContain('budget');
  });
  it('0.01 临时估价仅限售后显式选择、税率零、无运费并说明，不计采购金额', () => {
    const r = product({
      price: '0.01',
      priceSource: '临时估价',
      tax: '0',
      priceNote: '待核价',
    });
    const s = { ...settings(), allowProvisional: true };
    const check = (scene: 'purchase' | 'aftersale', v: Row = r, settings = s) =>
      inspectDraft(draft(scene, [v]), settings);
    expect(check('purchase').blocked.map((t) => t.code)).toContain(
      'provisional',
    );
    expect(
      check('aftersale', r, { ...s, allowProvisional: false }).blocked,
    ).not.toHaveLength(0);
    expect(
      check('aftersale', { ...r, freight: 'n/a' }).blocked,
    ).not.toHaveLength(0);
    expect(check('aftersale').confirm.map((t) => t.code)).toContain(
      'temporary',
    );
    expect(check('aftersale').totals.amounts[0]).toMatchObject({
      amount: 0,
      unpriced: 1,
    });
    expect(calcPrice(r)).toBeUndefined();
  });
  it('最近成交和 30 / 90 天按含税金额除数量，剔除其他币种及未来记录', () => {
    const sample = (back: number, amount: number, qty = 10, currency = 'CNY') =>
      order({ date: shift(day, -back), currency, amount, qty });
    const samples = [
      sample(0, 50),
      sample(29, 250, 20),
      sample(30, 300),
      sample(89, 150),
      sample(90, 1000),
      sample(-1, 3000),
      sample(0, 800, 10, 'USD'),
    ];
    expect(reference(product(), samples, day)).toMatchObject({
      latest: 5,
      m30: 10,
      m90: 15,
    });
  });
  it('按供应商、物料分组与场景应用阈值，检查临近、用量、价格和质量', () => {
    const live = evidence();
    live.history = [order({ currency: 'CNY', amount: 49, qty: 10 })];
    live.vendors[0].quality = 0.97;
    const rule = {
      ...defaultRule,
      supplier: 'S01',
      price: 1,
      quality: 98,
      qty: 10,
      days: 12,
    };
    const s = { ...settings(), rules: [{ ...defaultRule, group: 'G1' }, rule] };
    const check = inspectDraft(
      makeDraft('purchase', { usage: '0.1', group: 'G1' }),
      s,
      { live, day, org: '28' },
    );
    expect(check.issues.map((v) => v.code)).toEqual(
      expect.arrayContaining(['near', 'quality', 'usage', 'highPrice']),
    );
  });
});

describe('库存、原始需求与重复控制', () => {
  it('可用量已扣预留，排除当日及过期、其他组织、未审、不同仓和超交期在途', () => {
    const live = evidence(),
      po = [
        order(),
        order({ org: '29' }),
        order({ warehouse: 'W2' }),
        order({ active: false }),
        order({ approved: false }),
        order({ due: shift(day, 13) }),
        order({ due: day }),
        order({ unit: '箱' }),
      ];
    const r = product({
      origin: { ...product().origin, horizon: shift(day, 14) },
    });
    expect(stockBalance(r, live.stock, po, '28', day)).toMatchObject({
      available: 4,
      locked: 2,
      reported: 4,
      qty: 6,
      transit: 8,
      expected: 12,
      horizon: 16,
      other: 4,
    });
  });
  it.each(['冻结', '待检', '不合格', '禁用', '不可用', '隔离', '报废'])(
    '不把%s库存自动用于采购缺口',
    (state) => {
      const live = evidence('restock');
      live.stock[0].state = state;
      expect(
        inspectDraft(makeDraft('restock', { available: '10' }), settings(), {
          live,
          org: '28',
        }).blocked.map((v) => v.code),
      ).toContain('stock');
    },
  );
  it('来源可用量冲突、覆盖期在途变化、旧试算和多种补货方案均不能直接下单', () => {
    const live = evidence('restock');
    live.stock[0].available = 5;
    const d = makeDraft('restock', {
      available: '10',
      owner: 'ORG1',
      origin: {
        kind: '补货',
        file: '',
        sheet: '',
        row: 1,
        date: shift(day, -1),
        stock: '4',
        max: 10,
        inbound: 8,
        horizon: due,
        group: 'same',
        mode: '常规',
      },
    });
    const r = d.rows[0];
    d.rows.push({ ...r, id: key(), origin: { ...r.origin, mode: '加急' } });
    const check = inspectDraft(d, settings(), { live, org: '28' });
    expect(check.blocked.map((v) => v.code)).toEqual(
      expect.arrayContaining([
        'stock',
        'inboundChanged',
        'stockDate',
        'sourceMax',
        'mode',
      ]),
    );
    expect(check.blocked.map((v) => v.code)).not.toContain('master');
  });
  it('同仓调拨和退料逐行合计检查，不能超量分批', () => {
    const live = evidence('transfer'),
      transfer = product({ qty: '3', destination: 'W02', reason: '调拨' });
    expect(
      inspectDraft(
        draft('transfer', [transfer, { ...transfer, id: key() }]),
        settings(),
        { live, org: '28' },
      ).blocked.map((v) => v.code),
    ).toContain('transferStock');
    const back = evidence('returns'),
      returned = product({
        qty: '2',
        entry: '111',
        ref: 'PO0007',
        reason: '异常',
      });
    back.purchases = [order({ stocked: 5, returned: 2 })];
    expect(
      inspectDraft(
        draft('returns', [returned, { ...returned, id: key() }]),
        settings(),
        { live: back, org: '28' },
      ).blocked.map((v) => v.code),
    ).toContain('returnMax');
  });
  it('需求池按已核、待核、草稿分别占用，原始行不可绕开分配', () => {
    const r = product(),
      [dm] = poolRows([r], 'purchase', []),
      id = dm.id;
    const rows = [
      used({ demand: id, qty: 3 }),
      used({ demand: id, pending: true, qty: 1 }),
    ];
    const part = assignDemand(dm, 6, '2', 'S01', due);
    const d = draft('purchase', [part]);
    const pool = {
      drafts: [{ archived: false, draft: d, versions: [] }],
      demand: [dm],
    };
    expect(demandLedger(rows, pool.drafts)(dm)).toMatchObject({
      submitted: 3,
      pending: 1,
      reserved: 2,
      open: 4,
    });
    expect(demandLedger(rows, pool.drafts, d.id)(dm).open).toBe(6);
    expect(() => poolRows([r], 'purchase', [dm])).toThrow();
    expect(() => assignDemand(dm, 4, '5', 'S01', due)).toThrow('剩余');
    expect(() => replaceScene(d, 'transfer')).toThrow('需求池');
    const check = (r: Row) =>
      inspectDraft(draft('purchase', [r]), settings(), {
        pool,
        used: rows,
      }).blocked.map((v) => v.code);
    expect(check(r)).toContain('pooled');
    expect(check({ ...part, qty: '5' })).toContain('poolMax');
  });
  it('在线销售分录检查本次累计及本机历史，线下生产需人工证据和复核', () => {
    const r = product({ ref: 'A', entry: '1', qty: '6', available: '10' });
    const live = evidence('sales');
    live.sources = [
      { ref: 'A', entry: '1', unit: r.unit, material: r.material, open: 10 },
    ];
    const check = inspectDraft(draft('sales', [r]), settings(), {
      live,
      org: '28',
      used: [used({ qty: 5, source: allocationKey('sales', r) })],
    });
    expect(check.blocked.map((v) => v.code)).toContain('sourceLive');
    const production = evidence('production');
    production.missing.push('原始需求未能完整查询');
    const verify = (reason: string) =>
      inspectDraft(draft('production', [{ ...r, reason }]), settings(), {
        live: production,
        org: '28',
      });
    expect(verify('').blocked.map((v) => v.code)).toContain('sourceLive');
    expect(verify('工单缺料清单已核对').confirm.map((v) => v.code)).toContain(
      'sourceManual',
    );
  });
  it('排除待核重叠，合法复购需要说明，历史不同单位不按相同数量累计', () => {
    const d = makeDraft(),
      check = (row: ReturnType<typeof used>) =>
        inspectDraft(d, settings(), { used: [row] });
    expect(check(used({ pending: true })).blocked.map((t) => t.code)).toContain(
      'pending',
    );
    expect(
      check(used({ id: d.rows[0].id })).blocked.map((t) => t.code),
    ).toContain('pending');
    expect(check(used()).confirm.map((t) => t.code)).toContain('overlap');
    expect(check(used({ unit: '件' })).confirm).toHaveLength(0);
    const live = evidence();
    live.team = [{ id: d.rows[0].id, summary: 'a', pending: true, count: 1 }];
    expect(
      inspectDraft(d, settings(), { live, org: '28' }).blocked.map(
        (v) => v.code,
      ),
    ).toContain('teamOverlap');
  });
});
