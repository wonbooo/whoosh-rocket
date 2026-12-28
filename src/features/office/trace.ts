import { kingdeeApi } from '@/apis/kingdee/api';
import { completeQuery, queryGuard } from '@/apis/kingdee/pagination';
import { useKingdeeStore } from '@/store/useKingdeeStore';
import { loadCatalog } from '../analysis/query';
import { cellText, compileFilter } from '../analysis/model';
import { safeKey } from '../insights/sources';
import { key, numberValue, type Line } from '../insights/lines';
import { iso } from '../insights/dates';
import { message, useOffice } from './book';

export const flowNames = {
  purchase: '采购订单',
  sales: '销售订单',
  subcontract: '委外订单',
};
export type Flow = keyof typeof flowNames;
const base = {
  org: 'FPurchaseOrgId',
  entry: 'FPOOrderEntry_FEntryID',
  qty: 'FQty',
  item: 'FMaterialId.FNumber',
  unit: 'FUnitId.FNumber',
  bill: 'FBillNo',
  date: 'FDate',
  fid: 'FID',
  status: 'FDocumentStatus',
  cancel: 'FCancelStatus',
};
type Step = {
  id: string;
  name: string;
  form: string;
  fields: Record<string, string>;
  parent?: boolean;
  components?: boolean;
};
function stage(
  id: string,
  name: string,
  form: string,
  changes: Record<string, string>,
  extra?: Partial<Step>,
): Step {
  return { id, name, form, fields: { ...base, ...changes }, ...extra };
}
const orderLink = 'FPOORDERENTRYID';
const requestLink = 'FPOOrderEntry_Link_FSId';
type LinkedLine = Line & { sourceBillId?: string };
export function requestReference(values: Record<string, string>) {
  if (
    values.sourceForm?.toUpperCase() !== 'PUR_REQUISITION' ||
    values.sourceTable?.toUpperCase() !== 'T_PUR_REQENTRY'
  )
    return {};
  if (
    !/^\d{1,24}$/.test(values.sourceBillId) ||
    /^0+$/.test(values.sourceBillId) ||
    !/^\d{1,24}$/.test(values.source) ||
    /^0+$/.test(values.source)
  )
    return {};
  return { source: values.source, sourceBillId: values.sourceBillId };
}

