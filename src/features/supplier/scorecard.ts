import type { SupplierPortrait } from '@/features/supplier/portrait';
import {
  AGILITY_FAST_DAYS,
  AGILITY_SLOW_DAYS,
  scorePolicy,
  type ScoreWeights,
} from '@/features/supplier/supplierTargets';

export type Rating = 'A' | 'B' | 'C';
export type ScaleBasis = 'instock' | 'purchase' | 'none';

export interface ScoreRow {
  supplier: string;
  category: string | null;
  instockAmount: number | null;
  amountChange: number | null;
  instockOrderCount: number | null;
  timeliness: number | null;
  quality: number | null;
  deliveryDays: number | null;
  score: number | null;
  trialScore: number | null;
  rating: Rating | null;
  scaleBasis: ScaleBasis;
  coverage: number;
  withheld: string[];
  changeReason: string;
  portrait: SupplierPortrait;
}

export function normalizeWeights(weights: ScoreWeights): ScoreWeights {
  const values = [
    weights.timeliness,
    weights.quality,
    weights.scale,
    weights.agility,
  ];
  if (values.some((value) => !Number.isFinite(value) || value < 0)) {
    return { timeliness: 0, quality: 0, scale: 0, agility: 0 };
  }
  const sum = values.reduce((total, value) => total + value, 0);
  if (!(sum > 0) || !Number.isFinite(sum)) {
    return { timeliness: 0, quality: 0, scale: 0, agility: 0 };
  }
  return {
    timeliness: weights.timeliness / sum,
    quality: weights.quality / sum,
    scale: weights.scale / sum,
    agility: weights.agility / sum,
  };
}

export function weightsFromPercent(input: ScoreWeights): ScoreWeights {
  return normalizeWeights({
    timeliness: input.timeliness / 100,
    quality: input.quality / 100,
    scale: input.scale / 100,
    agility: input.agility / 100,
  });
}

export function agilityScore(days: number | null): number | null {
  if (days == null || !Number.isFinite(days)) {
    return null;
  }
  const span = AGILITY_SLOW_DAYS - AGILITY_FAST_DAYS;
  const clamped = Math.min(
    AGILITY_SLOW_DAYS,
    Math.max(AGILITY_FAST_DAYS, days),
  );
  return ((AGILITY_SLOW_DAYS - clamped) / span) * 100;
}

export function scaleScore(
  amount: number | null,
  maxAmount: number | null,
): number | null {
  if (amount == null || maxAmount == null || !(maxAmount > 0)) {
    return null;
  }
  return Math.min(100, Math.max(0, (amount / maxAmount) * 100));
}

export function ratingOf(
  score: number | null,
  policy = scorePolicy(''),
): Rating | null {
  if (score == null || !Number.isFinite(score)) {
    return null;
  }
  if (score >= policy.a) {
    return 'A';
  }
  if (score >= policy.b) {
    return 'B';
  }
  return 'C';
}

export function ratingLabel(rating: Rating | null): string {
  if (rating === 'A') {
    return '优秀';
  }
  if (rating === 'B') {
    return '良好';
  }
  if (rating === 'C') {
    return '待改进';
  }
  return '—';
}

export function formatWan(yuan: number | null): string {
  if (yuan == null || !Number.isFinite(yuan)) {
    return '—';
  }
  const wan = yuan / 10000;
  if (wan !== 0 && Math.abs(wan) < 1) {
    if (Math.abs(wan) < 0.000001) return wan < 0 ? '>-0.000001' : '<0.000001';
    return wan.toFixed(6).replace(/0+$/, '').replace(/\.$/, '');
  }
  if (Math.abs(wan) >= 100) {
    return wan.toFixed(0);
  }
  return wan.toFixed(1);
}

export function formatRatioChange(ratio: number | null): string | null {
  if (ratio == null || !Number.isFinite(ratio)) {
    return null;
  }
  if (ratio !== 0 && Math.abs(ratio) < 0.0005)
    return ratio < 0 ? '下降不足 0.05%' : '上升不足 0.05%';
  const text = (ratio * 100).toFixed(1);
  if (ratio > 0) {
    return `+${text}%`;
  }
  return `${text}%`;
}

export function formatDays(days: number | null): string {
  if (days == null || !Number.isFinite(days)) {
    return '—';
  }
  return days.toFixed(1);
}

export function formatScore(
  score: number | null,
  policy = scorePolicy(''),
): string {
  if (score == null || !Number.isFinite(score)) {
    return '—';
  }
  for (let precision = 1; precision <= 4; precision++) {
    const text = score.toFixed(precision);
    if (ratingOf(Number(text), policy) === ratingOf(score, policy)) return text;
  }
  return score < policy.b ? '<' + policy.b : '<' + policy.a;
}

function scaleAmount(portrait: SupplierPortrait): {
  amount: number | null;
  basis: ScaleBasis;
} {
  if (portrait.instockAmount != null) {
    return { amount: portrait.instockAmount, basis: 'instock' };
  }
  if (portrait.purchaseAmount != null) {
    return { amount: portrait.purchaseAmount, basis: 'purchase' };
  }
  return { amount: null, basis: 'none' };
}

