import { businessDay } from '@/lib/businessDate';
import {
  defaults,
  draft,
  row,
  key,
  scenarios,
  shift,
  type Offer,
  type Row,
  type Scenario,
} from '@/features/procurement/model';
import {
  emptyEvidence,
  type Evidence,
  type Master,
  type Purchase,
  type Used,
} from '@/features/procurement/evidence';
export const day = businessDay();
export const due = shift(day, 12);
export const product = (more: Partial<Row> = {}) =>
  row({
    material: 'M01',
    name: '茶杯',
    unit: 'PCS',
    spec: '白',
    qty: '10',
    supplier: 'S01',
    buyer: 'B01',
    warehouse: 'W01',
    department: 'D01',
    org: '28',
    price: '5',
    tax: '13',
    priceNote: '供方书面确认',
    currency: 'CNY',
    due,
    ...more,
  });
export const makeDraft = (s: Scenario = 'purchase', more: Partial<Row> = {}) =>
  draft(s, [product(more)]);
export const settings = () => ({
  ...defaults(),
  poType: 'BUY',
  currencies: [{ currency: 'CNY', erp: 'PRE001' }],
});
export const offer = (more: Partial<Offer> = {}): Offer => ({
  id: key(),
  material: 'M01',
  supplier: 'S01',
  ref: 'HT-A',
  spec: '白',
  currency: 'CNY',
  price: 4,
  unit: 'PCS',
  minimum: 1,
  basis: '含税',
  source: '合同',
  tax: 13,
  freight: 8,
  from: shift(day, -10),
  until: shift(day, 20),
  approved: true,
  ...more,
});
export const order = (p: Partial<Purchase> = {}): Purchase => ({
  id: '77',
  entry: '111',
  ref: 'PO0007',
  date: shift(day, -4),
  material: 'M01',
  name: '茶杯',
  unit: 'PCS',
  priceUnit: 'PCS',
  org: '28',
  spec: '白',
  supplier: 'S01',
  buyer: 'B01',
  department: 'D01',
  warehouse: 'W01',
  qty: 10,
  amount: 50,
  currency: 'PRE001',
  gross: 5,
  tax: 13,
  pending: 8,
  stocked: 2,
  received: 4,
  returned: 0,
  approved: true,
  active: true,
  due,
  changed: day,
  ...p,
});
export function evidence(scene: Scenario = 'purchase'): Evidence {
  const e = emptyEvidence(day, '28');
  e.at = new Date().toISOString();
  e.forms = [scenarios[scene][2]];
  e.types = [{ code: 'BUY', name: '模拟采购' }];
  for (const [k, code] of Object.entries({
    org: '28',
    buyer: 'B01',
    warehouse: 'W01',
    supplier: 'S01',
    department: 'D01',
    unit: 'PCS',
    currency: 'PRE001',
    material: 'M01',
    destination: 'W02',
    owner: 'ORG1',
    keeper: 'S01',
  })) {
    e.masters[k as Master] = [
      {
        code,
        name: code,
        active: true,
        ...(k === 'owner'
          ? { type: '组织' }
          : k === 'keeper'
            ? { type: '供应商' }
            : k === 'material'
              ? {
                  spec: '白',
                  unit: 'PCS',
                  buyUnit: 'PCS',
                  priceUnit: 'PCS',
                  canBuy: true,
                }
              : {}),
      },
    ];
  }
  e.stock = [
    {
      org: '28',
      material: 'M01',
      warehouse: 'W01',
      owner: 'ORG1',
      state: '可用',
      unit: 'PCS',
      id: '61',
      spec: '白',
      locked: 2,
      qty: 6,
      available: 4,
    },
  ];
  e.vendors = [
    {
      supplier: 'S01',
      status: '准入通过',
      eligible: true,
      quality: 0.99,
      alerts: [],
    },
  ];
  return e;
}
export function used(more: Partial<Used> = {}): Used {
  return {
    origin: product().origin,
    qty: 4,
    draft: key(),
    date: day,
    batch: key(),
    bill: 'PO007',
    id: key(),
    pending: false,
    kind: 'purchase',
    verified: true,
    material: 'M01',
    unit: 'PCS',
    supplier: 'S01',
    warehouse: 'W01',
    due,
    item: key(),
    line: 1,
    ...more,
  };
}
