import type { Position, PositionCurrency } from './positions';

export type PositionView = {
  position: Position;
  price: number;
  quoted: boolean;
  marketValue: number;
  costValue: number;
  pnl: number;
  pnlPercent: number;
  dayPnl: number;
};

export function valuePosition(
  position: Position,
  price: number,
  prevClose: number,
): PositionView {
  const quoted = Number.isFinite(price) && price > 0;
  const marketValue = quoted ? position.quantity * price : 0;
  const costValue = position.quantity * position.cost;
  const pnl = quoted ? marketValue - costValue : 0;
  const pnlPercent = quoted && costValue > 0 ? (pnl / costValue) * 100 : 0;
  const dayPnl =
    quoted && Number.isFinite(prevClose) && prevClose > 0
      ? position.quantity * (price - prevClose)
      : 0;
  return {
    position,
    price,
    quoted,
    marketValue,
    costValue,
    pnl,
    pnlPercent,
    dayPnl,
  };
}

export function sumCurrency(
  views: readonly PositionView[],
): Record<PositionCurrency, number> {
  const totals: Record<PositionCurrency, number> = { CNY: 0, HKD: 0, USD: 0 };
  for (const view of views) {
    if (!view.quoted) continue;
    totals[view.position.currency] += view.marketValue;
  }
  return totals;
}

export function sumPnl(
  views: readonly PositionView[],
): Record<PositionCurrency, number> {
  const totals: Record<PositionCurrency, number> = { CNY: 0, HKD: 0, USD: 0 };
  for (const view of views) {
    if (!view.quoted) continue;
    totals[view.position.currency] += view.pnl;
  }
  return totals;
}

export function sumDayPnl(
  views: readonly PositionView[],
): Record<PositionCurrency, number> {
  const totals: Record<PositionCurrency, number> = { CNY: 0, HKD: 0, USD: 0 };
  for (const view of views) {
    if (!view.quoted) continue;
    totals[view.position.currency] += view.dayPnl;
  }
  return totals;
}

/** 把外币金额折成人民币；汇率不可用时返回 null。 */
export function toCny(
  amount: number,
  currency: PositionCurrency,
  usdCny: number,
  usdHkd: number,
): number | null {
  if (currency === 'CNY') return amount;
  if (!Number.isFinite(usdCny) || usdCny <= 0) return null;
  if (currency === 'USD') return amount * usdCny;
  if (!Number.isFinite(usdHkd) || usdHkd <= 0) return null;
  return (amount / usdHkd) * usdCny;
}
