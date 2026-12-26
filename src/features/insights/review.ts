import { kingdeeApi } from '@/apis/kingdee/api';
import { queryGuard } from '@/apis/kingdee/pagination';
import { businessDay } from '@/lib/businessDate';
import { useKingdeeStore } from '@/store/useKingdeeStore';
import {
  aggregate,
  cellText,
  compileFilters,
  fieldKeys,
} from '../analysis/model';
import { orgFilter } from '../analysis/sourceRules';
import { BOARD_TEMPLATES } from '../analysis/templates';
import { useOffice } from '../office/book';
import type { Sheet } from '../office/files';
import { discrepancy } from './controls';
import { rangeFor } from './dates';
import { dimensionKey, group, type Line } from './lines';
import { buildQuery, checkProfile, parseRows, prepareRows } from './read';
import {
  defaultSettings,
  catalog,
  insightId,
  subjects,
  type Subject,
} from './registry';
import { sampleData } from './sample';
import { caption, profiles, type Field, type Mapping } from './sources';
import { analyze } from './stats';

export const reviewOptions = [
  ...subjects
    .filter((id) => !!profiles[id])
    .map((id) => ({ id, name: catalog[id].name, source: catalog[id].source })),
  ...BOARD_TEMPLATES.map((t) => ({
    id: t.id,
    name: t.name,
    source: t.build().datasets.length + ' 组图表查询',
  })),
];
export type ReviewResult = {
  id: string;
  name: string;
  source: string;
  state: '已抽查' | '待核对' | '无样本' | '未通过';
  count: number;
  issues: number;
  checks: string[];
  keys?: string[];
};
export const rules: Partial<Record<Subject, string>> = {
  stock: '逐行比对基本库存减预留与系统可用量，抽查正库存。',
  expiry: '只读有效期范围内、有正库存的行，核对生产日和有效期。',
  receipts: '实收减入库，检查反向差额及未关闭行。',
  quality: '合格数加不合格数对照检验数。',
  packages: '申请减已入库对照未入库，入库中数量不重复扣除。',
  requests: '申请量减订单量对照剩余量，检查关联量与订单量。',
  subcontract: '委外数量减入库量对照未入库量，区分业务状态。',
  feeding: '委外数量减入库量对照未入库量，检查领料状态。',
  receivable: '收款分期金额减已核销对照未核销，按币别分列。',
  payable: '付款分期金额减已核销对照未核销，按币别分列。',
  spend: '用分录不含税金额加税额核对含税金额。按币别隔离，按分录核对。',
  prices:
    '按计价数量乘含税单价交叉核对分录含税金额。折扣、舍入或计价单位换算都可能产生差额。',
  variance: '逐行核对实收和入库方向，区分退料。',
};
const build = (
  id: string,
  values: Omit<ReviewResult, 'id' | 'name' | 'source'>,
): ReviewResult => {
  const option = reviewOptions.find((o) => o.id === id);
  if (!option) throw new Error('未知核对项目');
  return { ...option, ...values };
};
export function assess(id: Subject, rows: Line[], today: string, raw = true) {
  const counts = new Map<string, number>();
  function flag(message: string) {
    counts.set(message, (counts.get(message) ?? 0) + 1);
  }
  const ids = new Set<string>();
  let issues = 0,
    checkedTax = 0,
    checkedPrice = 0;
  for (const row of rows) {
    const reasons: string[] = [];
    if (ids.has(row.id)) reasons.push('重复分录');
    ids.add(row.id);
    const mismatch = discrepancy(id, row);
    if (mismatch) reasons.push(mismatch);
    if (id === 'expiry' && !row.date)
      reasons.push('缺少生产日期，无法核对生产日');
    if (id === 'expiry' && row.due && row.date > row.due)
      reasons.push('生产日期晚于有效期');
    if (id === 'receipts' && row.qty! < row.stocked!)
      reasons.push('入库大于实收');
    if (id === 'variance' && row.received! < row.stocked!)
      reasons.push('入库大于收料');
    if ((id === 'feeding' || id === 'subcontract') && !row.vendor)
      reasons.push('未指定加工商');
    if (
      id === 'feeding' &&
      ![
        '1',
        '2',
        '3',
        '4',
        '未领料',
        '部分领料',
        '全部领料',
        '超额领料',
      ].includes(row.picking ?? '')
    )
      reasons.push('领料状态未识别');
    if ((id === 'spend' || id === 'prices') && row.amount != null) {
      if (row.netAmount != null && row.taxAmount != null) {
        checkedTax++;
        if (Math.abs(row.netAmount + row.taxAmount - row.amount) > 0.005001)
          reasons.push('未税金额加税额与含税金额不符');
      }
      if (id === 'prices' && row.priceQty != null && row.taxPrice != null) {
        checkedPrice++;
        if (Math.abs(row.priceQty * row.taxPrice - row.amount) > 0.005001)
          reasons.push('含税单价乘计价数量与含税金额不同，请核对折扣及舍入');
      }
    }
    if (id === 'prices' && (row.qty! <= 0 || row.amount! <= 0))
      reasons.push('数量或含税金额不适合比价');
    if (reasons.length) issues++;
    reasons.forEach(flag);
  }
  const checks = [...counts].map(([reason, n]) => reason + ' ' + n + ' 行');
  if ((id === 'spend' || id === 'prices') && rows.length) {
    checks.push(
      '价税合计交叉核对 ' +
        checkedTax +
        ' / ' +
        rows.length +
        ' 行，缺少对照字段的行不参与。',
    );
    if (id === 'prices')
      checks.push(
        '含税单价与计价数量核对 ' +
          checkedPrice +
          ' / ' +
          rows.length +
          ' 行。',
      );
  }
  if (id === 'payable' || id === 'receivable') {
    const shifted = rows.filter((r) => r.billDue && r.billDue !== r.due).length;
    if (shifted) checks.push(shifted + ' 行与表头日期不同，采用分期到期日');
  }
  if (!issues && rows.length) {
    const o = defaultSettings(id),
      range = rangeFor(o, today);
    const prepared = raw ? prepareRows(id, rows, undefined, {}, today) : rows;
    const groups = group(prepared, (r) => dimensionKey(id, r));
    for (const lines of groups.values()) {
      const stats = analyze(
        {
          id,
          rows: lines,
          range,
          at: Date.now(),
          source: catalog[id].source,
          notes: [],
        },
        o,
        today,
      );
      if (
        stats.metrics.some((k) => k.value != null && !Number.isFinite(k.value))
      )
        throw new Error('数值无效');
    }
    checks.push('分录与字段已检查，形成 ' + groups.size + ' 个可比组');
  }
  if (!rows.length) checks.push('默认范围内无记录，尚未验证数值');
  return build(id, {
    state: issues ? '待核对' : rows.length ? '已抽查' : '无样本',
    count: rows.length,
    issues,
    checks,
  });
}
export function demoReview(id: Subject, today: string) {
  const sample = sampleData(id, today);
  if (sample.stockSources)
    return assess(id, Array.from(sample.stockSources.values()).flat(), today);
  const rows = sample.rows.map((r) => ({ ...r }));
  if (id === 'packages' && rows[0]) rows[0].balance = 1;
  return assess(id, rows, today, false);
}
async function legacyReview(
  id: string,
  org: number,
  limit: number,
  signal: AbortSignal,
) {
  const template = BOARD_TEMPLATES.find((t) => t.id === id)!;
  let count = 0,
    issues = 0,
    empty = 0;
  const list = template.build().datasets;
  const check = queryGuard(signal),
    now = new Date();
  for (const d of list) {
    check();
    const scoped = orgFilter(d.formId, { role: 'purchase', id: org });
    const keys = fieldKeys(d).split(',');
    const originalWidth = keys.length,
      orgKey = scoped[0].field;
    let orgIndex = keys.findIndex(
      (k) => k.toLowerCase() === orgKey.toLowerCase(),
    );
    if (orgIndex < 0) orgIndex = keys.push(orgKey) - 1;
    const filter = compileFilters([...d.filters, ...scoped], now);
    const { rows } = await kingdeeApi.queryBill({
      formId: d.formId,
      fieldKeys: keys.join(','),
      filterString: filter,
      topCount: limit,
      signal,
    });
    check();
    if (rows.length > limit) throw new Error('抽查超过上限');
    const verified = rows.map((row) => {
      if (!Array.isArray(row) || row.length !== keys.length)
        throw new Error('返回列不完整');
      if (cellText(row[orgIndex]).trim() !== String(org))
        throw new Error('组织不符');
      return row.slice(0, originalWidth);
    });
    if (!verified.length) empty++;
    const result = aggregate(verified, d, now);
    count += rows.length;
    issues += result.problem ? rows.length : result.skipped;
  }
  return build(id, {
    state: issues ? '待核对' : count ? '已抽查' : '无样本',
    count,
    issues,
    checks: [
      list.length + ' 组图表已查询，' + empty + ' 组无样本。样本数按查询累计。',
      ...(issues ? ['存在跳过的记录或不可合并的指标，请在原图表核对。'] : []),
    ],
  });
}
export async function reviewOne(
  id: string,
  limit: number,
  signal: AbortSignal,
): Promise<ReviewResult> {
  const check = queryGuard(signal);
  const { orgId, sessionId } = useKingdeeStore.getState();
  if (
    !sessionId ||
    orgId == null ||
    !Number.isSafeInteger(orgId) ||
    orgId <= 0 ||
    !useOffice.getState().ready
  )
    throw new Error('当前组织或工作区尚未就绪');
  if (![10, 30, 50].includes(limit)) throw new Error('抽样行数无效');
  const sub = insightId(id);
  check();
  try {
    if (!sub) return await legacyReview(id, orgId, limit, signal);
    const config = await checkProfile(sub, signal);
    check();
    if (!config) throw new Error('本地来源');
    const { missing } = config;
    const p = { ...config.p, optional: [...config.p.optional] },
      fields: Mapping = { ...config.fields };
    // 对照项仅在抽查中读取，常规看板不扩大取数范围。
    if (
      (sub === 'spend' || sub === 'prices') &&
      p.form.toUpperCase() === 'PUR_PURCHASEORDER'
    ) {
      const controls: Mapping = {
        netAmount: 'FEntryAmount',
        taxAmount: 'FEntryTaxAmount',
        ...(sub === 'prices'
          ? { taxPrice: 'FTaxPrice', priceQty: 'FPriceUnitQty' }
          : {}),
      };
      for (const [key, field] of Object.entries(controls) as [
        Field,
        string,
      ][]) {
        const f = config.meta.fields.find(
          (f) => f.key.toLowerCase() === field.toLowerCase(),
        );
        if (f && !/^(?:FBillHead|FOrderActualPaySubEntity)$/i.test(f.entity)) {
          fields[key] = f.key;
          p.optional.push(key);
        }
      }
    }
    const keys = Object.entries(fields).map(
      ([k, v]) => caption(sub, k as Field) + ' · ' + v,
    );
    if (missing.length)
      return build(id, {
        state: '未通过',
        count: 0,
        issues: 0,
        checks: ['未找到 ' + missing.map((k) => caption(sub, k)).join('、')],
        keys,
      });
    const today = businessDay(),
      options = defaultSettings(sub);
    const q = buildQuery(p, fields, rangeFor(options, today), orgId);
    const filterString =
      q.filterString + (sub === 'stock' ? ' AND ' + fields.qty + ' > 0' : '');
    const { rows } = await kingdeeApi.queryBill({
      formId: p.form,
      fieldKeys: q.fieldKeys,
      filterString,
      topCount: limit,
      signal,
    });
    check();
    if (rows.length > limit) throw new Error('抽查超过上限');
    const parsed = parseRows(sub, p, fields, q.keys, rows, today);
    if (parsed.some((r) => r.org !== String(orgId)))
      return build(id, {
        state: '未通过',
        count: parsed.length,
        issues: parsed.length,
        checks: ['组织不符，已阻断汇总'],
        keys,
      });
    const summary = assess(sub, parsed, today);
    if (config.optional.length)
      summary.checks.push(
        '来源缺少可选字段 ' +
          config.optional.map((k) => caption(sub, k)).join('、'),
      );
    return { ...summary, keys };
  } catch (e) {
    check();
    // 服务端错误可能回显单据、过滤条件或人员信息，只保留固定诊断。
    const t = e instanceof Error ? e.message : '';
    const reason =
      t === '组织不符'
        ? '组织不符，已阻断汇总'
        : t === '抽查超过上限'
          ? '来源返回超出抽查上限，已阻断汇总'
          : /重复/.test(t)
            ? '存在重复分录，请检查关联字段'
            : /分期/.test(t)
              ? '到期日和余额未取自同一分期'
              : /缺失|日期|数值|合理|无效/.test(t)
                ? '关键字段缺失、类型或数值异常'
                : '请核对来源、字段权限或服务连接';
    return build(id, {
      state: '未通过',
      count: 0,
      issues: 0,
      checks: [reason],
    });
  }
}
export function reviewSheets(
  data: ReviewResult[],
  demo: boolean,
  at: string,
  limit: number,
): Sheet[] {
  return [
    {
      name: '核对摘要',
      rows: [
        [
          '类型',
          '时间',
          '模板',
          '来源',
          '每组上限',
          '状态',
          '样本行',
          '待核对行',
          '核对结果',
        ],
        ...data.map((d) => [
          demo ? '虚构演示' : '只读抽查',
          at,
          d.name,
          d.source,
          demo ? null : limit,
          d.state,
          d.count,
          d.issues,
          d.checks.join(' / '),
        ]),
      ],
    },
  ];
}