export const paths: Record<Flow, Step[]> = {
  purchase: [
    stage('purchase', '采购订单', 'PUR_PurchaseOrder', {}),
    stage(
      'request',
      '采购申请',
      'PUR_Requisition',
      {
        entry: 'FEntity_FEntryID',
        org: 'FApplicationOrgId',
        date: 'FApplicationDate',
        qty: 'FReqQty',
        source: requestLink,
      },
      { parent: true },
    ),
    stage('receive', '收料通知', 'PUR_ReceiveBill', {
      entry: 'FDetailEntity_FEntryID',
      org: 'FPurOrgId',
      qty: 'FMustQty',
      source: orderLink,
    }),
    stage('instock', '采购入库', 'STK_InStock', {
      entry: 'FInStockEntry_FEntryID',
      qty: 'FRealQty',
      source: orderLink,
    }),
    stage('return', '采购退料', 'PUR_MRB', {
      entry: 'FPURMRBENTRY_FEntryID',
      qty: 'FRMREALQTY',
      source: orderLink,
    }),
  ],
  sales: [
    stage('sales', '销售订单', 'SAL_SaleOrder', {
      entry: 'FSaleOrderEntry_FEntryID',
      org: 'FSaleOrgId',
    }),
    stage('out', '销售出库', 'SAL_OUTSTOCK', {
      entry: 'FEntity_FEntryID',
      org: 'FSaleOrgId',
      qty: 'FRealQty',
      source: 'FSOEntryId',
    }),
    stage('salesReturn', '销售退货', 'SAL_RETURNSTOCK', {
      entry: 'FEntity_FEntryID',
      org: 'FSaleOrgId',
      qty: 'FRealQty',
      source: 'FSOEntryId',
    }),
  ],
  subcontract: [
    stage('subcontract', '委外订单', 'SUB_SUBREQORDER', {
      entry: 'FTreeEntity_FEntryID',
      org: 'FSubOrgId',
    }),
    stage(
      'feed',
      '委外领料',
      'SUB_PickMtrl',
      {
        entry: 'FEntity_FEntryID',
        org: 'FSubOrgId',
        qty: 'FActualQty',
        source: 'FSubReqEntryID',
      },
      { components: true },
    ),
    stage(
      'subReturn',
      '委外退料',
      'SUB_ReturnMtrl',
      {
        entry: 'FEntity_FEntryID',
        org: 'FSubOrgId',
        qty: 'FQty',
        source: 'FSubReqEntryID',
      },
      { components: true },
    ),
    stage('subIn', '委外入库', 'STK_InStock', {
      entry: 'FInStockEntry_FEntryID',
      org: 'FStockOrgId',
      qty: 'FRealQty',
      source: 'FSubReqEntryID',
    }),
  ],
};
export const traceFields: Record<string, string> = {
  org: '组织内码',
  entry: '本单分录内码',
  qty: '数量',
  item: '物料编码',
  unit: '单位',
  bill: '单号',
  date: '日期',
  fid: '单据内码',
  status: '审核状态',
  cancel: '作废状态',
  source: '关联订单分录内码',
};
export function traceStep(
  step: Step,
  edits = useOffice.getState().book.mapping['trace-' + step.id] ?? {},
) {
  const form = edits.form || step.form,
    fields = { ...step.fields };
  for (const k of Object.keys(fields)) if (edits[k]) fields[k] = edits[k];
  if (!/^[\w]{1,100}$/.test(form) || !Object.values(fields).every(safeKey))
    throw new Error('请检查表单或字段标识');
  if (
    fields.source &&
    !step.parent &&
    fields.entry.toLowerCase() === fields.source.toLowerCase()
  )
    throw new Error('来源分录不能使用本单分录');
  return { ...step, fields, form };
}
const currentOrg = () => {
  const s = useKingdeeStore.getState();
  if (
    !s.sessionId ||
    !s.orgId ||
    !Number.isSafeInteger(s.orgId) ||
    s.orgId <= 0
  )
    throw new Error('请先连接金蝶，确认登录组织');
  return s.orgId;
};
export function traceKeys(entry: string, ids: string[]) {
  if (
    !safeKey(entry) ||
    !ids.length ||
    ids.some((id) => !/^\d{1,24}$/.test(id) || /^0+$/.test(id))
  )
    throw new Error('来源分录内码无效');
  return entry + ' IN (' + [...new Set(ids)].join(',') + ')';
}
async function fetchLines(
  step: Step,
  where: string,
  signal: AbortSignal,
  source = true,
  verifyEnd = false,
) {
  const org = currentOrg(),
    m = step.fields;
  const cols = Object.keys(m).filter((k) => k !== 'source' || source);
  const fields = Array.from(new Set(cols.map((c) => m[c])));
  const raw = await completeQuery(
    (v) => kingdeeApi.queryBill(v),
    step.form,
    m.org + ' = ' + org + ' AND (' + where + ')',
    fields.join(','),
    signal,
    verifyEnd,
  );
  const seen = new Set<string>();
  return raw.map((r) => {
    if (!Array.isArray(r) || r.length !== fields.length)
      throw new Error('单据返回列数不一致');
    const v = Object.fromEntries(
      cols.map((c) => [c, cellText(r[fields.indexOf(m[c])]).trim()]),
    );
    if (
      v.org !== String(org) ||
      !v.item ||
      !v.bill ||
      !v.fid ||
      !v.unit ||
      !v.status ||
      !v.cancel
    )
      throw new Error('组织、物料、单位或单据状态待确认');
    traceKeys(m.entry, [v.entry]);
    const id = key(step.id, v.org, v.fid, v.entry);
    if (seen.has(id)) throw new Error('出现重复分录，请核对来源字段');
    seen.add(id);
    const qty = numberValue(v.qty);
    if (qty == null) throw new Error('缺失数量，需核对字段');
    return {
      id,
      org: v.org,
      bill: v.bill,
      fid: v.fid,
      entry: v.entry,
      item: v.item,
      date: iso(v.date),
      qty,
      unit: v.unit,
      ...(m.sourceTable ? requestReference(v) : { source: v.source }),
      status:
        v.cancel === 'B'
          ? '已作废'
          : v.cancel === 'A' && v.status === 'C'
            ? '已审核'
            : '待核对 ' + v.status + ' / ' + v.cancel,
      stage: step.name,
    } as LinkedLine;
  });
}
export function verifyLinks(
  orders: LinkedLine[],
  rows: Line[],
  parent = false,
  components = false,
) {
  const dict = new Map<string, Set<string>>();
  const requests = new Map<string, string>();
  for (const r of orders) {
    const code = parent ? r.source : r.entry;
    if (!code || code === '0') continue;
    const k = key(r.org, code),
      material = dict.get(k) ?? new Set();
    if (!parent && material.size)
      throw new Error('订单分录内码重复，无法确认关联');
    if (!r.item) throw new Error('订单物料为空，无法确认关联');
    if (parent && r.sourceBillId) {
      if (requests.has(k) && requests.get(k) !== r.sourceBillId)
        throw new Error('同一采购申请分录指向多张原单');
      requests.set(k, r.sourceBillId);
    }
    material.add(r.item);
    dict.set(k, material);
  }
  return rows.map((r) => {
    const k = key(r.org, parent ? r.entry : r.source);
    if (requests.has(k) && requests.get(k) !== r.fid)
      throw new Error('采购申请的单据内码与订单来源不符');
    const m = dict.get(k);
    if (!m || !r.item || (!components && !m.has(r.item)))
      throw new Error('关联分录或物料与订单不符，已停止归并');
    return r;
  });
}
export type Trail = {
  stage: string;
  rows: Line[];
  warning?: string;
  form: string;
};
export async function traceOrder(
  flow: Flow,
  bill: string,
  signal: AbortSignal,
  verifyEnd = false,
) {
  const guard = queryGuard(signal);
  const [first, ...rest] = paths[flow],
    order = traceStep(first);
  if (!bill.trim() || bill.length > 120) throw new Error('请填写完整订单编号');
  const where = compileFilter({
    field: order.fields.bill,
    operator: 'eq',
    value: bill.trim(),
  });
  const lines = await fetchLines(order, where, signal, true, verifyEnd);
  guard();
  if (!lines.length) throw new Error('当前组织未找到该订单');
  if (
    lines.some((r) => r.bill.toLowerCase() !== bill.trim().toLowerCase()) ||
    new Set(lines.map((r) => r.fid)).size !== 1
  )
    throw new Error('返回单号不唯一，已停止关联');
  const result: Trail[] = [
    { stage: first.name, rows: lines, form: order.form },
  ];
  for (const step of rest) {
    guard();
    try {
      const target = traceStep(step);
      if (
        step.id === 'receive' &&
        !useOffice.getState().book.mapping['trace-receive']?.qty
      ) {
        const fields = await traceCatalog(target.form, signal);
        const received = fields.filter(
          (f) => f.name === '实收数量' || f.name === '实收数',
        );
        if (received.length !== 1)
          throw new Error('无法确认收料实收数量，请先核对字段映射');
        target.fields.qty = received[0].key;
      }
      const main = step.parent
        ? await fetchLines(
            {
              ...order,
              fields: {
                ...order.fields,
                source: target.fields.source,
                ...(target.fields.source.toLowerCase() ===
                requestLink.toLowerCase()
                  ? {
                      sourceTable: 'FPOOrderEntry_Link_FSTableName',
                      sourceBillId: 'FPOOrderEntry_Link_FSBillId',
                      sourceForm: 'FSrcBillTypeId',
                    }
                  : {}),
              },
            },
            where,
            signal,
            true,
            verifyEnd,
          )
        : lines;
      guard();
      if (step.parent) {
        const ids = new Set(lines.map((r) => r.id));
        if (main.length !== lines.length || main.some((r) => !ids.has(r.id)))
          throw new Error('两次查询间订单发生变化，请刷新');
      }
      const ids = Array.from(
        new Set(
          main
            .map((r) => (step.parent ? r.source! : r.entry))
            .filter((v) => v && v !== '0'),
        ),
      );
      const found: Line[] = [];
      for (let n = 0; n < ids.length; n += 80) {
        guard();
        const field = target.fields[step.parent ? 'entry' : 'source'];
        found.push(
          ...(await fetchLines(
            target,
            traceKeys(field, ids.slice(n, n + 80)),
            signal,
            !step.parent,
            verifyEnd,
          )),
        );
      }
      const rows = verifyLinks(main, found, step.parent, step.components);
      if (step.parent)
        for (const r of rows)
          r.source = main
            .filter((o) => o.source === r.entry)
            .map((o) => o.entry)
            .join('、');
      const warning =
        step.parent && main.some((r) => !r.source || r.source === '0')
          ? '部分行没有可核实的采购申请来源，已跳过'
          : step.parent && found.length < ids.length
            ? '部分申请未在本组织权限内查到，请核对原单'
            : undefined;
      result.push({ stage: step.name, rows, warning, form: target.form });
    } catch (e) {
      guard();
      result.push({
        stage: step.name,
        rows: [],
        warning: message(e),
        form: step.form,
      });
    }
  }
  guard();
  return result;
}
export async function traceCatalog(form: string, signal: AbortSignal) {
  if (!/^[\w]{1,100}$/.test(form)) throw new Error('请检查表单标识');
  const m = await loadCatalog(form, (v) => kingdeeApi.queryMetadata(v, signal));
  return m.fields.filter((f) => safeKey(f.key));
}
export type SearchHit = {
  type: string;
  code: string;
  name: string;
  url: string;
};
export async function searchKingdee(
  q: string,
  signal: AbortSignal,
  types: string[],
) {
  const org = currentOrg(),
    guard = queryGuard(signal);
  const hits: SearchHit[] = [],
    warnings: string[] = [];
  const value = q.trim();
  if (!value || value.length > 100 || /[%[\]]/.test(value))
    throw new Error('请填写可检索的编号或名称，不支持通配符');
  for (const id of types) {
    guard();
    try {
      const mat = id === 'material',
        master = mat || id === 'supplier';
      const order = master ? undefined : traceStep(paths[id as Flow][0]);
      const code = order?.fields.bill ?? 'FNumber',
        name = master ? 'FName' : order!.fields.date;
      const orgKey = order?.fields.org ?? 'FUseOrgId';
      const where = (master ? [code, name] : [code])
        .map((field) => compileFilter({ field, value, operator: 'contains' }))
        .join(' OR ');
      const res = await kingdeeApi.queryBill({
        formId: order?.form ?? (mat ? 'BD_MATERIAL' : 'BD_SUPPLIER'),
        filterString: orgKey + ' = ' + org + ' AND (' + where + ')',
        fieldKeys: [code, name, orgKey].join(','),
        topCount: 101,
        signal,
      });
      guard();
      const label = order?.name ?? (mat ? '物料' : '供应商');
      if (res.truncated || res.rows.length > 100)
        warnings.push(label + ' 仅展示前 100 条，请缩小范围');
      const unique = new Set<string>();
      for (const row of res.rows.slice(0, 100)) {
        if (!Array.isArray(row) || cellText(row[2]) !== String(org))
          throw new Error('返回组织不一致');
        const number = cellText(row[0]),
          desc = cellText(row[1]);
        if (
          !number ||
          unique.has(number) ||
          ![number, master ? desc : ''].some((s) =>
            s.toLowerCase().includes(value.toLowerCase()),
          )
        )
          continue;
        hits.push({
          type: label,
          code: number,
          name: desc,
          url: master ? '/work/' + id : '/work/trace/' + id,
        });
        unique.add(number);
      }
    } catch (e) {
      guard();
      warnings.push(id + ' · ' + message(e));
    }
  }
  guard();
  return { hits, warnings };
}
