import { businessDay } from '@/lib/businessDate';
import {
  calcPrice,
  priceTotals,
  pricingIndex,
  currencyCode,
  type priceChoices,
  reference,
  lot,
  offerMatches,
  applyOffer,
} from './pricing';
import {
  stockBalance,
  sourceId,
  allocationKey,
  demandLedger,
  type Evidence,
  type Master,
  type Profile,
  type Used,
} from './evidence';
import {
  dayText,
  defaultRule,
  fields,
  isPriced,
  num,
  options,
  priceSources,
  round,
  scenarios,
  shift,
  type Draft,
  type Field,
  type Row,
  type Settings,
  type Workspace,
} from './model';
import { validQuantity } from './amounts';
import { partition } from './plan';
import { materialMappings } from './drafts';
import { evaluateRule } from '../supply/rules';
import { limitSummary } from './limits';
import { distributions } from './allocations';
export { currencyCode };
export type Level = '阻止' | '确认' | '提醒';
export type Issue = {
  level: Level;
  field: Field | '单据';
  message: string;
  row: string;
  code: string;
};
type Context = {
  day?: string;
  org?: string;
  live?: Evidence;
  used?: Used[];
  pool?: Pick<Workspace, 'demand' | 'drafts'>;
};
function ruleFor(d: Draft, r: Row, s: Settings) {
  const matches = s.rules.filter(
    (t) =>
      (!t.scenario || t.scenario === d.scenario) &&
      (!t.group || t.group === r.group) &&
      (!t.supplier || t.supplier === r.supplier),
  );
  const priority = (t: typeof defaultRule) =>
    Number(!!t.scenario) + Number(!!t.group) * 2 + Number(!!t.supplier) * 4;
  return matches.sort((a, b) => priority(b) - priority(a))[0] ?? defaultRule;
}
export function inspectDraft(d: Draft, s: Settings, ctx: Context = {}) {
  const { live, org, used = [], day = businessDay(), pool } = ctx,
    scene = d.scenario,
    [, kind] = scenarios[scene],
    priced = isPriced(scene);
  const mapped = materialMappings(s);
  const result: Issue[] = [];
  let supervisor = false;
  const triggers: {
    rule: string;
    title: string;
    version: number;
    row: string;
    action: string;
    detail: string;
  }[] = [];
  const defects = new Map(
    live?.defects?.map((t) => [
      JSON.stringify([t.supplier, t.material]),
      t.count,
    ]),
  );
  const add = (
    level: Level,
    message: string,
    code: string,
    row = '',
    field: Issue['field'] = '单据',
  ) => result.push({ row, field, level, message, code });
  const byRow = new Map<string, Issue[]>();
  const offers = [...s.offers, ...(live?.offers ?? [])];
  const totals = limitSummary(
    d,
    s,
    day,
    offers,
    used,
    pool,
    priceTotals(d.rows, s),
  );
  const capacities = new Map(totals.contracts.map((v) => [v.id, v]));
  const plan = partition(d);
  if (!d.title.trim() || !d.rows.length)
    add('阻止', '请填写草稿名称并添加明细', 'empty');
  if (
    (kind === 'purchase' && !s.poType.trim()) ||
    (['request', 'aftersale'].includes(kind ?? '') && !s.reqType.trim())
  )
    add('阻止', '请先核对单据类型编码', 'billtype');
  if (live) {
    if (live.day !== day || org !== live.org)
      add('阻止', '组织或业务日已变化，请重新核验', 'scope');
    if (kind === 'purchase' && !live.types?.some((v) => v.code === s.poType))
      add(
        '阻止',
        '单据类型未在本组织可见的采购订单中核实，请从设置选择',
        'poType',
      );
    if (!live.forms.includes(scenarios[scene][2]))
      add(
        kind ? '阻止' : '确认',
        '表单或关键字段未能核实，仅可留存草稿',
        'form',
      );
    for (const msg of live.missing) add('确认', msg, 'missing');
  } else add('提醒', '金蝶资料、在途与最近成交尚未核验', 'offline');
  const match = pricingIndex(s, offers, live?.history ?? [], day);
  const splits = distributions(d, used, pool);
  const conflictOffers = MapBy(
    offers.filter((o) => !o.approved && o.id.startsWith('vendor/')),
    (o) => o.material,
  );
  const seen = new Map<string, Row>(),
    demandSums = new Map<string, number>(),
    sourceSums = new Map<string, number>(),
    offerSums = new Map<string, number>();
  const pastByItem = MapBy(used, (r) => r.material);

  const stock = MapBy(live?.stock ?? [], (r) => r.material);
  const purchases = MapBy(
    (live?.purchases ?? []).filter(
      (t) =>
        (t.active && t.pending > 0) ||
        scene === 'returns' ||
        scene === 'change',
    ),
    (r) => r.material,
  );

  const prior = MapBy(used, (u) => u.source || sourceId(u.origin));
  const claims = new Set(live?.claims);
  const masters = new Map<Master, Map<string, Profile[]>>();
  if (live)
    for (const [k, v] of Object.entries(live.masters))
      masters.set(
        k as Master,
        MapBy(v, (t) => t.code),
      );
  const profile = (f: Master, code: string) => masters.get(f)?.get(code) ?? [];
  const teams = new Map(live?.team?.map((v) => [v.id, v]));
  const refKey = (v: Pick<Row, 'ref' | 'entry'>) =>
    JSON.stringify([v.ref, v.entry]);
  const sources = MapBy(live?.sources ?? [], refKey);
  const originals = new Map(pool?.demand.map((dm) => [dm.row.id, dm]));
  const status = demandLedger(used, pool?.drafts ?? [], d.id);
  const movement = new Map<string, number>();
  const transferKey = (r: Row) =>
    JSON.stringify([r.org || org, r.warehouse, r.material, r.unit]);
  const originalSums = new Map<string, number>();
  const vendors = MapBy(live?.vendors ?? [], (v) => v.supplier);
  const allocated = new Map<string, Set<string>>();
  const demandRows = new Map(pool?.demand.map((v) => [v.id, v]));
  const requiredOrigin = ['sales', 'production', 'returns', 'change', 'extra'];
  for (const r of d.rows) {
    const sid = allocationKey(scene, r);
    const q = num(r.qty) ?? 0;
    if (scene === 'transfer')
      movement.set(
        transferKey(r),
        round((movement.get(transferKey(r)) ?? 0) + q),
      );
    if (r.ref && r.entry)
      originalSums.set(
        refKey(r),
        round((originalSums.get(refKey(r)) ?? 0) + q),
      );
    if (sid) {
      sourceSums.set(sid, round((sourceSums.get(sid) ?? 0) + q));
      const modes = allocated.get(sid) ?? new Set<string>();
      modes.add(r.origin.mode ?? '');
      allocated.set(sid, modes);
    }
    if (r.demand)
      demandSums.set(r.demand, round((demandSums.get(r.demand) ?? 0) + q));
    if (r.offerId)
      offerSums.set(r.offerId, round((offerSums.get(r.offerId) ?? 0) + q));
  }
  const facts = new Map<
    string,
    {
      stock?: ReturnType<typeof stockBalance>;
      prices: ReturnType<typeof reference>;
      proposed?: number;
      choices: ReturnType<typeof priceChoices>;
    }
  >();
  for (const r of d.rows) {
    const rule = ruleFor(d, r, s);
    const issue = (f: Field, txt: string, c: string, level: Level = '阻止') =>
      add(level, txt, c, r.id, f);
    const required: Field[] = ['material', 'unit', 'qty', 'warehouse', 'due'];
    if (scene !== 'transfer') required.push('supplier');
    if (scene === 'transfer') required.push('destination');
    if (scene === 'packaging') required.push('owner', 'ownerType');
    if (scene === 'packaging' && r.keeper) required.push('keeperType');
    if (kind === 'purchase') required.push('buyer');
    if (requiredOrigin.includes(scene)) required.push('ref', 'entry');
    if (['reship', 'contract'].includes(scene))
      required.push(scene === 'contract' ? 'priceRef' : 'ref');
    if (
      ['extra', 'returns', 'urgent', 'change', 'reship', 'transfer'].includes(
        scene,
      )
    )
      required.push('reason');
    if (scene === 'urgent') required.push('assignee');
    if (['sales', 'production', 'restock'].includes(scene))
      required.push('available');
    if (scene === 'change')
      required.push(
        'originalQty',
        'originalPrice',
        'originalDate',
        'price',
        'currency',
      );
    required.push(...(s.entryRules?.[scene]?.required ?? []));
    for (const f of new Set(required))
      if (!r[f].trim()) issue(f, '缺少' + fields[f], 'required');
    for (const [field, problem] of Object.entries(r.issues))
      if (problem)
        issue(
          Object.hasOwn(fields, field) ? (field as Field) : 'material',
          problem,
          'import',
        );
    for (const f of Object.keys(options) as Field[])
      if (r[f] && !options[f]!.includes(r[f]))
        issue(f, fields[f] + '选项无效', 'option');
    for (const f of [
      'material',
      'unit',
      'currency',
      'supplier',
      'warehouse',
      'department',
      'buyer',
      'owner',
      'keeper',
      'destination',
    ] as const) {
      if (r[f] && (/\p{Cc}/u.test(r[f]) || r[f] !== r[f].trim()))
        issue(f, fields[f] + '含首尾空格或控制符', 'code');
    }
    const q = num(r.qty) ?? 0,
      date = dayText(r.due);
    if (r.qty.trim() && (!q || !validQuantity(r.qty)))
      issue('qty', '数量须为正数，最多 8 位小数', 'qty');
    if (!date) {
      if (r.due.trim()) issue('due', '请填写有效交期', 'date');
    } else {
      if (date < day) issue('due', '交期早于业务日', 'past', '确认');
      else if (date <= shift(day, rule.days))
        issue(
          'due',
          '交期已临近，距业务日不超过 ' + rule.days + ' 天',
          'near',
          '提醒',
        );
      if (
        r.lead &&
        num(r.lead) != null &&
        Number(r.lead) <= 3650 &&
        shift(day, Number(r.lead)) > date
      )
        issue('due', '交期短于供货周期', 'lead', '确认');
      if (r.deadline && (!dayText(r.deadline) || date > dayText(r.deadline)))
        issue('deadline', '需求期限无效或无法按时交货', 'deadline', '确认');
    }
    if (r.supplierItem) {
      const items = mapped(r);
      if (!items.length)
        issue(
          'supplierItem',
          '当前供应商的料号映射尚未核实',
          'unmapped',
          '确认',
        );
      else if (r.material && !items.includes(r.material))
        issue('material', '物料编码与供应商料号映射不一致', 'mapping');
      else if (items.length > 1)
        issue(
          'material',
          '供应商料号对应多个物料，请确认已手工核对',
          'ambiguous',
          '确认',
        );
    }
    if (r.org && org && r.org !== org)
      issue('org', '仅可为当前组织准备单据', 'org');
    if (scene === 'transfer' && r.destination === r.warehouse)
      issue('destination', '调出与调入仓库必须不同', 'transfer');
    if (scene === 'change') {
      if (
        !num(r.originalQty) ||
        !num(r.originalPrice) ||
        !dayText(r.originalDate) ||
        !num(r.price)
      )
        issue('originalQty', '请核对变更前后的数量、价格及交期', 'change');
      if (
        q === num(r.originalQty) &&
        num(r.price) === num(r.originalPrice) &&
        date === dayText(r.originalDate)
      )
        issue('qty', '本行未发生数量、价格或交期变更', 'unchanged');
    }
    const sid = allocationKey(scene, r),
      priorSource = prior.get(sid) ?? [];
    if (r.origin.kind === '售后') {
      if (
        scene !== 'reship' ||
        !r.origin.group ||
        (live && !claims.has(r.origin.group))
      )
        issue(
          'ref',
          '售后月表版本已变化或无法确认，请重新选择来源',
          'claimChanged',
        );
      if (priorSource.some((v) => v.pending))
        issue('ref', '该售后记录已有待核实的补发明细', 'claimPending');
      else if (priorSource.length)
        issue(
          'ref',
          '该售后记录已有补发明细，请对照已登记单据与本次补发依据',
          'claimRepeat',
          '确认',
        );
      else
        issue(
          'qty',
          '请确认已按实际补发方案核对采购数量，未直接采用客诉数量',
          'claimQty',
          '确认',
        );
    }
    if (r.origin.split) {
      const v = splits.get(r.origin.split.id)!;
      if (v.incompatible)
        issue(
          'material',
          '拆分后物料、规格、仓库、货主或单位已变，请从原始需求重新拆分',
          'splitIdentity',
        );
      if (v.remaining < 0)
        issue(
          'qty',
          '原需求 ' +
            v.original +
            '，本次 ' +
            v.current +
            '，其他占用 ' +
            round(v.reserved + v.pending + v.committed) +
            '，超出可分配量 ' +
            -v.remaining +
            '，请调整或重新核定原始需求',
          'splitExceeded',
        );
      else if (v.remaining > 0)
        issue(
          'qty',
          '原需求尚有 ' +
            v.remaining +
            ' ' +
            r.unit +
            ' 未分配，请说明分批原因',
          'splitRemaining',
          '确认',
        );
    }
    if (r.origin.max != null) {
      const total =
        (sid ? sourceSums.get(sid)! : q) +
        priorSource.reduce((n, u) => n + u.qty, 0);
      if (round(total) > r.origin.max)
        issue(
          'qty',
          '超过来源可分配量 ' + r.origin.max + '，含历史占用',
          'sourceMax',
        );
      if (
        (
          [
            'org',
            'unit',
            'material',
            'spec',
            'warehouse',
            'owner',
            'ref',
            'entry',
          ] as const
        ).some((k) => {
          const v = k === 'material' ? r.origin.item : r.origin[k];
          return !!v && v !== (k === 'org' ? org || r.org : r[k]);
        })
      )
        issue(
          'material',
          '明细与已绑定的来源不一致，请重新选择来源',
          'sourceChanged',
        );
      if (
        (allocated.get(sid)?.size ?? 0) > 1 ||
        priorSource.some((u) => u.origin.mode !== r.origin.mode)
      )
        issue('qty', '同一补货计划不能同时使用加急、常规或合并方案', 'mode');
    }
    if (!r.demand) {
      const original = originals.get(r.id);
      if (
        original &&
        (!original.closed ||
          status(original).committed.length ||
          status(original).reserved)
      )
        issue(
          'qty',
          '此行已加入需求池，请从需求池分配，避免重复下单',
          'pooled',
        );
    }
    if (r.demand && pool) {
      const dmd = demandRows.get(r.demand);
      if (
        !dmd ||
        dmd.closed ||
        dmd.scenario !== scene ||
        (
          ['material', 'unit', 'spec', 'org', 'owner', 'warehouse'] as const
        ).some((k) => dmd.row[k] !== r[k])
      )
        issue('qty', '原需求已关闭、不可见或口径变化', 'pool');
      else {
        const open = status(dmd).open;
        if (demandSums.get(r.demand)! > open)
          issue('qty', '超过需求池剩余可分配量 ' + open, 'poolMax');
      }
    }
    if (
      r.available &&
      (!num(r.available) ||
        (sid ? (sourceSums.get(sid) ?? q) : q) > Number(r.available))
    )
      issue('available', '请确认缺口，数量不得超过已核缺口', 'shortage');
    if (['sales', 'production', 'extra'].includes(scene) && live) {
      const src = (sources.get(refKey(r)) ?? []).filter(
        (v) =>
          v.material === r.material &&
          v.unit === r.unit &&
          (!v.warehouse || !r.warehouse || r.warehouse === v.warehouse),
      );
      const total =
        (originalSums.get(refKey(r)) ?? 0) +
        priorSource.reduce((n, u) => n + u.qty, 0);
      if (
        scene === 'production' &&
        live.missing.some((v) => v.startsWith('原始需求')) &&
        ['手工', '粘贴', 'Excel'].includes(r.origin.kind) &&
        r.reason.trim()
      )
        issue(
          'entry',
          '未取得生产模块数据，已采用线下核实的缺料依据',
          'sourceManual',
          '确认',
        );
      else if (src.length !== 1 || round(total) > src[0].open)
        issue(
          'entry',
          '来源分录、单位或最新剩余数量不匹配',
          'sourceLive',
          kind ? '阻止' : '确认',
        );
    }
    const skuStock = stock.get(r.material) ?? [],
      po = purchases.get(r.material) ?? [];
    const stats = live
      ? stockBalance(r, skuStock, po, live.org, day, live.missing)
      : undefined;
    const { refs, choices } = match(r);
    if (
      conflictOffers
        .get(r.material)
        ?.some(
          (o) =>
            o.supplier === r.supplier &&
            o.spec === r.spec &&
            o.unit === r.unit &&
            currencyCode(s, o.currency) === currencyCode(s, r.currency) &&
            o.minimum <= q,
        )
    )
      issue(
        'price',
        '供应商同日同档报价存在冲突，已暂停匹配冲突价格，请核实报价',
        'conflictingQuotes',
        '确认',
      );
    const item = profile('material', r.material)[0];
    const minimum =
      num(r.minimum) || (item?.buyUnit === r.unit && item.minimum) || 0;
    const pack = num(r.pack) ?? 0;
    const proposed = lot(q, minimum, pack);
    facts.set(r.id, { stock: stats, prices: refs, choices, proposed });
    for (const f of ['minimum', 'pack', 'lead', 'usage', 'safety'] as const) {
      if (
        r[f] &&
        (num(r[f]) == null ||
          (f === 'pack' && !num(r[f])) ||
          (f === 'lead' &&
            (!Number.isInteger(Number(r[f])) || Number(r[f]) > 3650)))
      )
        issue(f, fields[f] + '格式无效', 'number');
    }
    if (q && proposed !== q)
      issue('qty', '不符合起订量或包装倍数，建议 ' + proposed, 'lot', '确认');
    if (refs.lastQty && q > refs.lastQty * (1 + rule.qty / 100))
      issue(
        'qty',
        '较最近一笔采购量 ' + refs.lastQty + ' 显著增加',
        'qtyHistory',
        '确认',
      );
    if (num(r.usage) && q > Number(r.usage) * 30 * (1 + rule.qty / 100))
      issue('qty', '高于 30 天预计耗用量', 'usage', '确认');
    const dkey = JSON.stringify([
      r.material,
      r.unit,
      r.supplier,
      r.warehouse,
      date,
      r.owner,
    ]);
    const same = seen.get(dkey);
    if (same)
      issue(
        'qty',
        q === Number(same.qty)
          ? '本批次存在同料、同仓、同量、同交期明细'
          : '本批次存在交期相同的部分重叠需求',
        'duplicate',
        '确认',
      );
    seen.set(dkey, r);
    const overlap = teams.get(r.id);
    if (overlap)
      issue(
        'qty',
        overlap.pending
          ? '团队已有待核实的重叠明细'
          : '团队已有 ' + overlap.count + ' 组同仓同供应商同交期明细，请核对',
        'teamOverlap',
        overlap.pending ? '阻止' : '确认',
      );
    const matched = (pastByItem.get(r.material) ?? []).filter(
      (t) =>
        (!t.unit || t.unit === r.unit) &&
        t.warehouse === r.warehouse &&
        t.supplier === r.supplier &&
        (t.due === date || t.draft === d.id || t.id === r.id),
    );
    const unsafe = matched.find((t) => t.pending || t.id === r.id);
    if (unsafe)
      issue(
        'qty',
        '同一来源已登记或存在待核的重叠批次，请先核对 ' +
          (unsafe.bill || unsafe.batch),
        'pending',
      );
    else if (matched.length)
      issue(
        'qty',
        '本机批次已记录同交期需求 ' +
          round(matched.reduce((n, t) => n + t.qty, 0)) +
          ' ' +
          r.unit +
          '，请核对是否重复',
        'overlap',
        '确认',
      );
    const outstanding = po.filter(
      (t) =>
        t.active &&
        t.pending > 0 &&
        t.unit === r.unit &&
        t.supplier === r.supplier &&
        (!t.warehouse || t.warehouse === r.warehouse),
    );
    if (outstanding.length)
      issue(
        'supplier',
        '金蝶未结订单 ' +
          outstanding[0].ref +
          ' 等 ' +
          outstanding.length +
          ' 行，剩余入库 ' +
          round(outstanding.reduce((n, t) => n + t.pending, 0)) +
          ' ' +
          r.unit,
        'openPO',
        '确认',
      );
    if (['returns', 'change'].includes(scene) && live) {
      const original = po.find(
        (v) =>
          v.ref === r.ref &&
          v.entry === r.entry &&
          v.unit === r.unit &&
          v.supplier === r.supplier &&
          v.approved,
      );
      if (!original) issue('entry', '原订单与分录未匹配', 'original');
      else if (
        scene === 'returns' &&
        (originalSums.get(refKey(r)) ?? q) >
          round(original.stocked - original.returned)
      )
        issue('qty', '退料超过累计入库减退料数量', 'returnMax');
      else if (
        scene === 'change' &&
        (!original.active ||
          original.qty !== num(r.originalQty) ||
          original.gross !== num(r.originalPrice) ||
          original.due !== dayText(r.originalDate) ||
          original.currency !== currencyCode(s, r.currency))
      )
        issue('originalQty', '原单已关闭或原始数据变化', 'old');
    }
    if (
      live &&
      ['restock', 'sales', 'production', 'transfer'].includes(scene) &&
      live.missing.some(
        (t) => t.startsWith('采购在途') || t.startsWith('即时库存'),
      )
    )
      issue(
        'warehouse',
        '在途或库存查询不完整，请缩小范围重新核实',
        'unknownStock',
      );
    if (stats) {
      const strict = ['restock', 'transfer', 'sales', 'production'].includes(
        scene,
      );
      if (stats.uncertain.length)
        issue(
          'owner',
          stats.message +
            '（' +
            stats.uncertain.length +
            ' 行），暂停预计可用量计算',
          'unassignedStock',
          strict ? '阻止' : '确认',
        );
      if (stats.issue)
        issue(
          'warehouse',
          stats.issue + '，暂停自动缺口判断',
          'stock',
          strict ? '阻止' : '提醒',
        );
      else if (
        scene === 'transfer' &&
        stats.available! < (movement.get(transferKey(r)) ?? q)
      )
        issue('qty', '调出量超过同仓可用库存', 'transferStock');
      else if (
        scene !== 'transfer' &&
        stats.expected != null &&
        stats.expected >= (num(r.safety) ?? item?.safety ?? 0) + q
      )
        issue(
          'qty',
          '当前可用与预计在途已覆盖本次数量及安全库存，请确认新增需求',
          'excess',
          '确认',
        );
      if (stats.other)
        issue(
          'warehouse',
          '有 ' +
            stats.other +
            ' 行在途未匹配同仓、交期或审核条件，未计入预计量',
          'transit',
          '提醒',
        );
      if (
        po.some(
          (t) =>
            t.active &&
            t.approved &&
            t.pending > 0 &&
            t.unit === r.unit &&
            t.warehouse === r.warehouse &&
            t.due &&
            t.due <= day,
        )
      )
        issue(
          'warehouse',
          '有已到期的未结订单，请先核对收货状态',
          'latePO',
          scene === 'restock' ? '阻止' : '确认',
        );
      if (r.origin.kind === '补货' && scene === 'restock') {
        if (r.origin.date && day !== r.origin.date)
          issue('due', '补货建议与当前业务日不同，请重新试算', 'stockDate');
        if (
          r.origin.inbound != null &&
          !stats.unknown &&
          stats.horizon !== r.origin.inbound
        )
          issue(
            'warehouse',
            '覆盖期在途从 ' +
              r.origin.inbound +
              ' 变为 ' +
              (stats.horizon ?? '待核') +
              '，请重新试算',
            'inboundChanged',
          );
      }
      if (r.origin.stock && r.origin.stock !== String(stats.available))
        issue(
          'warehouse',
          '可用库存已从 ' +
            r.origin.stock +
            ' 变为 ' +
            (stats.available ?? '待核') +
            '，请重新试算',
          'stockChanged',
          scene === 'restock' ? '阻止' : '确认',
        );
    }
    if (live) {
      const checks: Master[] = [
        'material',
        'warehouse',
        'unit',
        'org',
        'buyer',
        'department',
        'supplier',
        'owner',
        'keeper',
        'destination',
        ...(priced ? ['currency' as const] : []),
      ];
      for (const f of checks) {
        const value =
          f === 'org'
            ? org
            : f === 'currency'
              ? currencyCode(s, r.currency)
              : r[f];
        if (!value) continue;
        if ((f === 'owner' || f === 'keeper') && scene !== 'packaging')
          continue;
        const entries = profile(f, value);
        const type =
          f === 'owner' ? r.ownerType : f === 'keeper' ? r.keeperType : '';
        const matches = type ? entries.filter((v) => type === v.type) : entries;
        if (!matches || matches.length !== 1)
          issue(f, fields[f] + '未能唯一匹配已授权的基础资料', 'master');
        else if (!matches[0].active)
          issue(f, fields[f] + '已禁用或未审核', 'disabled');
      }
      if (item) {
        if (priced && item.canBuy === false)
          issue('material', '该物料未启用采购', 'canBuy');
        if (item.spec && item.spec !== r.spec)
          issue('spec', '与物料档案规格不一致，请匹配 ' + item.spec, 'spec');
        const unit =
          kind === 'subcontract'
            ? item.subUnit
            : priced
              ? item.buyUnit
              : item.unit;
        if (unit && r.unit !== unit)
          issue(
            'unit',
            '目标单位为 ' + unit + '，请使用已核准的换算关系',
            'unit',
          );
        if (priced && item.priceUnit && item.priceUnit !== r.unit)
          issue(
            'unit',
            '计价单位为 ' + item.priceUnit + '，无法按同单位计价',
            'priceUnit',
          );
      }
      const supplier = profile('supplier', r.supplier)[0];
      if (supplier?.license && supplier.license < day)
        issue('supplier', '供应商生产许可已过期', 'license');
      if (supplier?.contract && supplier.contract < date)
        issue('supplier', '登记合同在交期前失效', 'supplierDate', '确认');
      const v = vendors.get(r.supplier)?.[0];
      if (v) {
        if (!v.eligible)
          issue(
            'supplier',
            '供方准入或资料待核 · ' + v.status + ' ' + v.alerts.join('、'),
            'vendor',
            /暂停|驳回/.test(v.status) ? '阻止' : '确认',
          );
        if (v.quality != null && v.quality * 100 < rule.quality)
          issue(
            'supplier',
            '检验合格率低于 ' + rule.quality + '%',
            'quality',
            '确认',
          );
        if (v.quality == null)
          issue(
            'supplier',
            '无检验样本，质量风险未判定',
            'qualityUnknown',
            '提醒',
          );
      } else if (r.supplier)
        issue(
          'supplier',
          '暂无准入与质量记录，需核实供方资格',
          'qualification',
          '确认',
        );
    }
    if (live?.rules?.length) {
      const gross = calcPrice(r);
      const health = vendors.get(r.supplier)?.[0]?.quality;
      for (const rule of live.rules) {
        const { hit, detail } = evaluateRule(rule, {
          库存可用量: stats?.available,
          在途量: stats?.transit,
          安全库存: num(r.safety) ?? item?.safety,
          缺口数量: num(r.available),
          采购单价: gross?.gross,
          采购金额: gross?.amount,
          '30天均价': refs.m30,
          预计逾期天数:
            date && num(r.lead) != null
              ? Math.max(
                  0,
                  Math.round(
                    (Date.parse(shift(day, Math.min(3650, Number(r.lead)))) -
                      Date.parse(date)) /
                      86400000,
                  ),
                )
              : undefined,
          合格率: health == null ? undefined : round(health * 100),
          连续不合格批次: defects.get(JSON.stringify([r.supplier, r.material])),
        });
        if (hit === false) continue;
        const mandatory =
          rule.action === '阻止下单' || rule.action === '主管复核';
        if (hit === undefined) {
          issue(
            'qty',
            rule.title + ' · 缺少规则依据，' + detail,
            'ruleMissing',
            mandatory ? '阻止' : '提醒',
          );
          continue;
        }
        if (rule.action === '主管复核') supervisor = true;
        triggers.push({
          rule: rule.id,
          version: rule.version,
          row: r.id,
          title: rule.title,
          action: rule.action,
          detail,
        });
        issue(
          'qty',
          rule.title + ' · ' + rule.action + ' · ' + detail,
          'policy',
          rule.action === '阻止下单'
            ? '阻止'
            : mandatory || rule.action === '要求说明'
              ? '确认'
              : '提醒',
        );
      }
    }
    if (priced) {
      const p = calcPrice(r);
      if (!r.currency && !required.includes('currency'))
        issue('currency', '请填币别并核对金蝶编码', 'currency');
      if (
        !priceSources.includes(r.priceSource as (typeof priceSources)[number])
      )
        issue('priceSource', '价格来源无效', 'priceSource');
      if (r.priceSource === '临时估价') {
        if (
          !s.allowProvisional ||
          scene !== 'aftersale' ||
          r.price !== '0.01' ||
          !r.priceNote.trim() ||
          num(r.freight || '0') !== 0 ||
          r.basis !== '含税' ||
          r.tax !== '0'
        )
          issue(
            'price',
            '仅售后包材可按设置使用 0.01 含税临时估价，税率填 0，需说明依据且不得计运费',
            'provisional',
          );
        else
          issue(
            'price',
            '临时估价不纳入预算、统计或节省额',
            'temporary',
            '确认',
          );
      } else {
        if (!r.price.trim()) {
          if (!required.includes('price'))
            issue('price', '请填写单价或选择有效报价', 'price');
        } else if (!p)
          issue(
            'price',
            '请核对正单价、税率、金额及运费，单价最多 8 位小数，运费最多 2 位，行金额至少 0.01',
            'price',
          );
        if (num(r.tax) == null || Number(r.tax) > 100)
          issue('tax', '请明确税率，免税填 0', 'tax');
        if (r.priceSource === '手工' && r.price.trim() && !r.priceNote.trim())
          issue('priceNote', '手工定价须说明原因', 'reason');
        if (r.priceSource !== '手工' && !r.priceRef.trim())
          issue('priceRef', '请保留价格依据编号', 'reference');
        if (r.priceSource === '历史成交') {
          if (
            live &&
            !choices.some(
              (o) =>
                o.source === '历史成交' &&
                o.ref === r.priceRef &&
                o.price === p?.gross &&
                (o.tax == null || o.tax === p?.tax),
            )
          )
            issue(
              'priceRef',
              '未核实近 90 天同口径历史成交价，请重新匹配或改手工并说明',
              'staleHistory',
            );
          issue(
            'priceSource',
            '采用历史成交价，需确认当前有效',
            'historical',
            '确认',
          );
        }
        if (scene === 'contract' && r.priceSource !== '合同')
          issue('priceSource', '合同采购必须匹配已复核的有效合同', 'contract');
        if (['合同', '金蝶价目', '报价'].includes(r.priceSource)) {
          const o = choices.find((v) => v.id === r.offerId);
          if (!offerMatches(r, o, day))
            issue(
              'priceRef',
              '请重新匹配有效价格和数量阶梯，未核实的报价可转手工并说明原因',
              'offer',
            );
          else if (o && capacities.get(o.id)?.over)
            issue(
              'qty',
              '累计分配超过合同数量或金额余额，含其他草稿、待核及已登记占用',
              'capacity',
            );
          else if (o?.capacity != null && offerSums.get(o.id)! > o.capacity)
            issue('qty', '累计分配超过合同可用数量', 'capacity');
        }
        for (const f of ['from', 'until'] as const)
          if (
            r[f] &&
            (!dayText(r[f]) ||
              (f === 'from' ? dayText(r[f]) > day : dayText(r[f]) < day))
          )
            issue(f, '价格有效期与业务日不匹配', 'validity');
        if (r.until && dayText(r.until) < date)
          issue('until', '交期超出约定有效期', 'expiry', '确认');
        const best = choices[0];
        const target = best && calcPrice(applyOffer(r, best, day))?.gross;
        const comparison = [
          ['最近成交', refs.latest],
          ['30 天加权均价', refs.m30],
          ['90 天加权均价', refs.m90],
          ['合同或有效报价', target],
        ] as const;
        if (p) {
          const high = comparison.filter(
            ([, v]) => v && p.gross > v * (1 + rule.price / 100) + 1e-8,
          );
          if (high.length)
            issue(
              'price',
              '高于' +
                high.map(([label, v]) => label + ' ' + v).join('、') +
                ' 超过 ' +
                rule.price +
                '%',
              'highPrice',
              '确认',
            );
        }
      }
      if (totals.conflicts.has(r.id))
        issue(
          'freight',
          '同一笔运费跨口径或金额不同，请拆清后再分配',
          'freight',
        );
    }
  }
  for (const group of plan)
    for (const e of group.entries) {
      if (e.sources.length < 2) continue;
      const r = e.row;
      if (!validQuantity(r.qty))
        add('阻止', '合并后数量超限', 'merge', r.id, 'qty');
      if (
        r.offerId &&
        !offerMatches(
          r,
          match(r).choices.find((o) => o.id === r.offerId),
          day,
        )
      )
        add(
          '阻止',
          '合并后价阶不匹配，请重新匹配或关闭合并',
          'tier',
          r.id,
          'qty',
        );
      if (
        priced &&
        calcPrice(r) &&
        Math.abs(
          calcPrice(r)!.amount -
            e.sources.reduce((n, v) => n + (calcPrice(v)?.amount ?? 0), 0),
        ) > 0.001
      )
        add(
          '阻止',
          '合并会改变舍入金额，请关闭合并',
          'rounding',
          r.id,
          'price',
        );
    }
  if (
    scene === 'shipment' &&
    new Set(d.rows.map((r) => dayText(r.due))).size < 2
  )
    add('阻止', '请分配至少两个不同交期', 'shipment');
  if (scene === 'allocation' && new Set(d.rows.map((r) => r.supplier)).size < 2)
    add('阻止', '请分配至少两家供应商', 'allocation');
  for (const v of totals.checks) {
    if (v.over)
      add(
        v.rule.strict ? '阻止' : '确认',
        '超出' +
          v.period +
          '预算 ' +
          v.rule.limit +
          ' ' +
          v.rule.currency +
          '，合计 ' +
          v.sum,
        'budget',
      );
    if (v.missing)
      add(
        v.rule.strict ? '阻止' : '确认',
        '预算含待定价明细，尚不能核实是否达标',
        'incomplete',
      );
  }
  if (!kind)
    add('提醒', '该申请只生成复核文件，不会发送金蝶写入请求', 'handover');
  for (const i of result) {
    const list = byRow.get(i.row) ?? [];
    list.push(i);
    byRow.set(i.row, list);
  }
  const confirm = result.filter((i) => i.level === '确认'),
    blocked = result.filter((i) => i.level === '阻止');
  const identity = [
    org ? '组织 ' + org : '',
    day,
    scenarios[scene][2],
    kind === 'purchase'
      ? s.poType
      : kind === 'request' || kind === 'aftersale'
        ? s.reqType
        : kind === 'subcontract'
          ? 'WWDD01_SYS'
          : '',
  ]
    .filter(Boolean)
    .join(' · ');
  const currencyRefs = s.currencies
    .filter((v) =>
      d.rows.some((r) => r.currency === v.currency || r.currency === v.erp),
    )
    .map((v) => v.currency + ' → ' + v.erp);
  return {
    identity,
    currencyRefs,
    currencyAliases: new Map(s.currencies.map((v) => [v.erp, v.currency])),
    splits,
    triggers,
    plan,
    totals,
    issues: result,
    byRow,
    facts,
    blocked,
    confirm,
    review:
      supervisor ||
      s.requireReview ||
      totals.checks.some((v) => v.review) ||
      (s.reviewExceptions && confirm.length > 0),
  };
}
export type Inspection = ReturnType<typeof inspectDraft>;
function MapBy<T>(rows: T[], key: (v: T) => string) {
  const map = new Map<string, T[]>();
  for (const r of rows) {
    const k = key(r),
      list = map.get(k) ?? [];
    list.push(r);
    map.set(k, list);
  }
  return map;
}
