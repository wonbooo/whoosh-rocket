import { z } from 'zod';
const name = z.string().trim().max(128);
const money = z.number().int().safe().positive().max(9e14);
const codes = z.array(name.min(1)).max(150);
export const kinds = [
  'purchase',
  'request',
  'subcontract',
  'packaging',
  'aftersale',
];
export const actions = ['create', 'submit', 'audit', 'push'];
export const policySchema = z
  .object({
    departments: codes,
    warehouses: codes,
    suppliers: codes,
    kinds: z.array(z.enum(kinds)).max(5),
    actions: z.array(z.enum(actions)).max(4),
    price: z.boolean(),
    export: z.boolean(),
    editPrice: z.boolean(),
    rules: z.boolean(),
    restore: z.boolean(),
    approve: z.boolean(),
    currency: name.min(1),
    single: money.nullable(),
    daily: money.nullable(),
    monthly: money.nullable(),
    approval: money.nullable(),
    reviewAbove: money.nullable(),
  })
  .strict();
export const ordinary = () => ({
  departments: [],
  warehouses: [],
  suppliers: [],
  kinds: [...kinds],
  actions: [...actions],
  price: true,
  export: true,
  editPrice: true,
  rules: true,
  restore: true,
  approve: true,
  currency: 'CNY',
  single: null,
  daily: null,
  monthly: null,
  approval: null,
  reviewAbove: null,
});
export const bound = (p) =>
  !!(p.departments.length || p.warehouses.length || p.suppliers.length);
export const requiresFacts = (p) =>
  bound(p) ||
  !p.editPrice ||
  !!(p.single || p.daily || p.monthly || p.reviewAbove);
const decimal = z
  .string()
  .regex(/^\d{1,12}(\.\d{1,8})?$/)
  .refine((v) => Number(v) > 0);
export const quotaSchema = z
  .object({
    id: z.string().uuid(),
    name: name.min(1),
    period: z.enum(['月', '季', '年', '累计']),
    currency: name.min(1),
    cap: money.nullable(),
    qty: decimal.nullable(),
    unit: name,
    contract: name,
    supplier: name,
    department: name,
    enabled: z.boolean(),
  })
  .strict()
  .refine(
    (v) => (v.cap || v.qty) && (!v.qty || v.unit),
    '请填写额度或有单位的数量',
  );
const hash = z.string().regex(/^[0-9a-f]{64}$/);
export const factSchema = z
  .object({
    supplier: hash,
    department: hash.nullable(),
    warehouse: hash,
    unit: hash.nullable(),
    contract: hash.nullable(),
    currency: name,
    amount: money.nullable(),
    qty: decimal,
    manual: z.boolean(),
  })
  .strict();
export const scopeValue = (space, type, code) =>
  JSON.stringify(['team-limit-v1', space, type, code.trim().toUpperCase()]);
export function allowedRow(p, r) {
  return (
    [
      ['warehouses', 'warehouse'],
      ['departments', 'department'],
      ['suppliers', 'supplier'],
    ].every(
      ([list, key]) =>
        !p[list].length ||
        p[list].some(
          (v) => v.trim().toUpperCase() === (r[key] ?? '').trim().toUpperCase(),
        ),
    ) &&
    (!r.destination ||
      !p.warehouses.length ||
      p.warehouses.some(
        (v) => v.toUpperCase() === r.destination.trim().toUpperCase(),
      ))
  );
}
export function restricted(p) {
  return bound(p) || !p.price;
}
