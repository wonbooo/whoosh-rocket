/** 股票面板的展示格式。 */

export function formatStockPrice(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '—';
  return value.toFixed(2);
}

export function formatStockPercent(value: number): string {
  if (!Number.isFinite(value)) return '—';
  return `${value > 0 ? '+' : ''}${value.toFixed(2)}%`;
}

export function stockTone(value: number): 'up' | 'down' | 'flat' {
  if (value > 0.0001) return 'up';
  if (value < -0.0001) return 'down';
  return 'flat';
}

/** 成交额：元 → 亿/万。 */
export function formatAmount(yuan: number): string {
  if (!Number.isFinite(yuan) || yuan <= 0) return '—';
  if (yuan >= 1e8) return `${(yuan / 1e8).toFixed(2)} 亿`;
  if (yuan >= 1e4) return `${(yuan / 1e4).toFixed(2)} 万`;
  return `${Math.round(yuan)}`;
}
