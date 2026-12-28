import { kingdeeApi } from '@/apis/kingdee/api';
import { queryGuard, completeQuery } from '@/apis/kingdee/pagination';
import { useKingdeeStore } from '@/store/useKingdeeStore';
import { safeKey } from '../insights/sources';
import { move } from '../insights/dates';
import { liveBook, catalogOptions } from '../operations/live';
import { tradeDefaults } from '../operations/trade';
import { traceCatalog, traceKeys } from '../office/trace';
import { useOffice, message } from '../office/book';
import { readScenario } from '../scenarios/run';
import {
  keys,
  labels,
  stages,
  parents,
  keyOf,
  parseLine,
  type ProcLine,
  type ProcSource,
  type Stage,
  type Key,
} from './matching';

export const extensions: Stage[] = [
  '来料检验',
  '采购发票',
  '红字发票',
  '应付冲减',
  '预付款',
  '预付冲抵',
  '付款退款',
];
export const extLabels = { ...labels, cancel: '作废状态' };
export type ExtKey = Exclude<Key, 'stage' | 'parent'> | 'cancel';
export const extRequired = (stage: Stage): ExtKey[] => [
  'org',
  'bill',
  'fid',
  'entry',
  'date',
  'parentFid',
  'parentEntry',
  'status',
  'cancel',
  ...(stage === '来料检验'
    ? (['item', 'unit', 'qty', 'good'] as const)
    : stage.includes('发票')
      ? (['qty', 'unit', 'amount', 'currency', 'proof'] as const)
      : (['amount', 'currency'] as const)),
];
export const extOptional: ExtKey[] = [
  'price',
  'net',
  'tax',
  'proof',
  'item',
  'vendor',
  'due',
];
export const extFields = (stage: Stage) =>
  Array.from(new Set([...extRequired(stage), ...extOptional]));
export function validateBinding(
  stage: Stage,
  parent: Stage,
  m: Record<string, string>,
  available?: Map<string, string>,
) {
  if (
    !extensions.includes(stage) ||
    !parents[stage].includes(parent) ||
    !/^[A-Za-z_]\w{0,99}$/.test(m.form ?? '')
  )
    throw new Error('请核对表单和来源环节');
  const selected = extFields(stage).filter((k) => !!m[k]);
  for (const k of extRequired(stage))
    if (!m[k]) throw new Error('缺少字段 · ' + extLabels[k]);
  const used = new Set<string>();
  for (const k of selected) {
    if (!safeKey(m[k]) || (available && !available.has(m[k])))
      throw new Error('请核对字段 · ' + extLabels[k]);
    if (used.has(m[k].toLowerCase()))
      throw new Error('多个字段不能指向同一来源列');
    used.add(m[k].toLowerCase());
  }
  return selected;
}
export const mapKey = (s: Stage, p: Stage) =>
  'match-' + stages.indexOf(s) + '-' + stages.indexOf(p);
