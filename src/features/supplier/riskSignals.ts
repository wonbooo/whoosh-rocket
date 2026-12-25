import type {
  MonthRatePoint,
  SupplierPortrait,
} from '@/features/supplier/portrait';
import { PRICE_SPIKE, RATE_TARGET } from '@/features/supplier/supplierTargets';
import { formatWan } from '@/features/supplier/scorecard';

export type RiskKind = 'overdue' | 'delay' | 'quality' | 'price';
export type RiskSource = 'rule' | 'ai';

export interface RiskSignal {
  id: string;
  kind: RiskKind;
  title: string;
  detail: string;
  action: string;
  facts: string;
}

export interface RiskNarrative {
  id: string;
  title: string;
  detail: string;
  action: string;
}

export interface DisplayRisk extends RiskSignal {
  source: RiskSource;
}

export function trailingLowMonths(
  months: MonthRatePoint[],
  target = RATE_TARGET,
): number {
  const ordered = months
    .filter((item) => item.settled !== false)
    .sort((left, right) => left.month.localeCompare(right.month));
  let streak = 0;
  for (let index = ordered.length - 1; index >= 0; index -= 1) {
    const { rate, month } = ordered[index];
    const following = ordered[index + 1];
    if (following) {
      const [year, num] = month.split('-').map(Number);
      const [nextYear, next] = following.month.split('-').map(Number);
      if ((nextYear - year) * 12 + next - num !== 1) break;
    }
    if (rate == null || rate >= target) {
      break;
    }
    streak += 1;
  }
  return streak;
}

function percent(rate: number): string {
  return `${(rate * 100).toFixed(1)}%`;
}

function joinNames(names: string[]): string {
  return [...names]
    .sort((left, right) => left.localeCompare(right, 'zh'))
    .join('、');
}

export function buildRiskSignals(
  portraits: SupplierPortrait[],
  target = RATE_TARGET,
): RiskSignal[] {
  const signals: RiskSignal[] = [];
  const overdue = portraits.filter((portrait) => portrait.overdueLines > 0);
  if (overdue.length > 0) {
    const lines = overdue.reduce((sum, row) => sum + row.overdueLines, 0);
    const quantities = new Map<string, number>();
    for (const row of overdue) {
      for (const { unit, qty } of row.overdueByUnit ?? [
        { unit: '', qty: row.overdueQty ?? 0 },
      ])
        quantities.set(unit, (quantities.get(unit) ?? 0) + qty);
    }
    const qty = Array.from(
      quantities,
      ([unit, amount]) =>
        amount.toLocaleString('zh-CN', { maximumFractionDigits: 12 }) + unit,
    ).join('、');
    const amounts = overdue.map((row) => row.overdueAmount);
    const amount =
      new Set(overdue.map((p) => p.currency)).size === 1 &&
      overdue.every((p) => !p.mixedCurrencies) &&
      amounts.every((value) => value != null)
        ? amounts.reduce<number>((sum, value) => sum + (value ?? 0), 0)
        : null;
    const money =
      amount == null
        ? ''
        : `、未到金额约 ${formatWan(amount)} 万${overdue[0].currency ?? '元'}`;
    const facts = `逾期 ${lines} 行、未到数量 ${qty}${money}，涉及${joinNames(overdue.map((row) => row.supplier))}`;
    signals.push({
      id: 'overdue',
      kind: 'overdue',
      title: '逾期未到',
      detail: facts,
      action:
        '优先核对交期已过仍未收货的订单，确认是催货、关闭还是取消后未同步。',
      facts,
    });
  }

  const delayed = portraits.flatMap((portrait) => {
    const streak = trailingLowMonths(portrait.monthTimeliness, target);
    if (streak < 2) {
      return [];
    }
    const recent = portrait.monthTimeliness
      .filter((item) => item.settled !== false)
      .sort((left, right) => left.month.localeCompare(right.month))
      .slice(-streak)
      .map((item) => (item.rate == null ? '—' : percent(item.rate)));
    return [
      `${portrait.supplier}连续${streak}个月及时率低于${percent(target)}（已过宽限的完整月份，最近 ${recent.join('、')}）`,
    ];
  });
  if (delayed.length > 0) {
    const facts = delayed.join('；');
    signals.push({
      id: 'delay',
      kind: 'delay',
      title: '连续延误',
      detail: facts,
      action: '按月核对延误分录与约定交期，再与供应商确认交付计划。',
      facts,
    });
  }

  const weakQuality = portraits.filter(
    (portrait) => portrait.quality != null && portrait.quality < target,
  );
  if (weakQuality.length > 0) {
    const facts = weakQuality
      .map((portrait) => {
        const rate = portrait.quality ?? 0;
        const gap = (target - rate) * 100;
        return `${portrait.supplier}已检数量合格率${percent(rate)}，低于目标${gap.toFixed(1)}个百分点`;
      })
      .join('；');
    signals.push({
      id: 'quality',
      kind: 'quality',
      title: '合格率低于目标',
      detail: facts,
      action: '要求提交整改并复检，合格率回到目标前不再扩大采购份额。',
      facts,
    });
  }

  const events = portraits.filter(
    (p) =>
      (p.unqualifiedEvents ?? 0) > 0 &&
      (p.quality == null || p.quality >= target),
  );
  if (events.length) {
    const facts = events
      .map(
        (p) => p.supplier + '有 ' + p.unqualifiedEvents + ' 条不合格检验分录',
      )
      .join('，');
    signals.push({
      id: 'quality-events',
      kind: 'quality',
      title: '不合格检验记录',
      detail: facts,
      action: '按检验单和单位复核不合格原因及处置进度。',
      facts,
    });
  }

  const spikes = portraits.filter(
    (portrait) =>
      portrait.priceChange != null && portrait.priceChange >= PRICE_SPIKE,
  );
  if (spikes.length > 0) {
    const facts = spikes
      .map(
        (portrait) =>
          `${portrait.supplier} ${portrait.priceMonth ?? '最近采购月'} 同品含税价较前期上涨${((portrait.priceChange ?? 0) * 100).toFixed(1)}%` +
          (portrait.priceCoverage != null
            ? `（可比 ${portrait.priceItems} 项，覆盖当月金额 ${(portrait.priceCoverage * 100).toFixed(1)}%）`
            : ''),
      )
      .join('；');
    signals.push({
      id: 'price',
      kind: 'price',
      title: '同品采购价格上涨',
      detail: facts,
      action: '与供应商复核涨价原因，并评估安全库存和替代来源。',
      facts,
    });
  }
  return signals;
}

