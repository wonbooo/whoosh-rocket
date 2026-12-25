export interface AftersaleRow {
  id: string;
  materialNumber: string;
  qty: number;
  arrivalDate: string;
  supplier: string;
  purchaser: string;
  warehouse: string;
}

export interface AftersaleSupplierGroup {
  supplier: string;
  rows: AftersaleRow[];
}

export type { CreatedBill } from '@/apis/kingdee/receipts';
