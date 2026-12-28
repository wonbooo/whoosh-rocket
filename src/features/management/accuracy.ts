import { columnFormat, type ExcelFormat } from '@/lib/excelLayout';
import { IncompleteQueryError } from '@/apis/kingdee/pagination';
import { knownOptions } from '../analysis/enums';
import { numberValue } from '../insights/lines';
import { iso } from '../insights/dates';
import type { Grid } from '../office/workbooks';
import type { Sheet } from '../office/files';
import { sources } from '../scenarios/sources';
import type { Field } from '../scenarios/source';
import type { Scenario } from '../scenarios/definition';
import type { Run } from '../scenarios/run';
import { MappingError } from '../scenarios/plan';
import {
  labelOf,
  dated,
  grainOf,
  scopeText,
  sceneRange,
} from '../scenarios/settings';
import { notesFor, rangeText } from '../scenarios/output';
import type { AuditStamp } from './records';

export const stockId = 'biz-stock-check';
export const classifyError = (e: unknown): AuditStamp['state'] => {
  const s = e instanceof Error ? e.message : '';
  if (e instanceof IncompleteQueryError || /分页|数据不完整|重复分录/.test(s))
    return '读取不完整';
  if (/模块未启用|模块不可用/.test(s)) return '模块不可用';
  if (/权限受限/.test(s)) return '权限受限';
  if (e instanceof MappingError) return '字段待核';
  return '读取失败';
};
export function inspect(scene: Scenario, run: Run): AuditStamp {
  const count = run.perSource.reduce((a, r) => a + r.count, 0);
  const missing = scene.sources.filter(
    (id) => !run.perSource.some((x) => x.source === id && x.count),
  );
  const duplicate = new Set<string>();
  let repeated = 0;
  for (const r of run.rows) {
    const key = JSON.stringify([r.source, r.key]);
    if (duplicate.has(key)) repeated++;
    duplicate.add(key);
  }
  const issues = run.rows.filter((x) => x.attention).length;
  const incomplete =
    repeated > 0 ||
    count !== run.rows.length ||
    scene.sources.some((id) => !run.perSource.some((x) => x.source === id));
  return {
    id: scene.id,
    at: new Date().toISOString(),
    window: rangeText(scene, run),
    rows: run.rows.length,
    issues: issues + repeated,
    state: incomplete
      ? '读取不完整'
      : !count
        ? '未取到记录'
        : missing.length
          ? '来源缺行'
          : issues
            ? '业务待核'
            : '已取全页',
    note: incomplete
      ? '来源计数或行唯一性检查未通过，重复 ' + repeated + ' 行'
      : (missing.length
          ? '未取到记录的来源 · ' +
            missing.map((id) => sources[id].label).join('、')
          : '已按组织和主键读取，尚未比对独立报表') +
        ' · 排除无子项或作废 ' +
        run.omitted +
        ' 行',
  };
}
const audited = (mode: string) =>
  ['bill', 'register', 'master', 'voucher', 'draft'].includes(mode);
const auditLabel = (s: string) =>
  knownOptions('FDocumentStatus').find((x) => x.value === s)?.label ?? s;
