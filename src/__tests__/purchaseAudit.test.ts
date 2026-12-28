import { it, expect, describe } from 'vitest';
import {
  exampleMatching,
  validateBinding,
} from '@/features/management/matchSources';
import {
  matchOrders,
  matchTemplate,
  matchFile,
  defaults,
  parseLine,
  supplementLines,
} from '@/features/management/matching';
import { excelBytes } from '@/features/office/files';
import { asGrid } from '@/features/office/workbooks';
const day = '2026-12-27';
const base = () => exampleMatching(day);
describe('采购逐行勾稽', () => {
  it('区分分批到货和重复付款，保留预付款、退料、请购等异常', () => {
    const r = matchOrders(base(), day);
    expect(r.orders).toHaveLength(3);
    expect(r.orders[0]).toMatchObject({
      receipt: 100,
      inbound: 100,
      returned: 0,
      invoice: 1000,
      paid: 1000,
      ap: 1000,
    });
    expect(r.findings.filter((x) => x.order?.item === 'MAT-01')).toHaveLength(
      0,
    );
    expect(r.orders[1].received).toBe(80);
    expect(r.findings.map((x) => x.issue)).toEqual(
      expect.arrayContaining([
        '申请未下单',
        '疑似重复付款',
        '预付款长期未冲抵',
        '到期未收货',
        '入库与发票数量不符',
        '发票与订单价格不符',
        '退料后未见应付冲减',
        '有不合格品',
        '已付款待核销',
      ]),
    );
  });
  it('退款和冲减按实际分摊抵减，红票不重复增加开票额', () => {
    const b = base();
    for (const [parent, stage] of [
      ['采购发票', '红字发票'],
      ['应付分录', '应付冲减'],
      ['付款分录', '付款退款'],
    ] as const) {
      const p = b.lines.find((x) => x.stage === parent && x.item === 'MAT-01')!;
      b.lines.push({
        ...p,
        stage,
        fid: stage,
        entry: 'red',
        parent: p.stage,
        parentFid: p.fid,
        parentEntry: p.entry,
        amount: 100,
        qty: 10,
        date: day,
      });
    }
    expect(matchOrders(b, day).orders[0]).toMatchObject({
      paid: 900,
      ap: 900,
      invoice: 900,
      invoiceQty: 90,
    });
  });
  it('混币、缺失来源、重复主键不能拼接', () => {
    const b = base();
    const picked = b.lines.find((x) => x.stage === '付款分录')!;
    picked.currency = 'USD';
    b.lines.push({ ...picked, org: '不同组织' });
    b.lines.push({ ...b.lines.at(-2)! });
    const r = matchOrders(b, day);
    expect(r.findings.map((x) => x.issue)).toEqual(
      expect.arrayContaining(['币别不一致', '来源缺失或未通过', '重复分录']),
    );
    expect(r.orders[0].paid).toBeNull();
    expect(r.orders[0].pending).toContain('付款分录');
    expect(r.orders[1].paid).toBe(1000);
  });
  it('取消的旧单不计入，无来源时不报告缺失付款', () => {
    const b = base();
    b.covered = b.covered.filter((s) => s !== '付款分录');
    b.lines.find((x) => x.stage === '付款分录')!.status = '已作废';
    const r = matchOrders(b, day);
    expect(r.orders[0].paid).toBeNull();
    expect(r.missing).toContain('付款分录');
    expect(() => matchOrders(b, day, { ...defaults, money: NaN })).toThrow();
  });
  it('没有读取冲销来源时保留发生额，各项净额和相关差异留空', () => {
    const b = base();
    b.covered = b.covered.filter(
      (s) =>
        !['红字发票', '应付冲减', '付款退款', '预付冲抵', '采购退料'].includes(
          s,
        ),
    );
    const r = matchOrders(b, day);
    expect(r.orders[1]).toMatchObject({
      paid: null,
      ap: null,
      invoice: null,
      invoiceQty: null,
      received: null,
      issued: 1050,
      billed: 1000,
      paidOut: 1000,
    });
    expect(r.findings.map((f) => f.issue)).not.toContain('已付款待核销');
    expect(r.findings.map((f) => f.issue)).not.toContain('入库与发票数量不符');
    expect(r.findings.map((f) => f.issue)).not.toContain('预付款长期未冲抵');
    expect(r.findings.map((f) => f.issue)).toContain('应付逾期');
  });
  it('缺少发票数量、检验合格量及未确认状态不会被当成零', () => {
    const b = base();
    b.lines.find((r) => r.stage === '采购发票')!.qty = undefined;
    b.lines.find((r) => r.stage === '来料检验')!.good = undefined;
    b.lines.find((r) => r.stage === '采购入库')!.status = '待核对';
    const r = matchOrders(b, day);
    const order = r.orders[0];
    expect(order).toMatchObject({
      inbound: null,
      received: null,
      invoice: 1000,
      invoiceQty: null,
    });
    const problems = r.findings
      .filter((x) => x.order?.bill === order.r.bill)
      .map((f) => f.issue);
    expect(problems).not.toContain('有不合格品');
    expect(problems).not.toContain('收料待入库');
    expect(problems).not.toContain('入库量超过合格量');
  });
  it('反向查一张订单不推断请购单在其他订单的剩余量', () => {
    const b = base();
    const r = matchOrders({ ...b, source: '金蝶' }, day);
    expect(r.findings.map((x) => x.issue)).not.toContain('申请未下单');
  });
  it('同个工作簿中只有另一组织有该环节，不能直接在本组织认定为零', () => {
    const b = base();
    const r = matchOrders(
      {
        ...b,
        source: '工作簿',
        lines: [
          ...b.lines,
          ...b.lines
            .filter((v) => v.stage === '采购订单')
            .map((v) => ({ ...v, org: '示例二' })),
        ],
      },
      day,
    );
    const order = r.orders.find((v) => v.r.org === '示例二')!;
    expect(order).toMatchObject({
      receipt: null,
      inbound: null,
      paid: null,
      ap: null,
      invoice: null,
      received: null,
    });
    expect(
      r.findings.filter((f) => f.line.org === '示例二').map((f) => f.issue),
    ).not.toContain('到期未收货');
  });
  it('模板可往返且组织、关键字和负数受限', async () => {
    const b = base();
    const bytes = await excelBytes(matchTemplate(b.lines));
    const imported = matchFile(asGrid('模拟', bytes));
    expect(matchOrders(imported, day).orders[0].inbound).toBe(100);
    expect(() => parseLine({ ...b.lines[0], qty: -9 }, 3)).toThrow('非负');
    expect(() => supplementLines({ ...b, source: '金蝶' }, imported)).toThrow(
      '替换',
    );
    expect(() =>
      validateBinding('采购发票', '采购订单', { form: 'bad form' }),
    ).toThrow('表单');
  });
});
