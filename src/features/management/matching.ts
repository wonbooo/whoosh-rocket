import { inputColumns } from '@/lib/excelLayout';
import { iso, distance } from '../insights/dates';
import { numberValue, group } from '../insights/lines';
import { round } from '../operations/model';
import type { Grid } from '../office/workbooks';
import type { Sheet } from '../office/files';

export const stages = [
  '采购申请',
  '采购订单',
  '收料通知',
  '来料检验',
  '采购入库',
  '采购退料',
  '采购发票',
  '红字发票',
  '应付分录',
  '应付冲减',
  '付款分录',
  '预付款',
  '预付冲抵',
  '付款退款',
] as const;
export type Stage = (typeof stages)[number];
export const parents: Record<Stage, Stage[]> = {
  采购申请: [],
  采购订单: ['采购申请'],
  收料通知: ['采购订单'],
  来料检验: ['收料通知', '采购订单'],
  采购入库: ['采购订单', '收料通知', '来料检验'],
  采购退料: ['采购订单', '采购入库', '收料通知'],
  采购发票: ['采购入库', '采购订单'],
  红字发票: ['采购发票', '采购退料'],
  应付分录: ['采购订单', '采购入库', '采购发票'],
  应付冲减: ['应付分录', '采购退料', '红字发票'],
  付款分录: ['应付分录'],
  预付款: ['采购订单'],
  预付冲抵: ['预付款'],
  付款退款: ['付款分录', '预付款'],
};
export const labels = {
  org: '组织内码',
  stage: '环节',
  fid: '单据内码',
  entry: '分录内码',
  bill: '单据编号',
  date: '日期',
  status: '状态',
  parent: '来源环节',
  parentFid: '来源单据内码',
  parentEntry: '来源分录内码',
  vendor: '供应商编码',
  item: '物料编码',
  unit: '单位',
  qty: '数量',
  currency: '币别',
  amount: '含税金额',
  price: '含税单价',
  net: '未税金额',
  tax: '税额',
  balance: '未核销金额',
  good: '检验合格量',
  due: '应到或到期日',
  proof: '外部凭证号',
} as const;
const numbers = [
  'qty',
  'amount',
  'price',
  'net',
  'tax',
  'balance',
  'good',
] as const;
type Num = (typeof numbers)[number];
export type Key = keyof typeof labels;
export const keys = Object.keys(labels) as Key[];
export type ProcLine = Partial<Record<Num, number>> &
  Partial<Record<Exclude<Key, Num | 'stage' | 'parent'>, string>> & {
    org: string;
    stage: Stage;
    fid: string;
    entry: string;
    bill: string;
    date: string;
    status: string;
    parent?: Stage;
  };
export type ProcSource = {
  lines: ProcLine[];
  covered: Stage[];
  notes: string[];
  source: '金蝶' | '工作簿' | '虚构示例' | '金蝶与补充表';
};
export const defaults = {
  money: 0.01,
  quantity: 0.000001,
  grace: 7,
  advance: 30,
  inspect: true,
};
export type MatchRules = typeof defaults;
export function keyOf(r: ProcLine) {
  return JSON.stringify([r.org, r.stage, r.fid, r.entry]);
}
const prevKey = (r: ProcLine) =>
  JSON.stringify([r.org, r.parent, r.parentFid, r.parentEntry]);
