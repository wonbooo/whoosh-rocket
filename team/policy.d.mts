import type { ZodType } from 'zod';
export type Kind =
  'purchase' | 'request' | 'subcontract' | 'packaging' | 'aftersale';
export type Action = 'create' | 'submit' | 'audit' | 'push';
export type MemberPolicy = {
  departments: string[];
  warehouses: string[];
  suppliers: string[];
  kinds: Kind[];
  actions: Action[];
  price: boolean;
  export: boolean;
  editPrice: boolean;
  rules: boolean;
  restore: boolean;
  approve: boolean;
  currency: string;
  single: number | null;
  daily: number | null;
  monthly: number | null;
  approval: number | null;
  reviewAbove: number | null;
};
export type Limit = {
  id: string;
  name: string;
  period: '月' | '季' | '年' | '累计';
  currency: string;
  cap: number | null;
  qty: string | null;
  unit: string;
  contract: string;
  supplier: string;
  department: string;
  enabled: boolean;
};
export type Fact = {
  supplier: string;
  department: string | null;
  warehouse: string;
  unit: string | null;
  contract: string | null;
  currency: string;
  amount: number | null;
  qty: string;
  manual: boolean;
};
export const policySchema: ZodType<MemberPolicy>,
  quotaSchema: ZodType<Limit>,
  factSchema: ZodType<Fact>;
export const kinds: Kind[], actions: Action[];
export function ordinary(): MemberPolicy;
export function bound(p: MemberPolicy): boolean;
export function restricted(p: MemberPolicy): boolean;
export function requiresFacts(p: MemberPolicy): boolean;
export function allowedRow(
  p: MemberPolicy,
  r: {
    supplier?: string;
    department?: string;
    warehouse?: string;
    destination?: string;
  },
): boolean;
export function scopeValue(space: string, type: string, code: string): string;
