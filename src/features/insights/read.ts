import { businessLine, discrepancy, stockGroup } from './controls';
import { kingdeeApi } from '@/apis/kingdee/api';
import { completeQuery, queryGuard } from '@/apis/kingdee/pagination';
import { businessDay } from '@/lib/businessDate';
import { createRecord, whenHydrated } from '@/lib/persistedRecord';
import { privateNamespace, useKingdeeStore } from '@/store/useKingdeeStore';
import { loadCatalog } from '../analysis/query';
import { compileFilter, cellText } from '../analysis/model';
import {
  actionLabels,
  stageLabels,
  pendingVerification,
  batchNamespace,
  readBatchHistory,
} from '../orders/batches';
import { batchLabels } from '../orders/types';
import { useOffice } from '../office/book';
import {
  type Field,
  type Mapping,
  type SourceProfile,
  profiles,
  caption,
  resolveFields,
  checkFields,
  extraFields,
  safeKey,
} from './sources';
import {
  key,
  numberValue,
  type DataSet,
  type Line,
  type Column,
  match,
  group,
} from './lines';
import { catalog, type InsightSettings, type Subject } from './registry';
import { type Range, iso, rangeFor, monthRange, move } from './dates';

const numeric = new Set<Field>([
  'qty',
  'amount',
  'received',
  'stocked',
  'returned',
  'balance',
  'inspected',
  'good',
  'bad',
  'threshold',
  'ordered',
  'inProcess',
  'reserved',
  'available',
  'picked',
  'scheduled',
  'settled',
  'netAmount',
  'taxAmount',
  'taxPrice',
  'priceQty',
]);
export function safetyKey(r: Line) {
  return key(r.org, r.owner, r.warehouse, r.item, r.spec, r.unit);
}
export function prepareResult(
  id: Subject,
  rows: Line[],
  threshold?: number,
  safety: Record<string, number> = {},
  today = businessDay(),
  basis?: InsightSettings['basis'],
): Pick<DataSet, 'rows' | 'stockSources'> {
  if (id === 'stock') {
    const stockSources = group(rows, safetyKey);
    const summaries = Array.from(stockSources, ([id, g]) => {
      const first = g[0];
      const limits = new Set(g.map((r) => r.threshold));
      const limit =
        safety[id] ??
        threshold ??
        (limits.size === 1 ? first.threshold : undefined);
      return {
        ...first,
        id,
        // 合并行没有单一的库存内码和分录，逐条标识只在来源核对中展示。
        bill: g.length > 1 ? g.length + ' 条库存' : first.bill,
        fid: '',
        entry: '',
        ...stockGroup(g, limit, basis === 'book'),
      };
    });
    return { rows: summaries, stockSources };
  }
  const out: Line[] = [];
  for (const r of rows) {
    if (id === 'variance') {
      const delta = Number((r.received! - r.stocked!).toPrecision(14));
      out.push({
        ...r,
        balance: delta,
        status: delta > 0 ? '收料待入库' : delta < 0 ? '反向差异' : '一致',
      });
    } else if (id === 'quality') {
      if (
        r.inspected! < 0 ||
        r.good! < 0 ||
        r.bad! < 0 ||
        r.good! > r.inspected! ||
        r.bad! > r.inspected!
      )
        throw new Error('检验数量或合格数量不合理，请核对检验单 ' + r.bill);
      out.push(r);
    } else if (id === 'prices') {
      if (r.qty! <= 0) continue;
      if (r.amount! <= 0)
        throw new Error('存在无有效含税金额的采购行，已暂停比价');
      out.push({ ...r, price: r.amount! / r.qty! });
    } else {
      const line = businessLine(id, r, today);
      if (line) out.push(line);
    }
  }
  return { rows: out };
}