export function parseLine(raw: Record<string, unknown>, row: number): ProcLine {
  const line: Record<string, string | number> = {};
  const fail = (m: string) => new Error('第 ' + row + ' 行 · ' + m);
  for (const k of keys) {
    const value = raw[k];
    if (value == null || String(value).trim() === '') continue;
    if (typeof value !== 'string' && typeof value !== 'number')
      throw fail('字段格式无效');
    if (numbers.some((n) => n === k)) {
      const n = numberValue(value);
      if (n == null || n < 0 || n > 1e14)
        throw fail(labels[k] + '须为非负数，退货或冲销填正数');
      line[k] = n;
    } else {
      if (typeof value === 'number' && !Number.isSafeInteger(value))
        throw fail('内码请使用文本');
      const s = String(value).trim();
      if (s.length > 200) throw fail(labels[k] + '过长');
      line[k] = k === 'date' || k === 'due' ? iso(s) : s;
    }
  }
  for (const k of [
    'org',
    'stage',
    'fid',
    'entry',
    'bill',
    'date',
    'status',
  ] as const)
    if (!line[k]) throw fail('请填写' + labels[k]);
  if (!stages.some((s) => s === line.stage)) throw fail('未知环节');
  if (!['已审核', '待核对', '已作废'].includes(String(line.status)))
    throw fail('状态应为已审核、已作废或待核对');
  return line as ProcLine;
}
export function matchFile(g: Grid): ProcSource {
  const lines = g.rows.map((r, i) =>
    parseLine(
      Object.fromEntries(keys.map((k) => [k, r[g.headers.indexOf(labels[k])]])),
      i + 2,
    ),
  );
  return {
    lines,
    source: '工作簿',
    covered: [...new Set(lines.map((x) => x.stage))],
    notes: ['仅含已导入环节。没有记录的环节，须确认已查全后再勾选。'],
  };
}
export function matchTemplate(lines: ProcLine[] = []): Sheet[] {
  return [
    {
      name: '逐行勾稽明细',
      role: 'input',
      columns: inputColumns(
        Object.values(labels),
        [
          labels.org,
          labels.stage,
          labels.fid,
          labels.entry,
          labels.bill,
          labels.date,
          labels.status,
        ],
        {
          环节: { choices: stages },
          来源环节: { choices: stages, hint: '请按“来源规则”页选择上游环节。' },
          状态: { choices: ['已审核', '待核对', '已作废'] },
          数量: { hint: '退货、退款和冲销单据也填写正数。' },
        },
      ),
      rows: [
        keys.map((k) => labels[k]),
        ...lines.map((r) => keys.map((k) => r[k])),
      ],
    },
    {
      name: '来源规则',
      role: 'guide',
      rows: [
        ['环节', '允许的来源环节'],
        ...stages.map((s) => [s, parents[s].join('、') || '无']),
        [
          '关键字',
          '深蓝列必填。组织、环节、单据内码及分录内码联合唯一，编码按文本保留。',
        ],
        [
          '金额',
          '同一笔业务使用相同的币别和单位。红字、退料、退款、冲抵填正数，分别录入指定环节。',
        ],
        [
          '分摊',
          '每条财务分录只对应一条来源行。合并付款按真实分摊拆行，使用独立分录内码。同单合法拆行不作为重复。',
        ],
        [
          '状态',
          '已审核、待核对或已作废。检验须填检验合格量，采购发票与付款尽量提供外部凭证号。',
        ],
      ],
    },
  ];
}
export function supplementLines(base: ProcSource, extra: ProcSource) {
  if (!base.source.startsWith('金蝶'))
    throw new Error('先读取金蝶，再补充未接入环节');
  const orgs = new Set(base.lines.map((r) => r.org));
  if (extra.lines.some((r) => !orgs.has(r.org)))
    throw new Error('补充表含其他组织');
  if (
    extra.lines.some(
      (r) =>
        base.covered.includes(r.stage) ||
        base.lines.some((b) => b.stage === r.stage),
    )
  )
    throw new Error('不能通过补充表替换已读取的环节');
  return {
    ...base,
    lines: [...base.lines, ...extra.lines],
    covered: [...base.covered, ...extra.covered],
    source: '金蝶与补充表' as const,
    notes: [...base.notes, '已加入补充表 · ' + extra.covered.join('、')],
  };
}
export type Finding = {
  line: ProcLine;
  order?: ProcLine;
  issue: string;
  detail: string;
  severity: '差异' | '跟进' | '待补资料';
};
export const issueKey = (f: Finding) =>
  JSON.stringify([keyOf(f.line), f.issue]);