async function extra(
  stage: Stage,
  parent: Stage,
  m: Record<string, string>,
  rows: ProcLine[],
  signal: AbortSignal,
) {
  const org = useKingdeeStore.getState().orgId;
  if (!org || !Number.isSafeInteger(org) || org < 1)
    throw new Error('需确认当前登录组织');
  const guard = queryGuard(signal);
  validateBinding(stage, parent, m);
  const allowed = catalogOptions(await traceCatalog(m.form, signal));
  guard();
  const ks = validateBinding(stage, parent, m, allowed);
  const upstream = rows.filter(
    (r) => r.stage === parent && r.org === String(org),
  );
  const wanted = new Set(upstream.map(keyOf));
  const ids = [...new Set(upstream.map((r) => r.fid))];
  const result: ProcLine[] = [];
  if (!ids.length) throw new Error('缺少可追溯的上游行');
  for (let i = 0; i < ids.length; i += 60) {
    const filter =
      m.org +
      ' = ' +
      org +
      ' AND ' +
      traceKeys(m.parentFid, ids.slice(i, i + 60));
    const raw = await completeQuery(
      (v) => kingdeeApi.queryBill(v),
      m.form,
      filter,
      ks.map((k) => m[k]).join(','),
      signal,
      true,
    );
    guard();
    for (const row of raw) {
      if (!Array.isArray(row) || row.length !== ks.length)
        throw new Error('返回列与映射不一致');
      const values = Object.fromEntries(ks.map((k, n) => [k, row[n]]));
      if (String(values.org) !== String(org))
        throw new Error('检测到组织不匹配');
      const status =
        values.cancel === 'B'
          ? '已作废'
          : values.cancel === 'A' && values.status === 'C'
            ? '已审核'
            : '待核对';
      const line = parseLine(
        { ...values, status, parent, stage },
        result.length + 1,
      );
      if (
        !wanted.has(
          JSON.stringify([line.org, parent, line.parentFid, line.parentEntry]),
        )
      )
        throw new Error('存在来源分录不匹配，未合并该环节');
      result.push(line);
      if (result.length > 60000) throw new Error('请缩小单据范围');
    }
  }
  return result;
}
export async function queryMatching(
  bills: string,
  day: string,
  signal: AbortSignal,
  progress: (v: string) => void,
): Promise<ProcSource> {
  const numbers = [
    ...new Set(
      bills
        .split(/[,，;；\n\s]+/)
        .map((t) => t.trim())
        .filter(Boolean),
    ),
  ];
  if (!numbers.length || numbers.length > 40)
    throw new Error('请填写 1 至 40 个采购订单号');
  const check = queryGuard(signal);
  const config = useOffice.getState().book.mapping;
  const result: ProcSource = {
    source: '金蝶',
    lines: [],
    covered: [],
    notes: [],
  };
  const loaded = new Set<Stage>();
  const incomplete = new Set<Stage>();
  const seen = new Map<string, string>();
  for (const [n, bill] of numbers.entries()) {
    check();
    progress(
      '订单 ' + (n + 1) + ' / ' + numbers.length + ' · 关联收料、入库和付款',
    );
    const book = await liveBook(
      'procurement',
      day,
      bill,
      tradeDefaults,
      signal,
      true,
    );
    check();
    result.notes.push(...book.notes);
    const orders =
      book.tables.steps?.filter((r) => r.stage === '采购订单') ?? [];
    if (
      !orders.length ||
      orders.some((r) => r.bill.toLowerCase() !== bill.toLowerCase())
    )
      throw new Error('请核对返回的采购订单号');
    const details = new Map<string, Partial<ProcLine>>();
    for (const date of new Set(orders.map((r) => r.date))) {
      try {
        const prices = await readScenario(
          { id: 'biz-purchase-tax', period: 'custom', start: date, end: date },
          signal,
          undefined,
          bill,
          false,
          true,
        );
        check();
        for (const { values: v } of prices.rows) {
          if (
            typeof v.amount !== 'number' ||
            v.amount < 0 ||
            !v.currency ||
            v.gift === '是'
          )
            continue;
          details.set(JSON.stringify([v.org, v.fid, v.entry]), {
            amount: v.amount,
            currency: String(v.currency),
            vendor: String(v.supplier ?? '')
              .split(' · ')
              .at(-1),
            net: typeof v.net === 'number' ? v.net : undefined,
            tax: typeof v.taxAmount === 'number' ? v.taxAmount : undefined,
          });
        }
      } catch {
        check();
        result.notes.push('订单价税来源尚未核实，未补算单价。');
      }
    }
    for (const s of [
      '采购订单',
      '采购申请',
      '收料通知',
      '采购入库',
      '采购退料',
      '应付分录',
      '付款分录',
    ] as const) {
      const t =
        s === '应付分录' ? 'payables' : s === '付款分录' ? 'payments' : 'steps';
      if (book.tables[t] && !book.unverified?.includes(s)) loaded.add(s);
      else incomplete.add(s);
      for (const row of book.tables[t] ?? []) {
        if (t === 'steps' && row.stage !== s) continue;
        const metadata =
          s === '采购订单'
            ? details.get(JSON.stringify([row.org, row.fid, row.entry]))
            : undefined;
        const line = parseLine(
          {
            ...row,
            status: String(row.status).startsWith('待核对')
              ? '待核对'
              : row.status,
            stage: s,
            ...metadata,
          },
          result.lines.length + 1,
        );
        const key = keyOf(line);
        if (seen.has(key)) {
          if (seen.get(key) !== JSON.stringify(line))
            throw new Error('同一来源分录在读取期间发生变化，请重新查询');
          continue;
        }
        result.lines.push(line);
        seen.set(key, JSON.stringify(line));
      }
    }
    if (result.lines.length > 60000)
      throw new Error('关联明细超过 6 万行，缩小单据范围后再查');
  }
  for (const s of extensions) {
    for (const parent of parents[s]) {
      const m = config[mapKey(s, parent)];
      if (!m?.form) continue;
      progress('关联 ' + parent + ' → ' + s);
      try {
        const rows = await extra(s, parent, m, result.lines, signal);
        check();
        if (result.lines.length + rows.length > 60000)
          throw new Error('关联记录达到上限');
        for (const row of rows) result.lines.push(row);
        loaded.add(s);
      } catch (e) {
        check();
        incomplete.add(s);
        result.notes.push(s + ' · ' + message(e));
      }
    }
  }
  if (
    JSON.stringify(config) !== JSON.stringify(useOffice.getState().book.mapping)
  )
    throw new Error('字段映射已改变，请重新核对');
  result.covered = [...loaded].filter((s) => !incomplete.has(s));
  result.notes = [
    ...new Set([
      ...result.notes,
      '仅检查所选订单关联的记录，未关联到订单的独立申请请从申请清单或工作簿核对。收料取已映射的收料数量。仅按选定订单追溯，无法确认请购单在其他订单的转单量。',
    ]),
  ];
  return result;
}
export function exampleMatching(today: string): ProcSource {
  const lines: ProcLine[] = [];
  const make = (i: number) => {
    const parentRows = new Map<Stage, ProcLine>();
    function add(
      stage: Stage,
      ago: number,
      patch: Partial<ProcLine> = {},
      parent = parents[stage][0],
    ) {
      const ref = parentRows.get(parent);
      const id = String(i * 100 + lines.length + 1);
      const row: ProcLine = {
        stage,
        org: '示例组织',
        item: 'MAT-0' + i,
        vendor: 'V-00' + i,
        unit: '件',
        currency: 'CNY',
        fid: id,
        entry: id + '1',
        bill: 'DEMO-' + id,
        status: '已审核',
        date: move(today, -ago),
        parent: ref?.stage,
        parentEntry: ref?.entry,
        parentFid: ref?.fid,
        ...patch,
      };
      lines.push(row);
      parentRows.set(stage, row);
    }
    add('采购申请', 60, { qty: 100 });
    if (i === 4) return;
    add('采购订单', 59, {
      qty: 100,
      price: 10,
      amount: 1000,
      net: 920,
      tax: 80,
      due: move(today, -31),
    });
    if (i === 3) {
      add('预付款', 56, { amount: 300 });
      return;
    }
    add('收料通知', 50, { qty: 100 });
    add('来料检验', 48, { qty: 100, good: i === 2 ? 92 : 100 });
    add('采购入库', 47, { qty: 60 });
    add('采购入库', 46, { qty: i === 2 ? 30 : 40 });
    if (i === 2) add('采购退料', 45, { qty: 10 }, '采购入库');
    add(
      '采购发票',
      42,
      { qty: 100, amount: i === 2 ? 1050 : 1000, proof: 'INV-' + i },
      '采购订单',
    );
    add(
      '应付分录',
      40,
      { amount: 1000, balance: i === 2 ? 150 : 0, due: move(today, -5) },
      '采购订单',
    );
    add('付款分录', 38, { amount: 600, proof: 'PAY-' + i });
    add('付款分录', 36, { amount: 400, proof: i === 2 ? 'PAY-2' : 'PAY-1B' });
  };
  for (let i = 1; i <= 4; i++) make(i);
  return {
    lines,
    source: '虚构示例',
    covered: [...stages],
    notes: ['演练包含分批入库、退货、发票单价差异、重复付款线索与未冲预付款。'],
  };
}
export const mapHeaders = keys.map((k) => labels[k]);