const extra = ['frozen', 'testing', 'other'] as const;
const captions: Record<string, string> = {
  org: '组织内码',
  form: '来源表单',
  bill: '单号或编码',
  entry: '分录内码',
  date: '业务日期',
  frozen: '独立冻结量',
  testing: '独立待检量',
  other: '其他独立限制',
  asOf: '快照日',
};
export function ledgerColumns(scene: Scenario) {
  const stock = scene.id === stockId;
  const cols = [
    'org',
    ...(scene.sources.length > 1 ? ['form'] : []),
    'bill',
    ...(scene.sources.some((s) => audited(sources[s].mode)) ? ['audit'] : []),
    ...(!scene.header && scene.sources.some((id) => sources[id].entry)
      ? ['entry']
      : []),
    ...(dated(scene) ? ['date'] : stock ? ['asOf'] : []),
  ];
  const dims = [
    'item',
    'unit',
    'priceUnit',
    'currency',
    'book',
    'supplier',
    'customer',
    'warehouse',
    'owner',
    'keeper',
    'state',
    'lot',
    'spec',
    'shop',
    'buyer',
    'account',
    'subject',
    'department',
  ].filter(
    (k) =>
      scene.columns.includes(k) &&
      scene.sources.some((id) => sources[id].fields[k]?.kind !== 'number'),
  );
  const numbers = scene.columns.filter((k) =>
    scene.sources.some((id) => sources[id].fields[k]?.kind === 'number'),
  );
  const list = Array.from(
    new Set([...cols, ...dims, ...numbers, ...(stock ? extra : [])]),
  );
  const labels = list.map((k) => captions[k] ?? labelOf(scene, k));
  return list.map((k, i) => ({
    key: k,
    label:
      labels.indexOf(labels[i]) === labels.lastIndexOf(labels[i])
        ? labels[i]
        : labels[i] + ' (' + k + ')',
    numeric: numbers.includes(k) || extra.some((t) => t === k),
    independent: extra.some((t) => t === k),
  }));
}
export function applicationGrid(scene: Scenario, run: Run): Grid {
  const cols = ledgerColumns(scene);
  return {
    title: scene.name,
    headers: cols.map((x) => x.label),
    rows: run.rows.map((row) =>
      cols.map((c) => (c.key === 'asOf' ? run.day : (row.values[c.key] ?? ''))),
    ),
  };
}
function ledgerFormat(
  column: ReturnType<typeof ledgerColumns>[number],
): ExcelFormat {
  if (column.key === 'date' || column.key === 'asOf') return 'date';
  if (!column.numeric) return 'text';
  if (column.key === 'taxRate') return 'points';
  const format = columnFormat(column.label);
  return format === 'general' ? 'quantity' : format;
}

