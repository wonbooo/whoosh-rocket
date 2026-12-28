import { businessDay } from '@/lib/businessDate';
import type { Book } from '../operations/model';
import type { InventoryGroup } from '../operations/inventory';
import type { forecast, Forecast } from '../management/planning';
import type { Quote } from '../office/quotes';
import {
  key,
  row,
  draft,
  dayText,
  round,
  shift,
  num,
  type Row,
  type Scenario,
  type Draft,
} from './model';
import { quoteValues, lot, type QuoteInfo } from './pricing';
import {
  asDay,
  asNumber,
  chunks,
  distinct,
  literal,
  oneOf,
  query,
  readPurchases,
  session,
} from './read';
import type { Purchase, SourceQty, Profile } from './evidence';
import { verifiedItem, type OrderBatch } from '../orders/batches';
import { copyRows, fromOrderLine, editRow, type Patch } from './drafts';
import { connectionKey, useKingdeeStore } from '@/store/useKingdeeStore';

let pending: { key: string; scope: string; draft: Draft } | undefined;
export function offerDraft(d: Draft) {
  const id = key();
  pending = {
    key: id,
    scope: connectionKey(useKingdeeStore.getState()),
    draft: structuredClone(d),
  };
  return '/orders?center=prepare&offer=' + id;
}
export function getOffer(id: string | null) {
  if (
    pending &&
    pending.key === id &&
    connectionKey(useKingdeeStore.getState()) === pending.scope
  )
    return pending.draft;
}
export function forgetOffer(id: string | null) {
  if (pending?.key === id) pending = undefined;
}
useKingdeeStore.subscribe((s, p) => {
  if (s.generation !== p.generation) pending = undefined;
});