export function parseRiskNarratives(text: string): RiskNarrative[] {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const source = fenced?.[1] ?? text;
  const start = source.indexOf('{');
  const end = source.lastIndexOf('}');
  if (start < 0 || end <= start) {
    return [];
  }
  try {
    const parsed: unknown = JSON.parse(source.slice(start, end + 1));
    if (!parsed || typeof parsed !== 'object' || !('items' in parsed)) {
      return [];
    }
    const items = (parsed as { items?: unknown }).items;
    if (!Array.isArray(items)) {
      return [];
    }
    return items.flatMap((item) => {
      if (!item || typeof item !== 'object') {
        return [];
      }
      const record = item as Partial<RiskNarrative>;
      if (
        typeof record.id !== 'string' ||
        typeof record.title !== 'string' ||
        typeof record.detail !== 'string'
      ) {
        return [];
      }
      return [
        {
          id: record.id,
          title: record.title,
          detail: record.detail,
          action: typeof record.action === 'string' ? record.action : '',
        },
      ];
    });
  } catch {
    return [];
  }
}

// 模型只能选择预先审核过的标题。事实、动作与姓名不进入 AI 请求或由 AI 修改。
const titles: Record<RiskKind, string[]> = {
  overdue: ['交期已过', '核实未到货订单'],
  delay: ['交付连续延误', '关注交期变化'],
  quality: ['核实来料质量', '合格率未达标'],
  price: ['复核采购价格', '采购价格上涨'],
};
export function mergeRiskNarratives(
  signals: RiskSignal[],
  narratives: RiskNarrative[],
): DisplayRisk[] {
  return signals.map((signal) => {
    const matches = narratives.filter((n) => n.id === signal.id);
    const selected = matches[0];
    if (
      matches.length !== 1 ||
      !titles[signal.kind]?.includes(selected.title) ||
      selected.detail !== '{{facts}}' ||
      selected.action
    )
      return { ...signal, source: 'rule' };
    return { ...signal, title: selected.title, source: 'ai' };
  });
}
export function riskPrompt(signals: RiskSignal[]) {
  return JSON.stringify(
    signals.map((s) => ({ id: s.id, titles: titles[s.kind] })),
  );
}
export const FREELM_SYSTEM =
  '为每个采购风险从 titles 中选择一个清楚的标题。仅返回 JSON {"items":[{"id":"输入的id","title":"选定标题","detail":"{{facts}}","action":""}]}。';
