import { kingdeeApi } from '@/apis/kingdee/api';
import {
  completeQuery,
  queryGuard,
  QUERY_BUDGET,
} from '@/apis/kingdee/pagination';
import { useKingdeeStore } from '@/store/useKingdeeStore';
import { cellText } from '../analysis/model';
import type { CatalogField } from '../analysis/catalog';
import { readData } from '../insights/read';
import { defaultSettings, type Subject } from '../insights/registry';
import { move } from '../insights/dates';
import { safeKey } from '../insights/sources';
import { message, useOffice } from '../office/book';
import { traceCatalog, traceKeys, traceOrder } from '../office/trace';
import { key } from '../insights/lines';
import { fromTrace } from './chain';
import { checkTrade, type TradeOptions } from './trade';
import { family, type Operation } from './catalog';
import {
  createBook,
  fields,
  selectedTables,
  optionalLive,
  ref,
  stockId,
  columnName,
  primary,
  primaryRow,
  type TableId,
  type Row,
  type Book,
  type Column,
} from './model';
import { normalizeRow, validateTable } from './workbook';

export type Mapping = Record<string, string>;
export const mappingKey = (t: TableId) => 'operations-' + t;
export const liveTables = (op: Operation) =>
  selectedTables(op).filter((t) => optionalLive.includes(t));
export const financial = (t: TableId) => t === 'payables' || t === 'payments';
export function mappingFields(t: TableId) {
  const base = fields[t].columns.map((k) => ({
    key: k as string,
    label: columnName(t, k),
    required: fields[t].required.includes(k),
  }));
  if (financial(t))
    base.push({ key: 'cancel', label: '作废状态', required: true });
  else if (t !== 'locations' && t !== 'policy')
    base.push(
      { key: 'approved', label: '审核状态', required: true },
      { key: 'cancel', label: '作废状态', required: true },
    );
  return base;
}
export function catalogOptions(meta: CatalogField[]) {
  const out = new Map<string, string>();
  for (const f of meta) {
    if (!safeKey(f.key)) continue;
    out.set(f.key, f.name);
    if (f.kind === 'lookup' || f.lookupFormId) {
      for (const [suffix, label] of [
        ['FName', '名称'],
        ['FNumber', '编码'],
        ['FSpecification', '规格'],
      ])
        if (safeKey(f.key + '.' + suffix))
          out.set(f.key + '.' + suffix, f.name + ' · ' + label);
    }
    if (
      f.entity &&
      f.entity.toLowerCase() !== 'fbillhead' &&
      safeKey(f.entity + '_FEntryID')
    )
      out.set(f.entity + '_FEntryID', f.entity + ' · 分录内码');
  }
  return out;
}
export const kindNames = (t: TableId) =>
  t === 'moves'
    ? ['入库', '退回入库', '消耗', '其他出库']
    : t === 'offers'
      ? ['报价', '合同']
      : [];
function kindCodes(t: TableId, m: Mapping) {
  const lookup = new Map<string, string>();
  for (const value of kindNames(t)) {
    const codes = [value, ...(m['code-' + value] ?? '').split(/[,，]/)]
      .map((s) => s.trim())
      .filter(Boolean);
    for (const code of codes) {
      if (code.length > 100 || /[\r\n]/.test(code))
        throw new Error('业务类型代码无效');
      if (lookup.has(code) && lookup.get(code) !== value)
        throw new Error('同一来源代码不能对应多个业务类型');
      lookup.set(code, value);
    }
  }
  return lookup;
}
export function checkMapping(t: TableId, m: Mapping, meta?: CatalogField[]) {
  if (
    !optionalLive.includes(t) ||
    !/^[A-Za-z_][A-Za-z0-9_]{0,99}$/.test(m.form ?? '')
  )
    throw new Error('请核对表单标识');
  kindCodes(t, m);
  const available = meta ? catalogOptions(meta) : undefined;
  const used = new Set<string>();
  for (const f of mappingFields(t)) {
    const name = m[f.key];
    if (!name && !f.required) continue;
    if (!name || !safeKey(name))
      throw new Error('请填写有效的' + f.label + '字段标识');
    if (available && !available.has(name))
      throw new Error('在表单元数据中找不到' + f.label + '对应的字段 ' + name);
    const id = name.toLowerCase();
    if (used.has(id))
      throw new Error('同一字段不能重复用于不同口径，请检查' + f.label);
    used.add(id);
  }
}

