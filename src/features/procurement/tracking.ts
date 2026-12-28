import { businessDay } from '@/lib/businessDate';
import { assertGeneration } from '@/store/useKingdeeStore';
import type { Sheet } from '@/lib/excelLayout';
import { stageLabels, type OrderBatch, type Stage } from '../orders/batches';
import { orderDate, type BatchKind } from '../orders/types';
import {
  asNumber,
  chunks,
  distinct,
  query,
  readPurchases,
  session,
} from './read';
import { dayText, round, shift, type Settings } from './model';
import { requestReference } from '../office/trace';
import type { Purchase, Used } from './evidence';
export type Traced = {
  kind: 'request' | 'packaging' | 'subcontract';
  org: string;
  id: string;
  entry: string;
  bill: string;
  material: string;
  supplier: string;
  unit: string;
  qty: number;
  approved: boolean;
  closed: boolean;
  ordered?: number;
  stocked?: number;
  open: number;
};
export type LinkProof = {
  order: string;
  line: string;
  parent: string;
  parentLine: string;
  form: string;
  material: string;
  unit: string;
  org: string;
};
export type Progress = {
  source: Traced[];
  links: LinkProof[];
  po: Purchase[];
  issues: string[];
  at: string;
  org: string;
};
export type FollowLine = {
  batch: string;
  part: string;
  row: number;
  kind: BatchKind;
  stage: Stage;
  bill: string;
  entry: string;
  po: string;
  poEntry: string;
  material: string;
  supplier: string;
  buyer: string;
  unit: string;
  qty: number;
  due: string;
  org: string;
  ordered?: number;
  received?: number;
  stocked?: number;
  returned?: number;
  pending?: number;
  flags: string[];
  verified: boolean;
  active: boolean;
  status: string;
  last: string;
  reminder: string;
  lineId: string;
  expected: number;
};
const id = (str: string) => /^[1-9]\d{0,23}$/.test(str);
async function readSource(
  mode: 'packaging' | 'subcontract' | 'request',
  ids: string[],
  signal: AbortSignal,
) {
  const { org } = session(),
    pack = mode === 'packaging',
    req = mode === 'request';
  const form = req
    ? 'PUR_Requisition'
    : pack
      ? 'PRZG_RKSQD'
      : 'SUB_SUBREQORDER';
  const orgKey = req ? 'FApplicationOrgId' : pack ? 'F_PRZG_KCZZ' : 'FSubOrgId';
  const map = {
    org: orgKey,
    id: 'FID',
    entry: mode === 'subcontract' ? 'FTreeEntity_FEntryID' : 'FEntity_FEntryID',
    bill: 'FBillNo',
    approved: 'FDocumentStatus',
    state: req ? 'FCloseStatus' : pack ? 'F_PRZG_GBZT' : 'FStatus',
    supplier: req
      ? 'FSuggestSupplierId.FNumber'
      : pack
        ? 'F_PRZG_GYS.FNumber'
        : 'FSupplierId.FNumber',
    material: pack ? 'F_PRZG_WLBM.FNumber' : 'FMaterialId.FNumber',
    unit: pack ? 'F_PRZG_DW.FNumber' : 'FUnitId.FNumber',
    qty: req ? 'FReqQty' : pack ? 'F_PRZG_SQSL' : 'FQty',
    open: req ? 'FRemainQty' : pack ? 'F_PRZG_WRKSL' : 'FNoStockInQty',
    done: req ? 'FOrderQty' : pack ? 'F_PRZG_YRKSL' : 'FStockInQty',
  };
  const rows = await chunks(ids, (values) =>
    query(
      form,
      map,
      orgKey +
        ' = ' +
        org +
        (pack ? '' : " AND FCancelStatus = 'A'") +
        ' AND FID IN (' +
        values.join(',') +
        ')',
      signal,
    ),
  );
  return rows.map((v): Traced => ({
    ...v,
    kind: mode,
    approved: v.approved === 'C',
    closed:
      mode === 'subcontract' ? ['6', '7'].includes(v.state) : v.state !== 'A',
    qty: asNumber(v.qty),
    open: asNumber(v.open),
    ...(req ? { ordered: asNumber(v.done) } : { stocked: asNumber(v.done) }),
  }));
}
async function readLinks(ids: string[], signal: AbortSignal) {
  const { org } = session();
  const map = {
    org: 'FPurchaseOrgId',
    id: 'FID',
    entry: 'FPOOrderEntry_FEntryID',
    source: 'FPOOrderEntry_Link_FSId',
    sourceTable: 'FPOOrderEntry_Link_FSTableName',
    sourceBillId: 'FPOOrderEntry_Link_FSBillId',
    sourceForm: 'FSrcBillTypeId',
    material: 'FMaterialId.FNumber',
    unit: 'FUnitId.FNumber',
  };
  const get = (field: string, v: string[]) =>
    query(
      'PUR_PurchaseOrder',
      map,
      'FPurchaseOrgId = ' +
        org +
        " AND FCancelStatus = 'A' AND " +
        field +
        ' IN (' +
        v.join(',') +
        ')',
      signal,
    );
  const possible = await chunks(ids, (v) => get(map.sourceBillId, v));
  // 再读整张目标订单，防止一条采购行链接多份申请却把整行数量归给其中一份。
  const rows = await chunks(
    distinct(possible.map((r) => r.id).filter(id)),
    (v) => get('FID', v),
  );
  const result: LinkProof[] = [];
  for (const v of rows) {
    const ref = requestReference(v);
    if (
      (ref.source && ref.sourceBillId) ||
      (v.sourceForm.toUpperCase() === 'SUB_SUBREQORDER' &&
        id(v.sourceBillId) &&
        id(v.source) &&
        !!v.sourceTable)
    ) {
      result.push({
        org,
        order: v.id,
        line: v.entry,
        parent: v.sourceBillId,
        parentLine: v.source,
        form: v.sourceForm.toUpperCase(),
        material: v.material,
        unit: v.unit,
      });
    }
  }
  return result;
}
export async function readProgress(batches: OrderBatch[], signal: AbortSignal) {
  const { org, generation } = session();
  const data: Progress = {
    org,
    at: '',
    source: [],
    links: [],
    po: [],
    issues: [],
  };
  const bills = (...kinds: BatchKind[]) =>
    distinct(
      batches
        .filter((b) => kinds.includes(b.kind))
        .flatMap((b) =>
          b.items
            .filter((i) => i.verified)
            .flatMap((i) => i.bills.map((t) => t.billId).filter(id)),
        ),
    );
  const attempt = async (label: string, fn: () => Promise<void>) => {
    assertGeneration(generation);
    signal.throwIfAborted();
    try {
      await fn();
    } catch {
      signal.throwIfAborted();
      assertGeneration(generation);
      data.issues.push(
        label + '不完整，未推断数量或到货状态，请缩小范围或检查权限',
      );
    }
  };
  for (const kind of ['request', 'packaging', 'subcontract'] as const) {
    const ids =
      kind === 'request' ? bills('request', 'aftersale') : bills(kind);
    if (ids.length)
      await attempt(
        kind === 'request'
          ? '采购申请'
          : kind === 'packaging'
            ? '入库申请'
            : '委外订单',
        async () => {
          data.source.push(...(await readSource(kind, ids, signal)));
        },
      );
  }
  const parent = bills('request', 'aftersale', 'subcontract');
  if (parent.length)
    await attempt('下游分录关联', async () => {
      data.links = await readLinks(parent, signal);
    });
  const ids = distinct([
    ...bills('purchase'),
    ...data.links.map((v) => v.order),
  ]).filter(id);
  await attempt('已核订单进度', async () => {
    data.po = await chunks(ids, (values) =>
      readPurchases('FID IN (' + values.join(',') + ')', signal),
    );
  });
  signal.throwIfAborted();
  assertGeneration(generation);
  data.at = new Date().toISOString();
  return data;
}
export function followLines(
  batches: OrderBatch[],
  settings: Settings,
  data?: Progress,
  day = businessDay(),
) {
  const result: FollowLine[] = [];
  const byId = <T>(rows: T[], get: (v: T) => string) => {
    const index = new Map<string, T[]>();
    for (const r of rows) {
      const k = get(r),
        matches = index.get(k) ?? [];
      matches.push(r);
      index.set(k, matches);
    }
    return index;
  };
  const sourceRows = byId(data?.source ?? [], (v) => v.id);
  const poRows = byId(data?.po ?? [], (v) => v.id);
  const sourceLinks = byId(data?.links ?? [], (v) => v.parent);
  const targetLinks = byId(data?.links ?? [], (v) =>
    JSON.stringify([v.org, v.order, v.line]),
  );
  for (const b of batches)
    for (const item of b.items) {
      if (item.stage === 'new') continue;
      const doc = item.bills[0];
      for (const [index, line] of item.lines.entries()) {
        const entry = item.entries?.[index] ?? '';
        const base: FollowLine = {
          batch: b.id,
          part: item.id,
          row: line.sourceRow,
          kind: b.kind,
          stage: item.stage,
          bill: doc?.billNo ?? '',
          entry,
          po: '',
          poEntry: '',
          org: data?.org ?? b.center?.org ?? '',
          material: line.materialNumber,
          supplier: line.supplier,
          buyer: line.purchaser,
          unit: line.unit,
          qty: line.qty,
          due: dayText(orderDate(line)),
          flags: [],
          active: false,
          verified: false,
          status: stageLabels[item.stage],
          last: item.attempts.at(-1)?.at ?? b.createdAt,
          reminder: '',
          lineId: line.id,
          expected: line.qty,
        };
        const hold = (reason: string) =>
          result.push({ ...base, flags: [reason] });
        if (!item.verified || !doc?.billId || item.status === 'unknown') {
          hold('回执待核');
          continue;
        }
        if (!data) {
          hold('待刷新');
          continue;
        }
        if (b.center && b.center.org !== data.org) {
          hold('组织不一致');
          continue;
        }
        const matches = (
          material: string,
          unit: string,
          qty: number,
          id: string,
        ) =>
          entry
            ? entry === id &&
              material === line.materialNumber &&
              unit === line.unit &&
              qty === line.qty
            : material === line.materialNumber &&
              qty === line.qty &&
              !!line.unit &&
              line.unit === unit &&
              item.lines.filter(
                (r) =>
                  r.materialNumber === material &&
                  r.qty === qty &&
                  r.unit === unit,
              ).length === 1;
        let orders: Purchase[] = [];
        if (b.kind === 'purchase') {
          orders = (poRows.get(doc.billId) ?? []).filter(
            (p) =>
              p.org === data.org &&
              p.ref === doc.billNo &&
              p.supplier === line.supplier &&
              matches(p.material, p.unit, p.qty, p.entry),
          );
          if (orders.length !== 1) {
            hold('采购分录无法唯一匹配');
            continue;
          }
        } else {
          const original = (sourceRows.get(doc.billId) ?? []).filter(
            (v) =>
              v.kind === (b.kind === 'aftersale' ? 'request' : b.kind) &&
              v.org === data.org &&
              v.bill === doc.billNo &&
              v.supplier === line.supplier &&
              matches(v.material, v.unit, v.qty, v.entry),
          );
          if (original.length !== 1) {
            hold('来源分录无法唯一匹配');
            continue;
          }
          const r = original[0];
          base.entry = r.entry;
          base.stocked = r.stocked;
          base.ordered = r.ordered;
          base.pending = r.open;
          if (
            r.open < 0 ||
            (r.ordered ?? r.stocked ?? 0) < 0 ||
            round(r.qty - (r.ordered ?? r.stocked ?? 0)) !== round(r.open)
          ) {
            hold('原单数量不平');
            continue;
          }
          if (!r.approved) {
            hold('原单未审核');
            continue;
          }
          const links = (sourceLinks.get(r.id) ?? []).filter(
            (v) =>
              v.org === r.org &&
              v.parentLine === r.entry &&
              v.material === r.material &&
              v.unit === r.unit &&
              (b.kind === 'subcontract'
                ? v.form === 'SUB_SUBREQORDER'
                : b.kind !== 'packaging' && v.form === 'PUR_REQUISITION'),
          );
          if (
            links.some(
              (v) =>
                targetLinks.get(JSON.stringify([v.org, v.order, v.line]))
                  ?.length !== 1,
            )
          ) {
            hold('下游分录多来源，无法分配收货量');
            continue;
          }
          orders = links.flatMap((v) =>
            (poRows.get(v.order) ?? []).filter(
              (p) =>
                p.org === data.org &&
                v.line === p.entry &&
                p.material === r.material &&
                p.unit === r.unit &&
                (!item.targetBills?.length || item.targetBills.includes(p.ref)),
            ),
          );
          if (r.ordered === 0 && !links.length) {
            base.verified = true;
            base.status = r.closed ? '已关闭' : '尚未转单';
            if (r.open > 0)
              base.flags.push(r.closed ? '关闭仍有余额' : '待转采购订单');
            result.push(base);
            continue;
          }
          if (
            b.kind === 'packaging' ||
            (b.kind === 'subcontract' && !orders.length)
          ) {
            base.status = r.closed
              ? '已关闭'
              : r.open > 0
                ? '待入库'
                : '已入库';
            base.verified = true;
            if (r.open > 0)
              base.flags.push(r.closed ? '关闭仍有余额' : '入库待跟进');
            if (b.kind === 'subcontract' && item.targetBills?.length) {
              base.flags.push('目标订单关联待核');
              base.verified = false;
            }
            result.push(base);
            continue;
          }
          if (
            !orders.length ||
            orders.length !== links.length ||
            (r.ordered != null &&
              round(orders.reduce((n, v) => n + v.qty, 0)) !== round(r.ordered))
          ) {
            base.status = r.closed
              ? '已关闭'
              : r.ordered
                ? '转单待核'
                : '尚未转单';
            hold(r.ordered ? '下游分录或数量待核' : '未取得关联订单');
            continue;
          }
        }
        for (const po of orders) {
          const flags: string[] = [];
          const pending = po.pending;
          if (
            ![po.qty, po.stocked, po.received, po.returned, pending].every(
              (v) => Number.isFinite(v) && v >= 0,
            ) ||
            po.qty <= 0 ||
            !po.entry ||
            !po.ref ||
            po.returned > po.stocked ||
            pending > round(po.qty + po.returned)
          ) {
            hold('采购进度数量或分录异常，暂停催单');
            continue;
          }
          const active = po.approved && po.active && pending > 0;
          if (!po.approved) flags.push('采购单未审核');
          if (po.supplier !== line.supplier) flags.push('实际供应商变化');
          if (po.due && po.due !== base.due) flags.push('交期已调整');
          if (base.ordered != null && base.ordered < line.qty)
            flags.push('申请部分转单');
          if (po.received > 0 && po.received < po.qty) flags.push('部分收料');
          if (po.received > po.qty || po.stocked > po.qty)
            flags.push('超收或超入');
          if (!po.active && pending > 0) flags.push('关闭或冻结仍有余额');
          if (po.returned > 0 && po.stocked - po.returned < po.qty)
            flags.push('退料后待核补货');
          const last = asDayFromTime(po.changed) || dayText(b.documentDate);
          if (active && last && last <= shift(day, -settings.staleDays))
            flags.push('长期无更新');
          const reminder = !active
            ? ''
            : !po.due
              ? '交期缺失'
              : po.due < day
                ? '已逾期'
                : po.due === day
                  ? '今日到期'
                  : po.due <= shift(day, settings.remindDays)
                    ? '即将到期'
                    : '未到期';
          if (reminder === '已逾期') flags.push('逾期未齐');
          if (!po.due) flags.push('交期待核');
          result.push({
            ...base,
            flags,
            reminder,
            active,
            verified: true,
            status: !po.approved
              ? '未审核'
              : !po.active
                ? '非执行中'
                : pending > 0
                  ? '待入库'
                  : '已入库',
            last,
            po: po.ref,
            poEntry: po.entry,
            supplier: po.supplier,
            buyer: po.buyer || line.purchaser,
            ordered: po.qty,
            received: po.received,
            stocked: po.stocked,
            returned: po.returned,
            pending,
            due: po.due,
            expected: po.qty,
          });
        }
      }
    }
  return result;
}
function asDayFromTime(v: string) {
  return dayText(v.split(/[T ]/)[0]);
}
export function reminders(rows: FollowLine[]) {
  const groups = new Map<string, FollowLine[]>(),
    seen = new Set<string>();
  for (const r of rows) {
    const id = JSON.stringify([r.org, r.po, r.poEntry]);
    if (
      seen.has(id) ||
      !r.active ||
      !r.verified ||
      !r.supplier ||
      !r.po ||
      !r.poEntry ||
      !r.due ||
      !(r.pending! > 0)
    )
      continue;
    seen.add(id);
    const list = groups.get(r.supplier) ?? [];
    list.push(r);
    groups.set(r.supplier, list);
  }
  return [...groups].map(([supplier, rows]) => ({
    supplier,
    rows,
    text: [
      supplier + '，您好，请协助确认以下订单的发货、到货安排和未交原因。',
      ...rows.map((r) =>
        [
          r.po + ' / ' + r.poEntry,
          r.material,
          '交期 ' + r.due,
          '剩余入库 ' + r.pending + ' ' + r.unit,
        ].join(' · '),
      ),
      '如有在途或已交未入库，请一并说明。谢谢。',
    ].join('\n'),
  }));
}
export function followSheet(rows: FollowLine[], name = '到货跟踪'): Sheet {
  return {
    name,
    rows: [
      [
        '来源单号',
        '来源分录',
        '采购订单号',
        '订单分录',
        '供应商编码',
        '物料编码',
        '单位',
        '订单数量',
        '收料数量',
        '入库数量',
        '退料数量',
        '剩余数量',
        '交货日期',
        '状态',
        '提醒',
        '异常',
      ],
      ...rows.map((r) => [
        r.bill,
        r.entry,
        r.po,
        r.poEntry,
        r.supplier,
        r.material,
        r.unit,
        r.ordered,
        r.received,
        r.stocked,
        r.returned,
        r.pending,
        r.due,
        r.status,
        r.reminder,
        r.flags.join('、'),
      ]),
    ],
  };
}