function amountChange(portrait: SupplierPortrait): number | null {
  const current = portrait.instockAmount;
  const previous = portrait.previousInstockAmount;
  if (
    portrait.mixedCurrencies ||
    portrait.missingAmounts ||
    portrait.missingPreviousAmounts ||
    current == null ||
    previous == null ||
    !(previous > 0)
  ) {
    return null;
  }
  return (current - previous) / previous;
}

export function scoreSuppliers(
  portraits: SupplierPortrait[],
  weights?: ScoreWeights,
  policy = scorePolicy(''),
  mode: 'reference' | 'trial' = 'reference',
): ScoreRow[] {
  const normalized = normalizeWeights(weights ?? policy.weights);
  // 采购额与实际入库额分别确定比较组。后者缺失时只做参考试算。
  const maximum = new Map<string, number>();
  const group = (p: SupplierPortrait, basis: ScaleBasis) =>
    JSON.stringify([basis, p.currency]);
  const currencies = new Set(
    portraits
      .filter((p) => !p.mixedCurrencies && p.instockAmount != null)
      .map((p) => p.currency),
  );
  for (const portrait of portraits) {
    const { basis, amount } = scaleAmount(portrait);
    if (
      amount != null &&
      Number.isFinite(amount) &&
      !portrait.mixedCurrencies
    ) {
      const key = group(portrait, basis);
      maximum.set(key, Math.max(maximum.get(key) ?? 0, amount));
    }
  }
  const rows = portraits.map((portrait) => {
    const scale = scaleAmount(portrait);
    const parts = [
      {
        value: portrait.timeliness == null ? null : portrait.timeliness * 100,
        weight: normalized.timeliness,
      },
      {
        value: portrait.quality == null ? null : portrait.quality * 100,
        weight: normalized.quality,
      },
      {
        value: portrait.mixedCurrencies
          ? null
          : scaleScore(
              scale.amount,
              maximum.get(group(portrait, scale.basis)) ?? 0,
            ),
        weight: normalized.scale,
      },
      {
        value: agilityScore(portrait.deliveryDays),
        weight: normalized.agility,
      },
    ];
    const usable = parts.filter(
      (part): part is { value: number; weight: number } =>
        part.value != null &&
        Number.isFinite(part.value) &&
        part.value >= 0 &&
        part.value <= 100 &&
        part.weight > 0,
    );
    const weightSum = usable.reduce((sum, part) => sum + part.weight, 0);
    const score =
      weightSum > 0
        ? usable.reduce((sum, part) => sum + part.value * part.weight, 0) /
          weightSum
        : null;
    const withheld: string[] = [];
    if (!weightSum) withheld.push('无有效权重或可用指标');
    else if (
      weightSum < 1 - 1e-8 ||
      portrait.timeliness == null ||
      portrait.quality == null ||
      scale.basis !== 'instock'
    )
      withheld.push('指标不完整');
    if (
      (portrait.matureSamples ?? portrait.orderSamples ?? 0) <
        policy.minOrders ||
      (portrait.inspectionSamples ?? 0) < policy.minInspections
    )
      withheld.push('样本不足');
    if (portrait.mixedUnits) withheld.push('计量单位不同');
    if (portrait.mixedCurrencies || currencies.size > 1)
      withheld.push('币别不一致');
    if (portrait.balanceDifferences) withheld.push('收退数量待核对');
    if (portrait.missingAmounts) withheld.push('入库金额不完整');
    if (portrait.missingSource) withheld.push('来源数据待核实');
    if (portrait.unmatched) withheld.push('归属待核实');
    if (portrait.traces?.some((t) => t.match === '交期顺序分摊'))
      withheld.push('交期分摊待确认');
    if (
      mode === 'trial' ||
      (Object.keys(policy.weights) as (keyof ScoreWeights)[]).some(
        (key) => Math.abs(policy.weights[key] - normalized[key]) > 1e-8,
      )
    )
      withheld.push('个人试算');
    const changeReason = portrait.mixedCurrencies
      ? '币别不一致'
      : portrait.missingAmounts
        ? '金额不完整'
        : portrait.missingPreviousAmounts
          ? '同期金额不完整'
          : portrait.previousInstockAmount == null
            ? '同期无记录'
            : portrait.previousInstockAmount === 0
              ? '同期为零'
              : portrait.previousInstockAmount < 0
                ? '同期为负'
                : portrait.instockAmount == null
                  ? '本期无记录'
                  : '';
    return {
      changeReason,
      portrait,
      coverage: weightSum,
      withheld,
      supplier: portrait.supplier,
      category: portrait.category,
      instockAmount: portrait.instockAmount,
      amountChange: amountChange(portrait),
      instockOrderCount: portrait.instockOrderCount,
      timeliness: portrait.timeliness,
      quality: portrait.quality,
      deliveryDays: portrait.deliveryDays,
      score: withheld.length ? null : score,
      trialScore: withheld.length ? score : null,
      rating: withheld.length ? null : ratingOf(score, policy),
      scaleBasis: scale.basis,
    };
  });
  rows.sort((left, right) => {
    if (left.score == null && right.score == null) {
      return left.supplier.localeCompare(right.supplier, 'zh');
    }
    if (left.score == null) {
      return 1;
    }
    if (right.score == null) {
      return -1;
    }
    if (right.score !== left.score) {
      return right.score - left.score;
    }
    return left.supplier.localeCompare(right.supplier, 'zh');
  });
  return rows;
}