async function fetchExtension(
  t: TableId,
  m: Mapping,
  data: Book,
  org: number,
  signal: AbortSignal,
  period: number,
  verifyEnd = false,
) {
  const guard = queryGuard(signal);
  checkMapping(t, m);
  const columns = mappingFields(t)
    .filter((f) => m[f.key])
    .map((f) => f.key);
  const keys = columns.map((k) => m[k]);
  const filters = [m.org + ' = ' + org];
  const rows: Row[] = [];
  if (columns.includes('approved')) filters.push(m.approved + " = 'C'");
  if (columns.includes('cancel') && !financial(t))
    filters.push(m.cancel + " = 'A'");
  const codeMap = kindCodes(t, m);
  const startByItem = new Map<string, string>();
  if (t === 'moves') {
    let start = '';
    const stocks = new Set(data.tables.stock?.map(stockId));
    for (const row of data.tables.policy ?? []) {
      if (!row.date || row.date > data.day || !stocks.has(stockId(row)))
        continue;
      startByItem.set(stockId(row), row.date);
      if (!start || start > row.date) start = row.date;
    }
    if (!start)
      throw new Error(
        '当前库存没有匹配的流水开始日，已跳过读取。请先配置库存参数或使用补充表。',
      );
    filters.push(m.date + " >= '" + move(start, 0) + "'");
    filters.push(m.date + " < '" + move(data.day, 1) + "'");
  }
  if (t === 'offers')
    filters.push(
      m.date + " < '" + move(data.day, 1) + "'",
      m.due + " >= '" + move(data.day, 1 - period) + "'",
    );
  if (t === 'incoming') filters.push(m.qty + ' > 0');
  const parentIds = new Set<string>();
  let excluded = 0,
    readCount = 0;
  const where: string[] = [];
  if (financial(t)) {
    const upstream =
      (t === 'payables'
        ? data.tables.steps?.filter(
            (r) => r.stage === '采购订单' || r.stage === '采购入库',
          )
        : data.tables.payables) ?? [];
    for (const r of upstream) parentIds.add(ref(r));
    const ids = [...new Set(upstream.map((r) => r.fid))];
    if (!ids.length) throw new Error('没有对应上游分录，已跳过查询');
    for (let i = 0; i < ids.length; i += 80)
      where.push(
        [...filters, traceKeys(m.parentFid, ids.slice(i, i + 80))].join(
          ' AND ',
        ),
      );
  } else where.push(filters.join(' AND '));
  const metadata = await traceCatalog(m.form, signal);
  guard();
  checkMapping(t, m, metadata);
  for (const filter of where) {
    guard();
    const records = await completeQuery(
      (v) => kingdeeApi.queryBill(v),
      m.form,
      filter,
      keys.join(','),
      signal,
      verifyEnd,
    );
    guard();
    readCount += records.length;
    if (readCount > QUERY_BUDGET)
      throw new Error('超出单表读取上限，请缩小数据范围');
    for (const record of records) {
      if (!Array.isArray(record) || record.length !== columns.length)
        throw new Error('返回列与映射不一致');
      const values: Mapping = {};
      columns.forEach((k, i) => {
        if (
          typeof record[i] === 'number' &&
          !Number.isSafeInteger(record[i]) &&
          ['fid', 'entry', 'parentFid', 'parentEntry', 'org'].includes(k)
        )
          throw new Error('内码无法精确识别');
        values[k] = cellText(record[i]).trim();
      });
      if (values.org !== String(org)) throw new Error('返回数据超出当前组织');
      if (financial(t)) {
        if (values.cancel === 'B') values.status = '已作废';
        else if (values.cancel !== 'A') values.status = '待核对';
        const mapping = useOffice.getState().book.mapping;
        const names = new Map([
          [
            (
              mapping['trace-purchase']?.form || 'PUR_PurchaseOrder'
            ).toUpperCase(),
            '采购订单',
          ],
          [
            (mapping['trace-instock']?.form || 'STK_InStock').toUpperCase(),
            '采购入库',
          ],
          [
            (
              mapping[mappingKey('payables')]?.form || 'AP_Payable'
            ).toUpperCase(),
            '应付分录',
          ],
        ]);
        values.parent =
          names.get(values.parent?.toUpperCase()) ?? values.parent;
        if (
          !parentIds.has(
            key(
              values.org,
              values.parent,
              values.parentFid,
              values.parentEntry,
            ),
          )
        ) {
          excluded++;
          continue;
        }
        if (!['已作废', '已审核', 'C'].includes(values.status))
          values.status = '待核对';
      } else if (
        columns.includes('approved') &&
        (values.approved !== 'C' || values.cancel !== 'A')
      )
        throw new Error('结果包含未审核或作废的记录');
      if (values.kind) values.kind = codeMap.get(values.kind) ?? values.kind;
      const row = normalizeRow(t, values as Partial<Record<Column, string>>);
      if ((financial(t) || t === 'moves') && row.date > data.day)
        throw new Error('存在快照日以后的业务日期');
      if (
        t === 'offers' &&
        (row.date > data.day || row.due! < move(data.day, 1 - period))
      )
        continue;
      if (t === 'moves' && row.date < (startByItem.get(stockId(row)) ?? ''))
        continue;
      rows.push(row);
    }
  }
  if (excluded && verifyEnd)
    throw new Error(
      fields[t].title + ' 有 ' + excluded + ' 行来源不匹配，无法确认分摊范围',
    );
  if (excluded)
    data.notes.push(
      fields[t].title +
        ' 有 ' +
        excluded +
        ' 条返回行无法匹配当前上游环节及分录内码，已排除。',
    );
  return validateTable(t, rows);
}
export async function liveBook(
  op: Operation,
  today: string,
  bill: string,
  o: TradeOptions,
  signal: AbortSignal,
  verifyEnd = false,
) {
  const guard = queryGuard(signal),
    state = useKingdeeStore.getState(),
    office = useOffice.getState();
  const org = state.orgId;
  if (
    !office.ready ||
    !state.sessionId ||
    !org ||
    !Number.isSafeInteger(org) ||
    org <= 0
  )
    throw new Error('请先登录并确认当前组织和本机配置');
  guard();
  const data = createBook(today, '金蝶');
  const tabs = selectedTables(op);
  const attach = async (t: TableId, fn: () => Promise<Row[]>) => {
    try {
      const rows = await fn();
      guard();
      if (rows.some((r) => r.org !== String(org)))
        throw new Error('来源组织与登录组织不一致');
      data.tables[t] = validateTable(t, rows);
    } catch (e) {
      guard();
      if (op !== 'supplierRisk' && t === primary(family(op))) throw e;
      data.notes.push(fields[t].title + ' 未接入 · ' + message(e));
    }
  };
  if (family(op) === 'inventory') {
    await attach('stock', async () => {
      const report = await readData(defaultSettings('stock'), signal, {
        today,
        verifyEnd,
      });
      data.notes.push(...report.notes);
      return report.rows.flatMap((r) => {
        const stock = report.stockSources?.get(r.id);
        if (!stock?.length) throw new Error('缺少库存底行，停止汇总');
        return stock.map((s) => ({ ...s, threshold: r.threshold }));
      });
    });
  } else if (op === 'procurement') {
    await attach('steps', async () => {
      const trail = await traceOrder('purchase', bill, signal, verifyEnd);
      for (const s of trail)
        if (s.warning) data.notes.push(s.stage + ' · ' + s.warning);
      data.unverified = trail.filter((s) => s.warning).map((s) => s.stage);
      return fromTrace(trail);
    });
  } else {
    checkTrade(o);
    const since = move(today, 1 - o.period - o.previous);
    const feeds: [TableId, Subject, string][] = [
      ['orders', 'prices', since],
      ['inspections', 'quality', move(today, 1 - o.period * 2)],
      ['refunds', 'returns', move(today, 1 - o.period)],
      ['delays', 'arrivals', '1900-01-01'],
    ];
    for (const [t, id, from] of feeds) {
      if (!tabs.includes(t)) continue;
      guard();
      await attach(t, async () => {
        const source = await readData(defaultSettings(id), signal, {
          today,
          range: { from, to: today },
          verifyEnd,
        });
        data.notes.push(
          ...source.notes.map((v) => fields[t].title + ' · ' + v),
        );
        return source.rows.map((r) =>
          normalizeRow(t, { ...r, qty: t === 'delays' ? r.balance : r.qty }),
        );
      });
    }
    data.notes.push(
      '成交读取自 ' +
        since +
        (tabs.includes('delays')
          ? '。交期按截至查询日未交完的采购分录核对。'
          : '。'),
    );
  }
  for (const t of liveTables(op)) {
    guard();
    const m = office.book.mapping[mappingKey(t)];
    if (m?.form)
      await attach(t, () =>
        fetchExtension(t, m, data, org, signal, o.period, verifyEnd),
      );
  }
  guard();
  if (
    office.book.mapping !== useOffice.getState().book.mapping &&
    JSON.stringify(office.book.mapping) !==
      JSON.stringify(useOffice.getState().book.mapping)
  )
    throw new Error('读取期间字段映射有变更，请重新查询');
  data.time = Date.now();
  return data;
}
export function supplement(data: Book, extra: Book, op: Operation) {
  if (data.source !== '金蝶' || extra.source !== '工作簿')
    throw new Error('补充表仅可用于当前金蝶查询，不支持混入示例');
  const org = primaryRow(data, op)?.org;
  if (data.day !== extra.day)
    throw new Error('补充表基准日与查询不一致，请重新读取');
  if (!org) throw new Error('没有可补充的主表记录');
  const tables = { ...data.tables };
  const added = new Set(data.supplemental);
  let changed = false;
  for (const t of liveTables(op)) {
    const rows = extra.tables[t];
    if (
      !rows ||
      (!rows.length && (tables[t] || !['incoming', 'moves'].includes(t)))
    )
      continue;
    if (rows.some((r) => r.org !== org)) throw new Error('补充表组织不符');
    if (tables[t]?.length && !added.has(t))
      throw new Error(fields[t].title + ' 已有金蝶数据，不能用文件覆盖');
    tables[t] = validateTable(t, rows);
    added.add(t);
    changed = true;
  }
  if (!changed) throw new Error('没有可用的补充数据');
  return { ...data, tables, supplemental: Array.from(added), time: Date.now() };
}