export function referenceTemplate(scene: Scenario): Sheet[] {
  const fields = ledgerColumns(scene);
  return [
    {
      name: '标准报表',
      role: 'input',
      columns: fields.map((field) => ({
        format: ledgerFormat(field),
        choices:
          field.key === 'form'
            ? scene.sources.map((id) => sources[id].label)
            : undefined,
        hint: field.independent
          ? '确认没有此限制时填 0，未知时留空。'
          : undefined,
      })),
      rows: [fields.map((x) => x.label)],
    },
    {
      name: '填写说明',
      headerRow: null,
      rows: [
        ['业务场景', scene.name],
        ['来源', scene.sources.map((x) => sources[x].label).join('、')],
        ['范围', scopeText(scene)],
        ['粒度', grainOf(scene)],
        ['指标', scene.metric.label],
        ['计算', notesFor(scene)],
        [
          '来源要求',
          '只填同组织、同日期、同状态的金蝶独立标准报表明细。去除小计合计，编码和内码按文本填写。',
        ],
        [
          '来源表单',
          '多来源时用来源表单名称。分录内码填原始行内码。带名称的引用可只填编码。',
        ],
        [
          '单据状态',
          '单据使用审核状态或标准状态码，例如已审核或 C。快照没有此字段。',
        ],
        ...(scene.id === stockId
          ? [
              [
                '库存',
                '单号或编码填库存内码。请按同一快照填写基本单位的数量，独立限制不得与预留或彼此重叠。无此项填 0，未知留空。',
              ],
            ]
          : []),
      ],
    },
  ];
}
const aliases: Record<string, string[]> = {
  audit: ['审核状态', 'FDocumentStatus'],
  bill: ['单号', '单据编号', '单号 / 编码', '库存内码', '档案编码'],
  org: ['组织', '采购组织内码', '库存组织内码'],
  date: ['日期', '单据日期', '采购日期', '入库日期'],
  entry: ['分录ID', '行内码'],
  form: ['来源', '表单'],
  available: ['可用量', '可用库存', '标准可用量'],
  locked: ['预留量', '锁库量'],
  item: ['物料编码'],
  unit: ['单位', '基本单位'],
  currency: ['币别', '币种'],
};
export function suggestedMap(scene: Scenario, grid: Grid) {
  return Object.fromEntries(
    ledgerColumns(scene).map((c) => [
      c.key,
      [c.label, c.key, ...(aliases[c.key] ?? [])].find((h) =>
        grid.headers.includes(h),
      ) ?? '',
    ]),
  );
}
export type Diff = {
  bill: string;
  entry: string;
  source: string;
  field: string;
  actual: string | number;
  expected: string | number;
  delta?: number;
  issue: string;
  org: string;
};
const text = (n: unknown) => String(n ?? '').trim();
const code = (s: string) => (s.includes(' · ') ? s.split(' · ').at(-1)! : s);
// A caption can mean a quantity on one source and an amount on another.
function isMoney(f?: Field) {
  if (!f || f.kind !== 'number') return false;
  if (!f.key.startsWith('@'))
    return /^F.*(?:Amount|Price)|^F(?:Credit|Debit)(?:Total)?$|^F(?:HandlingChargeFor|Deposit)$/i.test(
      f.key,
    );
  return (
    /(?:金额|成本价|零售价|折扣额|成本合计|利润|税额|税费|现金折扣|运费|制造费用)/.test(
      f.key,
    ) ||
    (f.entity === 'FPriceListEntry' &&
      ['@内包材', '@外包材', '@配件', '@周转箱', '@其他'].includes(f.key))
  );
}
function sameDimension(x: string, y: string, f?: Field) {
  if (x === y) return true;
  if (f?.kind === 'ref') return code(x) === code(y);
  return f?.kind === 'code' && !!x && y.endsWith(' · ' + x);
}
export function compareLedger(
  scene: Scenario,
  run: Run,
  external: Grid,
  mapping: Record<string, string>,
  tolerance: number,
) {
  if (run.single || run.exact) throw new Error('请使用完整期间数据对账');
  if (!Number.isFinite(tolerance) || tolerance < 0 || tolerance > 1)
    throw new Error('金额容差应在 0 到 1 之间');
  const state = inspect(scene, run);
  const grid = applicationGrid(scene, run);
  const fields = ledgerColumns(scene);
  const used = fields.map((c) => mapping[c.key]).filter(Boolean);
  if (new Set(used).size !== used.length)
    throw new Error('标准报表的同一列不能映射给多个字段');
  const indexes = fields.map((c) => {
    const i = external.headers.indexOf(mapping[c.key]);
    if (i < 0 && !c.independent)
      throw new Error('请映射标准报表列 · ' + c.label);
    return i;
  });
  const column = Object.fromEntries(fields.map((x, i) => [x.key, i]));
  const diff: Diff[] = [];
  let matches = 0,
    stockConfirmed = 0;
  const range = dated(scene) ? sceneRange(run.options, run.day) : null;
  function index(rows: Grid['rows'], standard: boolean) {
    const result = new Map<string, Grid['rows']>();
    for (const r of rows) {
      const row = standard
        ? indexes.map((i) => (i < 0 ? '' : (r[i] ?? '')))
        : r;
      const key = JSON.stringify(
        ['org', 'form', 'bill', 'entry'].map((k) => text(row[column[k]])),
      );
      const list = result.get(key);
      if (list) list.push(row);
      else result.set(key, [row]);
    }
    return result;
  }
  const left = index(grid.rows, false),
    right = index(external.rows, true);
  for (const k of new Set([...left.keys(), ...right.keys()])) {
    const a = left.get(k) ?? [],
      b = right.get(k) ?? [];
    const row = a[0] ?? b[0],
      key = (name: string) => text(row[column[name]]);
    const bill = key('bill'),
      entry = key('entry'),
      org = key('org'),
      source = key('form') || sources[scene.sources[0]].label;
    const owner = scene.sources.find((s) => sources[s].label === source);
    const count = diff.length;
    const record = (
      issue: string,
      field = '行数',
      actual: string | number = a.length,
      expected: string | number = b.length,
      delta?: number,
    ) =>
      diff.push({
        issue,
        field,
        actual,
        expected,
        delta,
        bill,
        entry,
        org,
        source,
      });
    if (org !== run.org) record('组织不一致', '组织', run.org, org);
    if (
      !bill ||
      ('entry' in column &&
        !entry &&
        scene.sources.some(
          (id) => sources[id].label === source && sources[id].entry,
        ))
    )
      record('缺少单号或分录内码');
    if (a.length > 1 || b.length > 1) record('键重复，暂停合并');
    if (!a.length || !b.length) record(!a.length ? '应用缺行' : '标准报表缺行');
    if (a.length !== 1 || b.length !== 1) continue;
    for (const [i, c] of fields.entries()) {
      if (c.independent || ['org', 'bill', 'form', 'entry'].includes(c.key))
        continue;
      const field = owner ? sources[owner].fields[c.key] : undefined;
      const x = a[0][i],
        y = b[0][i];
      if (c.key === 'audit') {
        if (owner && !audited(sources[owner].mode)) continue;
        if (!text(x) || !text(y) || auditLabel(text(x)) !== auditLabel(text(y)))
          record('单据状态不符', c.label, x, y);
      } else if (c.key === 'date' || c.key === 'asOf') {
        try {
          const aDay = iso(text(x)),
            bDay = iso(text(y));
          if (
            aDay !== bDay ||
            (range && (bDay < range.from || bDay > range.to))
          )
            record('日期或期间不一致', c.label, x, y);
        } catch {
          record('日期缺失或无效', c.label, x, y);
        }
      } else if (owner && !sources[owner].fields[c.key] && !text(x) && !text(y))
        continue;
      else if (c.numeric) {
        try {
          const actual = numberValue(x),
            expected = numberValue(y);
          if (actual == null || expected == null)
            record('数值缺失', c.label, x, y);
          else {
            const d = actual - expected;
            const limit = isMoney(field) ? tolerance : 0;
            const drift =
              limit > 0
                ? Math.min(
                    1e-7,
                    Number.EPSILON *
                      Math.max(1, Math.abs(actual), Math.abs(expected)) *
                      2,
                  )
                : 0;
            if (Math.abs(d) > limit + drift)
              record('数值差异', c.label, x, y, d);
          }
        } catch {
          record('数值格式异常', c.label, x, y);
        }
      } else if (
        (!text(x) || !text(y)) &&
        (['unit', 'currency', 'priceUnit'].includes(c.key) ||
          (scene.id === stockId && c.key !== 'lot'))
      )
        record('计量口径或库存维度缺失', c.label, x, y);
      else if (!sameDimension(text(x), text(y), field))
        record('业务维度不符', c.label, x, y);
    }
    if (scene.id === stockId) {
      try {
        const get = (key: string) => numberValue(b[0][column[key]]);
        const [qty, locked, available, ...held] = [
          'qty',
          'locked',
          'available',
          ...extra,
        ].map(get);
        if (
          qty == null ||
          locked == null ||
          available == null ||
          [qty, locked, available, ...held].some((n) => n == null || n < 0)
        )
          record(
            '库存限制量未核全',
            '独立限制',
            '—',
            '请核对冻结、待检及其他限制',
          );
        else {
          const expected =
            qty - locked - held.reduce<number>((s, n) => s + n!, 0);
          if (Math.abs(expected - available) > 1e-7)
            record(
              '限制后可用量不符',
              '限制后试算',
              expected,
              available,
              expected - available,
            );
          else if (
            available > 0 &&
            /冻结|待检|不合格|隔离|禁用|报废|不可用/.test(key('state'))
          )
            record('限制状态下仍有可用量', '库存状态', key('state'), available);
          else if (diff.length === count) stockConfirmed++;
        }
      } catch {
        record('库存限制字段无效');
      }
    }
    if (count === diff.length) matches++;
  }
  const complete =
    ['已取全页', '业务待核'].includes(state.state) && !!matches && !diff.length;
  const stamp: AuditStamp = {
    ...state,
    state: complete ? '报表相符' : diff.length ? '报表有差异' : state.state,
    issues: diff.length,
    note:
      '对照 ' +
      external.rows.length +
      ' 行 · 匹配 ' +
      matches +
      ' 行 · ' +
      (complete ? '指定字段逐行相符' : '尚未通过') +
      ' · 金额容差 ' +
      tolerance,
  };
  return {
    stamp,
    matches,
    stockConfirmed,
    diff,
    complete,
    reference: external.rows.length,
  };
}
export function diffSheets(result: ReturnType<typeof compareLedger>): Sheet[] {
  const { stamp, diff } = result;
  return [
    {
      name: '核对范围',
      headerRow: null,
      rows: [
        ['场景', stamp.id],
        ['期间', stamp.window],
        ['结果', stamp.state],
        ['说明', stamp.note],
        ['当前组织应用记录数', stamp.rows],
        ['核对时间', stamp.at],
      ],
    },
    {
      name: '逐项差异',
      rows: [
        [
          '组织',
          '表单',
          '单号或编码',
          '分录内码',
          '差异类型',
          '字段',
          '本应用',
          '标准报表',
          '差额',
        ],
        ...diff.map((d) => [
          d.org,
          d.source,
          d.bill,
          d.entry,
          d.issue,
          d.field,
          d.actual,
          d.expected,
          d.delta,
        ]),
      ],
    },
  ];
}
