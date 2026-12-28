import { describe, it, expect } from 'vitest';
import {
  vendorExample,
  summarizeVendors,
  alternatives,
  newVendorEvent,
  addEvents,
  vendorNotice,
  parseVendorFile,
  vendorSheets,
  documents,
} from '../features/management/vendors';
import { inventoryValues, stockGroup } from '../features/insights/controls';
import type { Line } from '../features/insights/lines';
const date = '2026-12-27';
const item = 'M-DEMO';
const event = (ref: string) =>
  newVendorEvent(date, '采购员', {
    vendor: 'DEMO-01',
    name: '云杉包装',
    ref,
    kind: '准入申请',
  });
describe('供应商周期记录', () => {
  it('整单运费、阶梯、资格及有效期分别约束可比报价', () => {
    const profiles = summarizeVendors(vendorExample(date), date);
    const lookup = (qty: number, day = date, unit = '箱', currency = 'CNY') =>
      alternatives(profiles, item, '', unit, currency, qty, day, false);
    expect(lookup(20)).toHaveLength(0);
    expect(lookup(51)[1].cost).toBe(21 * 51 + 25);
    expect(lookup(100).map((v) => [v.cost, v.eligible])).toEqual([
      [1700, true],
      [1800, true],
      [1900, false],
    ]);
    expect(lookup(100, '2027-06-25')).toHaveLength(0);
    expect(lookup(100, date, '个')).toHaveLength(0);
    expect(lookup(100, date, '箱', 'USD')).toHaveLength(0);
    expect(profiles.find((p) => p.code === 'DEMO-03')).toMatchObject({
      risk: '高关注',
      expired: 1,
      kept: 0,
    });
  });
  it('同档调价到期不复活历史价格，已明确替换的旧价不参与冲突', () => {
    const history = vendorExample(date).filter((v) => v.vendor === 'DEMO-01');
    const original = history.find((v) => v.kind === '价格调整')!;
    const next = {
      ...original,
      id: 'nd',
      ref: 'adj',
      reference: original.ref,
      price: 23,
      date,
      until: '2026-12-28',
    };
    const list = addEvents(history, [next]);
    const offer = (day: string) =>
      alternatives(
        summarizeVendors(list, day),
        item,
        '',
        '箱',
        'CNY',
        100,
        day,
        false,
      )[0];
    expect(offer(date).v.price).toBe(23);
    expect(offer('2026-12-29').v.qty).toBe(50);
    expect(() => addEvents(history, [{ ...next, qty: 12 }])).toThrow('起订量');
  });
  it('缺准入、缺资料、同档同日多价都不推荐', () => {
    const history = vendorExample(date).filter((v) => v.vendor === 'DEMO-01');
    const check = (list: typeof history) =>
      alternatives(
        summarizeVendors(list, date),
        item,
        '',
        '箱',
        'CNY',
        100,
        date,
        false,
      )[0];
    expect(check(history.filter((e) => e.kind !== '准入通过')).eligible).toBe(
      false,
    );
    expect(
      check(history.filter((e) => e.document !== documents[0])).eligible,
    ).toBe(false);
    const price = history.find((v) => v.kind === '价格调整')!;
    expect(
      check(addEvents(history, [{ ...price, ref: 'alt', id: 'A', price: 32 }])),
    ).toMatchObject({ eligible: false, conflict: true });
    expect(check(addEvents(history, [event('new')])).eligible).toBe(false);
  });
  it('同组织同供应商禁止重复追加，无法把别家承诺作为到货依据', () => {
    const sampled = vendorExample(date);
    expect(() => addEvents(sampled, sampled)).toThrow('重复');
    const x = sampled.find((v) => v.kind === '交付承诺')!;
    expect(() =>
      addEvents(sampled, [
        {
          ...event('a'),
          vendor: 'other',
          kind: '到货记录',
          item,
          unit: '箱',
          qty: 23,
          reference: x.ref,
        },
      ]),
    ).toThrow('同供应商');
    expect(() =>
      addEvents(sampled, [
        {
          ...event('b'),
          vendor: x.vendor,
          kind: '到货记录',
          item,
          unit: '个',
          qty: 23,
          reference: x.ref,
        },
      ]),
    ).toThrow('单位');
  });
  it('补交收齐仍算延期，联络单和改善复核保留原因与关联号', () => {
    const sampled = vendorExample(date).filter((v) => v.vendor === 'DEMO-03');
    const p = summarizeVendors(sampled, date)[0],
      act = p.actions[0];
    expect(vendorNotice(act)[0].rows.flat()).toContain('350 CNY');
    const added = addEvents(sampled, [
      {
        ...event('a'),
        vendor: p.code,
        name: p.name,
        kind: '到货记录',
        item,
        unit: '箱',
        qty: 30,
        reference: p.promises[0].r.ref,
      },
      {
        ...event('b'),
        vendor: p.code,
        name: p.name,
        kind: '改善复核',
        details: '已核对凭证',
        reference: act.ref,
      },
    ]);
    const result = summarizeVendors(added, date)[0];
    expect(result.promises[0]).toMatchObject({
      status: '延期收齐',
      total: 100,
      onTime: 70,
    });
    expect(result.actions).toHaveLength(0);
    expect(result.kept).toBe(0);
  });
  it('表格往返不会丢掉报价、日期或数量精度', () => {
    const events = vendorExample(date);
    const [header, ...rows] = vendorSheets(events)[0].rows;
    const parsed = parseVendorFile(
      {
        title: '台账',
        headers: header.map(String),
        rows: rows as (number | string)[][],
      },
      date,
      '录入',
    );
    expect(addEvents([], parsed)).toHaveLength(events.length);
    expect(parsed.filter((v) => v.kind === '报价').map((v) => v.price)).toEqual(
      events.filter((v) => v.kind === '报价').map((v) => v.price),
    );
  });
});
describe('库存限制与预警', () => {
  it.each([
    { qty: 12, reserved: -1, available: 13 },
    { qty: 4, reserved: 6, available: -2 },
    { qty: 10, reserved: 1, available: 9, stockState: '待检' },
  ])('数字相等仍拦截非法或限制库存', (r) => {
    expect(inventoryValues(r as Line).issue).toBeTruthy();
    expect(stockGroup([r as Line], 30, false).balance).toBeUndefined();
    expect(stockGroup([r as Line], 30, true).balance).toBeUndefined();
  });
});
