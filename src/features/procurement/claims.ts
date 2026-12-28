import {
  createRecord,
  whenHydrated,
  whenPersisted,
} from '@/lib/persistedRecord';
import {
  assertGeneration,
  privateNamespace,
  useKingdeeStore,
} from '@/store/useKingdeeStore';
import { editableMonths, type AftersaleMonth } from '../supplier/aftersaleData';
import { dayText, row, type Row } from './model';

export type Complaint = {
  month: string;
  position: number;
  group: string;
  vendor: string;
  category: string;
  qty: number | null;
  pending: boolean;
};
export function complaints(months: AftersaleMonth[]) {
  return months
    .slice()
    .sort((a, b) => b.month.localeCompare(a.month))
    .flatMap((m) =>
      m.events.map((v, i): Complaint => ({
        month: m.month,
        position: i + 1,
        group: m.revision
          ? JSON.stringify(['售后月表', m.month, m.revision, i + 1])
          : '',
        vendor: v.supplier,
        category: v.category,
        qty: v.quantity,
        pending: v.pending,
      })),
    );
}
// 只读取当前身份下的月表。补发草稿保留月份、版本与序号，客诉描述与赔付金额不参与采购。
export async function readComplaints() {
  const session = useKingdeeStore.getState();
  if (!session.sessionId || !session.orgId)
    throw new Error('请先确认售后月表所属的账套和组织');
  const ns = privateNamespace('supplier-aftersale', session);
  await whenPersisted(ns);
  await whenHydrated(ns);
  assertGeneration(session.generation);
  return complaints(editableMonths(createRecord(ns)).months);
}
export function claimRow(
  v: Complaint,
  org: string,
  due: string,
  ref: string,
  reason: string,
): Row {
  if (!v.group || !org || !ref.trim() || !reason.trim() || !dayText(due))
    throw new Error('请核实月表版本，补充实际的售后单号、补发依据和交货日期');
  return row({
    org,
    due: dayText(due),
    ref: ref.trim(),
    reason: reason.trim(),
    origin: {
      kind: '售后',
      file: '售后月表',
      sheet: v.month,
      row: v.position,
      group: v.group,
    },
  });
}
