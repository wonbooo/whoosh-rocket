import { normalizeArrivalDate } from '@/lib/businessDate';
import { orderDate, type OrderKind, type OrderLine } from './types';
type Field = Record<string, unknown>;

export function record(value: unknown): Field {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Field)
    : {};
}

function code(value: unknown) {
  const obj = record(value);
  return String(
    obj.Number ?? obj.FNumber ?? (typeof value === 'string' ? value : ''),
  ).trim();
}

function checkCode(actual: unknown, expected: string, label: string) {
  const value = code(actual);
  if (value && expected && value !== expected)
    throw new Error('金蝶原单' + label + '不匹配，请核实');
}

function checkOrg(value: unknown, orgId: number | null) {
  const ref = record(value);
  const id =
    ref.Id ??
    ref.FID ??
    ref.FId ??
    (typeof value === 'number' || typeof value === 'string' ? value : null);
  if (id != null && id !== '' && Number(id) !== orgId)
    throw new Error('原单组织与当前登录组织不一致');
}

function day(value: unknown) {
  if (value == null || value === '') return '';
  try {
    return normalizeArrivalDate(String(value).trim().split(/[T ]/)[0]);
  } catch {
    throw new Error('原单日期格式无法核对');
  }
}

interface Detail {
  material: string;
  quantity: number;
  warehouse: string;
  date: string;
  purchaser: string;
  keeper: string;
}
type Pair = { expected: Detail[]; actual: Detail[] };

function compareDetails(expected: Detail[], actual: Detail[]) {
  const groups = new Map<string, Pair>();
  const add = (side: keyof Pair, detail: Detail) => {
    const key = JSON.stringify([detail.material, detail.quantity]);
    const pair = groups.get(key) ?? { expected: [], actual: [] };
    pair[side].push(detail);
    groups.set(key, pair);
  };
  expected.forEach((row) => add('expected', row));
  actual.forEach((row) => add('actual', row));
  for (const pair of groups.values()) {
    if (pair.expected.length !== pair.actual.length)
      throw new Error('原单物料或数量与本组不能逐行匹配，请在金蝶复核');
    // 不依赖 View 的行序。仅比对两边都提供的可选字段，整组比较，防止同料仓库与交期串行。
    const keys = (['warehouse', 'date', 'purchaser', 'keeper'] as const).filter(
      (key) =>
        pair.expected.some((row) => row[key]) &&
        pair.actual.some((row) => row[key]),
    );
    const identities = (rows: Detail[]) =>
      rows.map((row) => JSON.stringify(keys.map((key) => row[key]))).sort();
    const observed = identities(pair.actual);
    if (identities(pair.expected).some((id, i) => id !== observed[i]))
      throw new Error(
        '原单仓库、交期、采购员或保管者与本组不匹配，请在金蝶复核',
      );
  }
}

export function reconcileDocument(
  doc: Field,
  kind: OrderKind,
  documentDate: string,
  lines: OrderLine[],
  orgId: number | null,
  manual: boolean,
) {
  const first = lines[0];
  const { supplier } = first;
  checkOrg(doc.FApplicationOrgId ?? doc.ApplicationOrgId, orgId);
  checkOrg(doc.FSubOrgId ?? doc.SubOrgId, orgId);
  const actual = code(doc.SupplierId ?? doc.FSupplierId ?? doc.F_PRZG_GYS);
  checkCode(actual, supplier, '供应商');
  if ('owner' in first) {
    checkCode(doc.F_PRZG_HZ, first.owner, '货主');
    checkCode(doc.F_PRZG_CGY, first.purchaser, '采购员');
  }
  if (kind === 'subcontract')
    checkCode(doc.FPurchaseId ?? doc.PurchaseId, first.purchaser, '采购员');
  const billDay = day(
    kind === 'subcontract'
      ? (doc.FDate ?? doc.Date)
      : kind === 'aftersale'
        ? (doc.FApplicationDate ?? doc.ApplicationDate)
        : undefined,
  );
  if (billDay && billDay !== day(documentDate))
    throw new Error('原单业务日期与本批次不一致');

  const entries =
    doc.FEntity ??
    doc.FTreeEntity ??
    doc.ReqEntry ??
    doc.Entity ??
    doc.TreeEntity;
  // 已取得唯一回执时，兼容仅返回单号、内码和状态的 View。人工关联必须有实际明细。
  if (!manual && entries == null) return [];
  const rows = (Array.isArray(entries) ? entries : []).map(record);
  if (!rows.length) throw new Error('缺少原单明细，无法核对物料和数量');
  const details = rows.map((row): Detail => {
    const vendor = code(
      row.FSuggestSupplierId ??
        row.SuggestSupplierId ??
        (kind === 'subcontract'
          ? (row.FSupplierId ?? row.SupplierId)
          : undefined),
    );
    if (manual && !actual && !vendor)
      throw new Error('缺少原单供应商信息，无法关联');
    checkCode(vendor, supplier, '供应商');
    if ('owner' in first) checkCode(row.F_PRZG_HZ1, first.owner, '明细货主');
    if (kind !== 'packaging') {
      checkOrg(row.FRequireOrgId ?? row.RequireOrgId, orgId);
      if (kind === 'subcontract')
        checkOrg(row.FStockInOrgId ?? row.StockInOrgId, orgId);
      else {
        checkOrg(row.FPurchaseOrgId ?? row.PurchaseOrgId, orgId);
        checkOrg(row.FReceiveOrgId ?? row.ReceiveOrgId, orgId);
      }
    }
    return {
      material: code(row.FMaterialId ?? row.MaterialId ?? row.F_PRZG_WLBM),
      quantity: Number(
        row.FReqQty ?? row.ReqQty ?? row.F_PRZG_SQSL ?? row.FQty ?? row.Qty,
      ),
      warehouse: code(row.FStockId ?? row.StockId ?? row.F_PRZG_SHCK),
      date: day(
        kind === 'subcontract'
          ? (row.FPlanFinishDate ?? row.PlanFinishDate)
          : kind === 'aftersale'
            ? (row.FArrivalDate ?? row.ArrivalDate)
            : row.F_PRZG_YJRKRQ,
      ),
      purchaser: code(
        kind === 'subcontract'
          ? row.F_PRZG_procure
          : kind === 'aftersale'
            ? (row.FPurchaserId ?? row.PurchaserId)
            : undefined,
      ),
      keeper: code(row.F_PRZG_BGZ1),
    };
  });
  compareDetails(
    lines.map((line) => ({
      material: line.materialNumber,
      quantity: line.qty,
      warehouse: line.warehouse,
      date: day(orderDate(line)),
      purchaser: line.purchaser,
      keeper: 'keeper' in line ? line.keeper : '',
    })),
    details,
  );
  return details.map((d) =>
    [
      d.material + ' × ' + d.quantity,
      d.warehouse && '仓库 ' + d.warehouse,
      d.date,
      d.purchaser && '采购员 ' + d.purchaser,
      d.keeper && '保管者 ' + d.keeper,
    ]
      .filter(Boolean)
      .join(' · '),
  );
}