// Only allocate actual quantities when a source row has a unique share of each ERP line.
export function allocationProgress(rows: FollowLine[] | undefined) {
  const key = (batch: string, item: string, line: number) =>
    JSON.stringify([batch, item, line]);
  const lines = new Map<string, FollowLine[]>();
  for (const r of rows ?? []) {
    const k = key(r.batch, r.part, r.row),
      list = lines.get(k) ?? [];
    list.push(r);
    lines.set(k, list);
  }
  return (records: Used[]) => {
    const posted = records.filter((v) => v.verified && !v.pending);
    const matched = posted.map((u) => lines.get(key(u.batch, u.item, u.line)));
    const linked =
      !!posted.length &&
      matched.every(
        (group, i) =>
          group?.length &&
          group.every(
            (v) =>
              v.verified &&
              v.qty === posted[i].qty &&
              v.unit === posted[i].unit,
          ),
      );
    const requested = round(
      posted
        .filter((r) => r.kind === 'request' || r.kind === 'aftersale')
        .reduce((s, v) => s + v.qty, 0),
    );
    const orderedLocal = round(
      posted
        .filter((r) => r.kind === 'purchase')
        .reduce((s, v) => s + v.qty, 0),
    );
    const values = linked ? matched.flatMap((t) => t!) : [];
    const sum = (k: 'ordered' | 'received' | 'stocked' | 'returned') =>
      linked && values.every((v) => v[k] != null)
        ? round(values.reduce((n, v) => n + v[k]!, 0))
        : undefined;
    const ordered =
      sum('ordered') ??
      (posted.length && posted.every((r) => r.kind === 'purchase')
        ? orderedLocal
        : undefined);
    const transfers = values.filter(
      (v) => v.kind === 'request' || v.kind === 'aftersale',
    );
    const pending =
      requested && linked && transfers.every((t) => t.ordered != null)
        ? round(requested - transfers.reduce((n, r) => n + r.ordered!, 0))
        : undefined;
    return {
      requested,
      ordered,
      pending,
      received: sum('received'),
      stocked: sum('stocked'),
      returned: sum('returned'),
    };
  };
}