const format = (n: number) => String(round(n));
export function matchOrders(
  data: ProcSource,
  today: string,
  options: MatchRules = defaults,
) {
  iso(today);
  if (
    [options.money, options.quantity, options.advance, options.grace].some(
      (n) => !Number.isFinite(n) || n < 0,
    ) ||
    options.money > 100 ||
    options.quantity > 10 ||
    ![options.grace, options.advance].every(
      (n) => Number.isInteger(n) && n <= 3660,
    )
  )
    throw new Error(
      '请核对非负容差和天数，金额最多 100，数量最多 10，天数最多 3660',
    );
  const { quantity: q, money: m } = options;
  const byKey = group(data.lines, keyOf),
    roots = new Map<string, ProcLine>(),
    accepted = new Map<string, ProcLine>(),
    findings: Finding[] = [];
  const stageGroups = group(data.lines, (r) => r.stage);
  const covered = (s: Stage) => data.covered.includes(s);
  const flag = (
    line: ProcLine,
    issue: string,
    detail: string,
    severity: Finding['severity'] = '差异',
  ) =>
    findings.push({
      line,
      issue,
      detail,
      severity,
      order: roots.get(keyOf(line)),
    });
  const need = (r: ProcLine, issue: string, detail: string) =>
    flag(r, issue, detail, '待补资料');
  for (const stage of stages) {
    for (const r of stageGroups.get(stage) ?? []) {
      const id = keyOf(r);
      if (byKey.get(id)!.length > 1) {
        flag(r, '重复分录', '相同组织和来源主键重复，整组隔离');
        continue;
      }
      if (r.status === '已作废') continue;
      if (r.status !== '已审核') {
        need(r, '状态待核', '未确认有效，未计入');
        continue;
      }
      if (r.date > today) {
        need(r, '日期晚于基准日', '未计入');
        continue;
      }
      const upstream = accepted.get(prevKey(r));
      if (!upstream && stage !== '采购订单' && stage !== '采购申请') {
        need(r, '来源缺失或未通过', '需核对来源环节、组织及分录内码');
        continue;
      }
      if (stage === '采购订单') roots.set(id, r);
      if (
        stage === '采购订单' &&
        !upstream &&
        (r.parent || r.parentEntry || r.parentFid)
      )
        need(r, '申请原单缺失', '订单保留，请核对请购来源');
      if (upstream) {
        if (!parents[stage].includes(upstream.stage)) {
          flag(r, '来源环节不匹配', upstream.stage + ' → ' + stage);
          continue;
        }
        const root = roots.get(keyOf(upstream));
        if (root) roots.set(id, root);
        const wrong = (['item', 'unit', 'currency', 'vendor'] as const).find(
          (k) => r[k] && [upstream, root].some((x) => x?.[k] && r[k] !== x[k]),
        );
        if (wrong) {
          flag(r, labels[wrong] + '不一致', '上游和本行口径不同，未计入');
          continue;
        }
        if (r.date < upstream.date)
          flag(r, '日期顺序异常', r.date + ' 早于 ' + upstream.date);
      }
      if (stages.indexOf(stage) <= 5 && (!r.item || !r.unit || r.qty == null)) {
        need(r, '物料数量不完整', '核对编码、数量和单位');
        continue;
      }
      if (stages.indexOf(stage) >= 6 && (r.amount == null || !r.currency)) {
        need(r, '金额口径不完整', '核对含税金额和币别');
        continue;
      }
      if (
        r.amount != null &&
        r.net != null &&
        r.tax != null &&
        Math.abs(r.amount - r.net - r.tax) > m + 1e-8
      )
        flag(
          r,
          '价税不平',
          '价税合计减未税和税额为 ' + format(r.amount - r.net - r.tax),
        );
      if (
        r.qty != null &&
        r.price != null &&
        r.amount != null &&
        Math.abs(r.qty * r.price - r.amount) > m + 1e-8
      )
        flag(
          r,
          '单价乘数量与金额不符',
          '差额 ' + format(r.qty * r.price - r.amount),
        );
      if (stage === '来料检验' && (r.good == null || r.good > r.qty! + q))
        need(r, '检验合格量待核', '请核对实检与合格数');
      accepted.set(id, r);
    }
  }
  // An omitted row is not evidence that its business amount is zero. Isolate
  // the related order if it can be identified, otherwise the stage in its org.
  const blocked = new Map<string, Set<Stage>>();
  const quarantine = (scope: string, stage: Stage) => {
    const v = blocked.get(scope) ?? new Set<Stage>();
    v.add(stage);
    blocked.set(scope, v);
  };
  const orgKey = (org: string) => JSON.stringify([org]);
  const scopeOf = (r: ProcLine) => keyOf(roots.get(keyOf(r)) ?? r);
  for (const r of data.lines) {
    if (accepted.get(keyOf(r)) === r || r.status === '已作废') continue;
    const parent = accepted.get(prevKey(r));
    quarantine(parent ? scopeOf(parent) : orgKey(r.org), r.stage);
  }
  const orgStages = new Set(
    data.lines.map((r) => JSON.stringify([r.org, r.stage])),
  );
  const complete = (r: ProcLine, ...needed: Stage[]) =>
    needed.every(
      (stage) =>
        covered(stage) &&
        !blocked.get(scopeOf(r))?.has(stage) &&
        !blocked.get(orgKey(r.org))?.has(stage) &&
        (data.source !== '工作簿' ||
          !stageGroups.has(stage) ||
          orgStages.has(JSON.stringify([r.org, stage]))),
    );
  const valid = [...accepted.values()];
  const children = group(valid, prevKey);
  const byRoot = group(valid, (r) => {
    const p = roots.get(keyOf(r));
    return p ? keyOf(p) : '';
  });
  const sum = (rows: ProcLine[], k: Num) =>
    round(rows.reduce((s, r) => s + (r[k] ?? 0), 0));
  const distinctProof = group(
    valid.filter(
      (r) => (r.stage === '采购发票' || r.stage === '付款分录') && r.proof,
    ),
    (r) =>
      JSON.stringify([
        r.org,
        r.stage,
        r.vendor || roots.get(keyOf(r))?.vendor,
        r.proof?.trim().toLowerCase(),
      ]),
  );
  for (const list of distinctProof.values())
    if (new Set(list.map((x) => x.fid)).size > 1)
      for (const r of list)
        flag(
          r,
          r.stage === '采购发票' ? '疑似重复开票' : '疑似重复付款',
          '不同单据使用同一外部凭证号 ' + r.proof,
        );
  for (const r of valid) {
    const downstream = children.get(keyOf(r)) ?? [];
    if (
      r.stage === '采购申请' &&
      complete(r, '采购订单') &&
      !data.source.startsWith('金蝶')
    ) {
      const diff = round(r.qty! - sum(downstream, 'qty'));
      if (diff > q)
        flag(
          r,
          downstream.length ? '申请未足量转单' : '申请未下单',
          '剩余 ' + diff + ' ' + r.unit,
          '跟进',
        );
      else if (diff < -q)
        flag(r, '累计下单超过申请', '超出 ' + -diff + ' ' + r.unit);
    }
    if (r.stage === '预付款' && complete(r, '预付冲抵', '付款退款')) {
      const left = round(r.amount! - sum(downstream, 'amount'));
      if (left < -m)
        flag(
          r,
          '冲抵或退款超过预付款',
          '超出 ' + format(-left) + ' ' + r.currency,
        );
      else if (left > m && distance(today, r.date) >= options.advance)
        flag(r, '预付款长期未冲抵', '剩余 ' + left + ' ' + r.currency, '跟进');
    }
    if (
      r.stage === '应付分录' &&
      r.balance != null &&
      r.balance > m &&
      r.due &&
      r.due < today
    )
      flag(r, '应付逾期', '未核销 ' + r.balance + ' ' + r.currency, '跟进');
    if (
      r.stage === '应付分录' &&
      complete(r, '付款分录', '付款退款', '应付冲减')
    ) {
      const paid = sum(
        downstream.filter((l) => l.stage === '付款分录'),
        'amount',
      );
      const offset = sum(
        downstream.filter((l) => l.stage === '应付冲减'),
        'amount',
      );
      const refunds = sum(
        downstream
          .filter((l) => l.stage === '付款分录')
          .flatMap((l) => children.get(keyOf(l)) ?? [])
          .filter((l) => l.stage === '付款退款'),
        'amount',
      );
      if (paid - refunds > r.amount! - offset + m)
        flag(r, '付款分摊超出应付', '复核应付、付款与退款的来源分摊');
      if (
        paid - refunds > m &&
        r.balance != null &&
        r.amount! - offset - r.balance + m < paid - refunds
      )
        flag(
          r,
          '已付款待核销',
          '付款与已核销差额 ' +
            format(paid - refunds - r.amount! + offset + r.balance) +
            ' ' +
            r.currency,
        );
    }
  }
  const orders = valid
    .filter((r) => r.stage === '采购订单')
    .map((r) => {
      const linked = byRoot.get(keyOf(r)) ?? [];
      const stage = (s: Stage) => linked.filter((t) => t.stage === s);
      const n = (s: Stage, k: Num = 'qty') => sum(stage(s), k);
      const receipt = n('收料通知'),
        inbound = n('采购入库'),
        returned = n('采购退料'),
        received = round(inbound - returned);
      const has = (...s: Stage[]) => complete(r, ...s);
      const netStock = has('采购入库', '采购退料');
      const netInvoice = has('采购发票', '红字发票');
      const netAP = has('应付分录', '应付冲减');
      const netPaid = has('付款分录', '预付冲抵', '付款退款');
      const isLate = r.due
        ? r.due < today
        : distance(today, r.date) > options.grace;
      if (has('收料通知', '采购入库')) {
        if (receipt <= q && inbound <= q && isLate)
          flag(r, '到期未收货', '订单 ' + r.qty + ' ' + r.unit, '跟进');
        if (receipt - inbound > q)
          flag(
            r,
            '收料待入库',
            '差 ' + format(receipt - inbound) + ' ' + r.unit,
            '跟进',
          );
        if (inbound - receipt > q)
          flag(r, '入库超过收料', '核实直入库或跨单分摊');
      }
      if (netStock && (received > r.qty! + q || returned > inbound + q))
        flag(r, '入库或退料超量', '净入库 ' + received + ' ' + r.unit);
      if (options.inspect && has('收料通知', '来料检验') && receipt > q) {
        if (n('来料检验') + q < receipt)
          flag(
            r,
            '收料待检',
            '未检数量 ' + format(receipt - n('来料检验')),
            '跟进',
          );
        if (
          stage('来料检验').every((l) => l.good != null && l.good <= l.qty! + q)
        ) {
          if (n('来料检验') - n('来料检验', 'good') > q)
            flag(r, '有不合格品', '复核检验处置、退料及索赔', '跟进');
          if (has('采购入库') && inbound > n('来料检验', 'good') + q)
            flag(r, '入库量超过合格量', '核对检验范围和让步接收');
        }
      }
      const cashLines = linked.filter((x) => x.amount != null);
      const units = new Set(cashLines.map((x) => x.currency).filter(Boolean));
      const currency = r.currency || [...units][0];
      const monetary =
        units.size <= 1 && !!currency && cashLines.every((t) => !!t.currency);
      const priced = !r.currency
        ? undefined
        : (r.price ??
          (r.amount != null && r.qty! > 0 ? r.amount / r.qty! : undefined));
      const invoiceQty = round(n('采购发票') - n('红字发票'));
      const money = (s: Stage) => n(s, 'amount');
      const invoice = round(money('采购发票') - money('红字发票')),
        ap = round(money('应付分录') - money('应付冲减'));
      const refunded = sum(
        stage('付款退款').filter((l) => l.parent === '付款分录'),
        'amount',
      );
      const paid = round(money('付款分录') + money('预付冲抵') - refunded);
      if (!monetary && cashLines.length)
        need(r, '金额币别无法统一', '拆分币别或补足字段，暂停金额合计');
      const quantified = [...stage('采购发票'), ...stage('红字发票')].every(
        (l) => l.qty != null && !!l.unit,
      );
      if (netStock && netInvoice) {
        if (!quantified)
          need(r, '发票数量待核', '未提供与库存一致的单位和数量');
        else if (Math.abs(received - invoiceQty) > q)
          flag(
            r,
            '入库与发票数量不符',
            '净入库 ' + received + '，净开票 ' + invoiceQty + ' ' + r.unit,
          );
      }
      if (monetary) {
        for (const x of stage('采购发票')) {
          if (priced == null) need(x, '订单单价缺失', '请补充订单的价税依据');
          else if (
            x.qty != null &&
            x.qty > 0 &&
            x.unit &&
            Math.abs(priced * x.qty - x.amount!) > m + 1e-8
          )
            flag(
              x,
              '发票与订单价格不符',
              '该行价差 ' + format(x.amount! - priced * x.qty) + ' ' + currency,
            );
        }
        if (has('应付分录')) {
          if (netStock && received > q && !stage('应付分录').length)
            flag(r, '已入库未形成应付', '核对应付生成条件', '跟进');
          if (netInvoice && netAP && Math.abs(invoice - ap) > m + 1e-8)
            flag(
              r,
              '净发票与净应付不符',
              '差 ' + format(invoice - ap) + ' ' + currency,
            );
          if (
            netStock &&
            netAP &&
            returned > q &&
            money('应付冲减') <= m &&
            ap > m &&
            (priced == null || ap > received * priced + m)
          )
            flag(r, '退料后未见应付冲减', '请核实是否已按净额立账');
          if (netPaid && netAP && paid > ap + m)
            flag(
              r,
              '付款和冲抵超出净应付',
              '超出 ' + format(paid - ap) + ' ' + currency,
            );
        }
      } else if (
        netStock &&
        has('应付分录') &&
        received > q &&
        !stage('应付分录').length
      )
        flag(r, '已入库未形成应付', '需核对应付生成条件', '跟进');
      const gross = (s: Stage) => (monetary && has(s) ? money(s) : null);
      return {
        r,
        linked,
        receipt: has('收料通知') ? receipt : null,
        inbound: has('采购入库') ? inbound : null,
        returned: has('采购退料') ? returned : null,
        received: netStock ? received : null,
        invoiceQty: netInvoice && quantified ? invoiceQty : null,
        currency: monetary ? currency : undefined,
        issued: gross('采购发票'),
        billed: gross('应付分录'),
        paidOut: gross('付款分录'),
        invoice: monetary && netInvoice ? invoice : null,
        ap: monetary && netAP ? ap : null,
        paid: monetary && netPaid ? paid : null,
        pending: stages.filter((s) => !has(s)).join('、'),
      };
    });
  return {
    orders,
    findings,
    valid,
    excluded: data.lines.length - valid.length,
    missing: stages.filter((s) => !covered(s)),
  };
}
export type Matched = ReturnType<typeof matchOrders>;