export function prepareRows(...args: Parameters<typeof prepareResult>) {
  return prepareResult(...args).rows;
}
export function buildQuery(
  p: SourceProfile,
  m: Mapping,
  range: Range,
  org?: number,
) {
  if (Object.values(m).some((v) => v && !safeKey(v)))
    throw new Error('无效的字段标识');
  const clauses: string[] = [];
  for (const k of Object.keys(extraFields) as (keyof typeof extraFields)[]) {
    if (m[k])
      clauses.push(m[k] + " = '" + (k === 'approved' ? 'C' : 'A') + "'");
  }
  if (p.date !== 'none') {
    const k = m[p.date];
    if (!k) throw new Error('未找到日期字段');
    if (
      range.from !== '1900-01-01' ||
      p.kind === 'inventory' ||
      p.positive === 'amount'
    )
      clauses.push(k + " >= '" + iso(range.from) + "'");
    clauses.push(k + " < '" + move(range.to, 1) + "'");
  }
  if (org != null) {
    if (!m.org || !Number.isSafeInteger(org) || org <= 0)
      throw new Error('无法确认登录组织');
    clauses.push(m.org + ' = ' + org);
  }
  if (p.kind === 'open') clauses.push(m.balance + ' > 0');
  if (p.positive) {
    const key = m[p.positive];
    if (!key) throw new Error('缺少余额或库存筛选字段');
    clauses.push(key + ' > 0');
  }
  if (p.stages) {
    if (!m.stage || p.stages.some((s) => !/^[1-7]$/.test(s)))
      throw new Error('请检查委外业务状态');
    clauses.push(m.stage + " IN ('" + p.stages.join("','") + "')");
  }
  const keys = Array.from(
    new Set(
      Object.entries(m)
        .filter(([k]) => !(k in extraFields))
        .map(([, v]) => v!),
    ),
  );
  return {
    fieldKeys: keys.join(','),
    keys,
    filterString: clauses.join(' AND '),
  };
}
export function parseRows(
  id: Subject,
  profile: SourceProfile,
  fields: Mapping,
  keys: string[],
  data: unknown[],
  today: string,
) {
  const seen = new Set<string>();
  const columns = (Object.keys(fields) as Field[])
    .filter((k) => !(k in extraFields))
    .map((k) => [k as Column, keys.indexOf(fields[k]!)] as const);
  return data.map((raw) => {
    if (!Array.isArray(raw) || raw.length !== keys.length)
      throw new Error('返回列与字段清单不一致，已停止汇总');
    const values: Partial<Record<Column, string | number>> = {};
    for (const [k, i] of columns) {
      const text = cellText(raw[i]).trim();
      if (!text) {
        if (profile.optional.includes(k)) continue;
        throw new Error('存在缺失的' + caption(id, k) + '，请检查字段与权限');
      }
      values[k] = numeric.has(k)
        ? numberValue(text)
        : k === 'date' || k === 'due' || k === 'finished' || k === 'billDue'
          ? iso(text)
          : text;
    }
    if (values.fid === '0' || values.entry === '0' || values.org === '0')
      throw new Error('单据、分录或组织内码无效');
    const unique = key(id, values.org, values.fid, values.entry);
    if (seen.has(unique))
      throw new Error('出现重复单据分录，请核对分录字段与查询范围');
    seen.add(unique);
    return {
      bill: values.fid,
      entry: values.fid,
      date: id === 'expiry' ? '' : today,
      ...values,
      id: unique,
    } as Line;
  });
}
async function local(
  id: 'claims' | 'batches',
  range: Range,
  notes: string[],
  check: () => void,
) {
  const org = String(useKingdeeStore.getState().orgId ?? '当前组织');
  const lines: Line[] = [];
  if (id === 'batches') {
    await whenHydrated(batchNamespace());
    check();
    const { batches, error } = readBatchHistory();
    if (error) throw new Error(error);
    for (const batch of batches) {
      const date = businessDay(new Date(batch.createdAt));
      if (date < range.from || date > range.to) continue;
      for (const i of batch.items) {
        const attempts = i.attempts
          .map((a) => Date.parse(a.at))
          .filter(Number.isFinite);
        const last = attempts.at(-1);
        lines.push({
          id: key(id, batch.id, i.id),
          fid: batch.id,
          entry: i.id,
          bill: batch.filename,
          org,
          date,
          vendor: i.lines[0]?.supplier,
          category: batchLabels[batch.kind].title,
          stage: stageLabels[i.stage] + ' / ' + actionLabels[i.action],
          status: pendingVerification(i)
            ? '待核实'
            : {
                ready: '待处理',
                done: '完成',
                failed: '失败',
                replanned: '已转新草稿',
                sending: '处理中',
                unknown: '待核实',
              }[i.status],
          retries:
            i.attempts.length - new Set(i.attempts.map((a) => a.action)).size,
          duration:
            last == null
              ? undefined
              : Math.max(0, (last - Date.parse(batch.createdAt)) / 60000),
          remark: i.bills.map((b) => b.billNo).join('、'),
        });
      }
    }
  } else {
    const ns = privateNamespace('supplier-aftersale');
    await whenHydrated(ns);
    check();
    const { editableMonths } = await import('../supplier/aftersaleQuality');
    check();
    const months = editableMonths(createRecord(ns)).months;
    const available = monthRange(range),
      missing = available.filter((m) => !months.some((d) => m === d.month));
    if (missing.length)
      notes.push(
        '未导入月表 ' +
          missing.slice(0, 12).join('、') +
          (missing.length > 12 ? ' 等' : '') +
          '，仅汇总已导入月份',
      );
    for (const m of months) {
      if (!available.includes(m.month)) continue;
      const idx =
        m.sheet?.headers.findIndex((c) => c.trim() === '登记日期') ?? -1;
      m.events.forEach((e, i) => {
        const cell = m.sheet?.rows[i]?.[idx];
        let due: string | undefined;
        if (cell)
          try {
            const d = iso(cell);
            if (d.startsWith(m.month)) due = d;
          } catch {
            /* 历史月表只有月份时不估算超期 */
          }
        lines.push({
          id: key(id, m.month, i),
          fid: m.month,
          entry: String(i + 1),
          org,
          date: m.month,
          bill: m.month + ' / ' + (i + 1),
          due,
          vendorName: e.supplier,
          category: e.category,
          qty: e.quantity ?? undefined,
          status: e.pending ? '未结' : '已处理',
          amount: e.factoryPay ?? undefined,
          company: e.companyPay ?? undefined,
          currency: 'CNY',
          unit: '个',
          remark: e.issue,
        });
      });
    }
  }
  return lines;
}
export function profileOf(id: Subject, edits: Record<string, string> = {}) {
  const p = profiles[id];
  if (!p) return;
  if (!edits.form) return p;
  if (!/^[a-zA-Z_][a-zA-Z0-9_]{0,99}$/.test(edits.form))
    throw new Error('表单标识不正确');
  return { ...p, form: edits.form };
}
export async function checkProfile(
  id: Subject,
  signal: AbortSignal,
  edits = useOffice.getState().book.mapping[id] ?? {},
) {
  const p = profileOf(id, edits);
  if (!p) return;
  const meta = await loadCatalog(p.form, (f) =>
    kingdeeApi.queryMetadata(f, signal),
  );
  const resolved = resolveFields(id, meta, edits, p);
  return { p, meta, ...resolved };
}
export type Lookup = {
  by: 'item' | 'vendor' | 'bill';
  value: string;
  exact?: boolean;
};
export function lookupFilter(m: Mapping, { by, value, exact }: Lookup) {
  const v = value.trim();
  if (!v || v.length > 128 || Array.from(v).some((c) => c.charCodeAt(0) < 32))
    throw new Error('请输入有效的单号、物料或供应商');
  const cols = [
    m[by],
    ...(!exact && by !== 'bill'
      ? [by === 'item' ? m.itemName : m.vendorName]
      : []),
  ].filter((s): s is string => !!s && safeKey(s));
  if (!cols.length) throw new Error('未找到检索字段');
  return (
    '(' +
    cols
      .map((field) =>
        compileFilter({ field, value: v, operator: exact ? 'eq' : 'contains' }),
      )
      .join(' OR ') +
    ')'
  );
}
export async function readData(
  o: InsightSettings,
  signal: AbortSignal,
  opts: {
    today?: string;
    range?: Range;
    preview?: boolean;
    verifyEnd?: boolean;
    lookup?: Lookup;
    edits?: Record<string, string>;
  } = {},
): Promise<DataSet> {
  const check = queryGuard(signal),
    s = useKingdeeStore.getState(),
    today = opts.today ?? businessDay();
  if (!s.sessionId) throw new Error('请连接金蝶并确认当前身份');
  if (o.scope !== 'all' && !s.orgId)
    throw new Error('未确认当前组织，请重新登录或明确选择权限内全部组织');
  const range = opts.range ?? rangeFor(o, today),
    id = o.id,
    notes: string[] = [];
  const office = useOffice.getState();
  if (!office.ready) throw new Error('本机办公配置尚未加载');
  const resolved = await checkProfile(id, signal, opts.edits);
  check();
  let rows: Line[],
    stockSources: DataSet['stockSources'],
    source = catalog[id].source;
  if (resolved) {
    const { p, fields, optional } = resolved;
    checkFields(id, resolved);
    const q = buildQuery(
      p,
      fields,
      range,
      o.scope === 'all' ? undefined : s.orgId!,
    );
    if (opts.lookup)
      q.filterString = [q.filterString, lookupFilter(fields, opts.lookup)]
        .filter(Boolean)
        .join(' AND ');
    if (optional.length)
      notes.push(
        '来源未提供 ' + optional.map((k) => caption(id, k)).join('、'),
      );
    source += ' · ' + p.form;
    const raw = opts.preview
      ? (
          await kingdeeApi.queryBill({
            formId: p.form,
            fieldKeys: q.fieldKeys,
            filterString: q.filterString,
            topCount: 1,
            signal,
          })
        ).rows
      : await completeQuery(
          (v) => kingdeeApi.queryBill(v),
          p.form,
          q.filterString,
          q.fieldKeys,
          signal,
          opts.verifyEnd,
        );
    check();
    const parsed = parseRows(id, p, fields, q.keys, raw, today);
    if (parsed.some((r) => o.scope !== 'all' && r.org !== String(s.orgId)))
      throw new Error('来源组织与所选组织不一致，已暂停汇总');
    const lookup = opts.lookup;
    const selected = !lookup
      ? parsed
      : parsed.filter((r) => {
          const v = lookup.value.trim().toLowerCase(),
            code = r[lookup.by]?.toLowerCase();
          return lookup.exact
            ? code === v
            : code?.includes(v) ||
                (lookup.by === 'item'
                  ? r.itemName
                  : lookup.by === 'vendor'
                    ? r.vendorName
                    : ''
                )
                  ?.toLowerCase()
                  .includes(v);
        });
    if (
      (id === 'subcontract' || id === 'feeding') &&
      selected.some((r) => !r.vendor)
    )
      notes.push('部分委外计划尚未指定加工商，不生成供方草稿。');
    if (id === 'payable' || id === 'receivable') {
      const shifted = selected.filter(
        (r) => r.billDue && r.billDue !== r.due,
      ).length;
      if (shifted)
        notes.push(
          shifted + ' 行分期到期日与表头不同，已按分期日期计入到期日历。',
        );
    }
    const issues = group(
      selected.filter((r) => !!discrepancy(id, r)),
      (r) => discrepancy(id, r),
    );
    for (const [issue, affected] of issues)
      notes.push(affected.length + ' 行' + issue + '，请核对原始分录。');
    ({ rows, stockSources } = prepareResult(
      id,
      selected,
      o.threshold,
      office.book.safety,
      today,
      o.basis,
    ));
    if (id === 'stock' && o.basis === 'book')
      notes.push(
        '试算采用基本单位的账面库存减预留，未扣除冻结、质检、在途等影响。',
      );
    if (id === 'stock' && rows.some((r) => r.status === '可用量待核对'))
      notes.push('存在未确认的可用量，已暂停相关缺口计算。可选择按账面试算。');
    if (id === 'stock' && rows.some((r) => r.threshold == null))
      notes.push('部分库存没有安全量，或同组来源的安全量不一致');
  } else rows = await local(id as 'claims' | 'batches', range, notes, check);
  check();
  return {
    id,
    range,
    rows: match(rows, o.text, o.buyer),
    stockSources,
    notes,
    at: Date.now(),
    source,
  };
}