export function quoteDraftFor(
  rows: Quote[],
  info: QuoteInfo,
  scene: Scenario,
  demo = false,
) {
  if (demo || !rows.length) throw new Error('请选择实际报价，示例不能转单');
  return draft(
    scene,
    rows.map((q, i) =>
      row(
        {
          ...quoteValues(q, info),
          origin: {
            kind: '比价',
            file: q.source.slice(0, 256),
            sheet: '比价清单',
            row: Number(q.id.split('-').at(-1)) + 2 || i + 1,
            ref: q.id,
          },
        },
        '比价',
      ),
    ),
    '比价清单 · ' + info.date,
  );
}
export function plannedRow(
  data: Book,
  g: InventoryGroup,
  o: Forecast,
  f: ReturnType<typeof forecast>,
  mode: '合并' | '常规' | '加急',
  candidate?: ReturnType<typeof forecast>['candidates'][number],
) {
  if (
    data.source === '示例' ||
    g.plan.issues.length ||
    g.plan.free == null ||
    g.plan.suggestion == null ||
    !(f.quantity > 0)
  )
    throw new Error('示例或来源待核的补货计划不能转单');
  const { r } = g;
  const { org } = session();
  if (org !== r.org || data.day !== businessDay())
    throw new Error('仅可移交当前组织、当前业务日的试算');
  const selected = candidate ?? f.best;
  if (selected && (!f.candidates.includes(selected) || selected.issues.length))
    throw new Error('请先复核候选供方的风险与资料');
  const qty =
    mode === '加急' && f.urgent > 0
      ? lot(f.urgent, g.plan.minimum, g.plan.pack ?? 0)
      : mode === '加急'
        ? 0
        : mode === '常规'
          ? f.regular
          : f.quantity;
  if (qty <= 0) throw new Error('本方案没有需要下单的数量');
  const due =
    mode === '加急'
      ? f.firstRisk || f.firstGap || f.eta
      : selected?.arrives || f.eta;
  const v = selected?.v;
  return row({
    material: r.item!,
    name: r.itemName ?? '',
    org,
    unit: r.unit!,
    spec: r.spec ?? '',
    warehouse: r.warehouse!,
    owner: r.owner ?? '',
    supplier: v?.vendor ?? '',
    qty: String(qty),
    due,
    available: String(qty),
    deadline: f.firstGap || '',
    priority: mode === '加急' ? '紧急' : '普通',
    reason: o.reason || '覆盖至 ' + f.end,
    currency: o.currency,
    minimum: String(g.plan.minimum ?? 0),
    pack: g.plan.pack ? String(g.plan.pack) : '',
    usage: String(f.rate),
    safety: String(f.safety),
    lead: v?.lead ? String(v.lead) : '',
    price: v ? String(v.price) : o.unitCost ? String(o.unitCost) : '',
    priceSource: v ? '报价' : '手工',
    priceRef: v?.ref ?? '',
    offerId: v ? 'vendor/' + v.id : undefined,
    freightId: v ? 'vendor/' + v.id : undefined,
    from: v?.date ?? '',
    until: v?.until ?? '',
    freight: v ? String(v.freight) : '',
    priceNote: v ? '供方档案 · ' + v.ref : '补货试算参考价，请核实',
    origin: {
      kind: '补货',
      file: data.source,
      sheet: '补货计划',
      row: 1,
      group: JSON.stringify([
        data.day,
        org,
        r.owner,
        r.warehouse,
        r.item,
        r.spec,
        r.unit,
      ]),
      mode,
      max: qty,
      stock: String(f.free),
      horizon: f.end,
      inbound: round(f.timeline.reduce((n, t) => n + t.inbound, 0)),
      item: r.item,
      spec: r.spec,
      unit: r.unit,
      warehouse: r.warehouse,
      org,
      owner: r.owner,
      date: data.day,
    },
  });
}
export function quickRestock(data: Book, groups: InventoryGroup[]) {
  const { org } = session();
  if (data.source === '示例' || data.day !== businessDay() || !groups.length)
    throw new Error('请选择当前业务日已复核的实际补货建议');
  return draft(
    'restock',
    groups.map(({ r, plan: p, policy }, i) => {
      if (
        org !== r.org ||
        p.issues.length ||
        !p.suggestion ||
        p.free == null ||
        !r.warehouse ||
        !r.unit ||
        !r.item
      )
        throw new Error('存在组织不匹配或尚未核准的补货建议');
      return row({
        org,
        material: r.item,
        name: r.itemName ?? '',
        spec: r.spec ?? '',
        unit: r.unit,
        warehouse: r.warehouse,
        owner: r.owner ?? '',
        due: shift(data.day, p.lead),
        qty: String(p.suggestion),
        minimum: String(p.minimum),
        pack: p.pack ? String(p.pack) : '',
        usage: String(p.daily ?? ''),
        safety: String(p.safety ?? ''),
        available: String(p.suggestion),
        currency: policy?.currency ?? '',
        price: policy?.cost ? String(policy.cost) : '',
        origin: {
          kind: '补货',
          file: data.source,
          sheet: '补货建议',
          row: i + 1,
          group: JSON.stringify([
            data.day,
            org,
            r.owner,
            r.warehouse,
            r.item,
            r.spec,
            r.unit,
          ]),
          mode: '合并',
          max: p.suggestion,
          stock: String(p.free),
          horizon: p.to,
          inbound: p.inbound,
          item: r.item,
          spec: r.spec,
          unit: r.unit,
          warehouse: r.warehouse,
          org,
          owner: r.owner,
          date: data.day,
        },
      });
    }),
  );
}
export function historicalDraft(
  b: OrderBatch,
  date: string,
  ids?: Set<string>,
) {
  const source = b.items
    .filter((i) =>
      ids
        ? ids.has(i.id) &&
          !b.center &&
          i.stage === 'new' &&
          i.status === 'failed' &&
          !i.bills.length &&
          !i.candidates?.length
        : verifiedItem(i),
    )
    .flatMap((i) =>
      i.lines.flatMap((l) => {
        const origins = b.center?.sources[l.sourceRow - 1]?.map(
          (index) => b.center!.draft.rows[index],
        );
        return origins ?? [fromOrderLine(l, b.filename, b.sheet)];
      }),
    );
  if (!source.length) throw new Error('该批次暂无已核实的历史明细');
  return draft(
    b.center?.draft.scenario ?? b.kind,
    copyRows(source, date),
    '复购 · ' + b.filename.slice(0, 220),
  );
}
export function poRow(
  v: Purchase,
  scene: Scenario,
  date: string,
  index: number,
) {
  const repeat = !['returns', 'change'].includes(scene);
  const original = {
    originalQty: String(v.qty),
    originalPrice: v.gross == null ? '' : String(v.gross),
    originalDate: v.due,
  };
  return row({
    org: v.org,
    material: v.material,
    name: v.name,
    spec: v.spec,
    unit: v.unit,
    due: repeat ? date : v.due,
    qty:
      scene === 'returns'
        ? String(Math.max(0, round(v.stocked - v.returned)))
        : String(v.qty),
    buyer: v.buyer,
    supplier: v.supplier,
    warehouse: v.warehouse,
    department: v.department,
    currency: v.currency,
    price: v.priceUnit === v.unit && v.gross ? String(v.gross) : '',
    tax: v.tax == null ? '' : String(v.tax),
    basis: '含税',
    priceSource: '历史成交',
    priceRef: v.ref,
    ref: v.ref,
    entry: v.entry,
    ...(repeat ? {} : original),
    origin: {
      kind: '金蝶订单',
      file: v.ref,
      sheet: '采购订单',
      row: index + 1,
      ref: v.ref,
      entry: v.entry,
      date: v.date,
    },
  });
}
export async function fromPurchase(
  bill: string,
  scene: Scenario,
  due: string,
  signal: AbortSignal,
) {
  if (!dayText(due)) throw new Error('请填写新的交期');
  const rows = await readPurchases('FBillNo = ' + literal(bill), signal);
  if (
    new Set(rows.map((r) => r.id)).size !== 1 ||
    rows.some((v) => v.ref !== bill || !v.approved)
  )
    throw new Error('未找到唯一已审核的原采购订单');
  return rows.map((v, i) => poRow(v, scene, due, i));
}
export async function sourceQty(
  scene: Scenario,
  refs: string[],
  signal: AbortSignal,
): Promise<SourceQty[]> {
  const { org } = session();
  const sales = scene === 'sales',
    extra = scene === 'extra';
  const form = sales ? 'SAL_SaleOrder' : extra ? 'SUB_PPBOM' : 'PRD_PPBOM';
  const organization = sales ? 'FSaleOrgId' : extra ? 'FSubOrgId' : 'FPrdOrgId';
  const open = sales ? 'FRemainOutQty' : 'FNoPickedQty';
  const filter = sales
    ? " AND FCancelStatus = 'A' AND FCloseStatus = 'A' AND FMRPCloseStatus = 'A' AND FMRPFreezeStatus = 'A' AND FMRPTerminateStatus = 'A'"
    : '';
  const rows = await chunks(refs, (codes) =>
    query(
      form,
      {
        org: organization,
        id: 'FID',
        ref: 'FBillNo',
        entry: sales ? 'FSaleOrderEntry_FEntryID' : 'FEntity_FEntryID',
        material: sales ? 'FMaterialId.FNumber' : 'FMaterialID2.FNumber',
        unit: sales ? 'FUnitId.FNumber' : 'FUnitID2.FNumber',
        open,
        target: sales ? 'FDeliveryDate' : 'FStockID.FNumber',
      },
      organization +
        ' = ' +
        org +
        " AND FDocumentStatus = 'C' AND " +
        open +
        ' > 0' +
        filter +
        ' AND ' +
        oneOf('FBillNo', codes),
      signal,
    ),
  );
  return rows
    .map((v) => ({
      ref: v.ref,
      entry: v.entry,
      material: v.material,
      unit: v.unit,
      open: asNumber(v.open),
      warehouse: sales ? '' : v.target,
      due: sales ? asDay(v.target) : '',
    }))
    .filter((v) => v.open > 0 && v.material && v.unit && refs.includes(v.ref));
}
export async function sourceRows(
  scene: Scenario,
  bill: string,
  signal: AbortSignal,
) {
  const refs = distinct(bill.split(/[,，\n]/).map((s) => s.trim()));
  if (!refs.length || refs.length > 50)
    throw new Error('请填写 1–50 个来源单号');
  const { org } = session();
  const values = await sourceQty(scene, refs, signal);
  return values.map((v, i) =>
    row({
      material: v.material,
      unit: v.unit,
      warehouse: v.warehouse ?? '',
      org,
      qty: String(v.open),
      deadline: v.due ?? '',
      due: v.due ?? '',
      ref: v.ref,
      entry: v.entry,
      origin: {
        kind:
          scene === 'sales' ? '销售' : scene === 'production' ? '生产' : '委外',
        file: v.ref,
        sheet: scene === 'sales' ? '销售订单' : '用料清单',
        row: i + 1,
        ref: v.ref,
        entry: v.entry,
        max: v.open,
        unit: v.unit,
        item: v.material,
        org,
      },
    }),
  );
}
export function fillProfile(
  r: Row,
  f: keyof Patch,
  p: Profile,
  scene: Scenario,
) {
  if (!p.active) throw new Error('该资料未审核或已禁用');
  const value: Patch = { [f]: p.code };
  if (f === 'material') {
    const unit =
      scene === 'subcontract'
        ? p.subUnit
        : ['packaging', 'transfer', 'returns', 'extra'].includes(scene)
          ? p.unit
          : p.buyUnit;
    Object.assign(value, {
      name: p.name,
      spec: p.spec || '',
      unit: r.unit || unit || p.unit || '',
      warehouse: r.warehouse || p.warehouse || '',
      group: p.group || '',
      minimum: r.minimum || (p.minimum ? String(p.minimum) : ''),
      safety: r.safety || (p.safety ? String(p.safety) : ''),
    });
  }
  if (f === 'buyer' && !r.department && p.department)
    value.department = p.department;
  if (f === 'supplier' && r.supplier !== p.code && num(r.price))
    Object.assign(value, {
      price: '',
      tax: '',
      priceRef: '',
      freight: '',
      priceSource: '手工',
      priceNote: '',
    });
  if (f === 'owner' || f === 'keeper')
    value[f === 'owner' ? 'ownerType' : 'keeperType'] = p.type || '';
  return editRow(r, value);
}
