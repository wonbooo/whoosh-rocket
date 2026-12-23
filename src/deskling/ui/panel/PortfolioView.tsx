import { useEffect, useState } from 'react';
import { fetchQuotes, type MarketQuote } from '../../market/biquote';
import { MARKET_CATALOG } from '../../market/catalog';
import {
  type PositionView,
  sumCurrency,
  sumDayPnl,
  sumPnl,
  toCny,
  valuePosition,
} from '../../market/portfolio';
import {
  type PositionCurrency,
  type PositionSource,
  usePositions,
} from '../../market/positions';
import type { StockEntry } from '../../stocks/model';
import type { StockQuote } from '../../stocks/tencent';

const SYMBOL: Record<PositionCurrency, string> = {
  CNY: '¥',
  HKD: 'HK$',
  USD: '$',
};
const TONE = {
  up: 'text-[#d94f3d]',
  down: 'text-[#2e9e4f]',
  flat: 'text-[rgba(43,43,43,0.5)]',
};

function money(value: number, currency: PositionCurrency): string {
  return `${SYMBOL[currency]}${value.toLocaleString('zh-CN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function pnlText(view: PositionView): string {
  const sign = view.pnl > 0 ? '+' : '';
  return `${sign}${money(view.pnl, view.position.currency)}（${sign}${view.pnlPercent.toFixed(2)}%）`;
}

/** 持仓：数量 × 成本，按当前报价算市值和盈亏；外币按 USDCNH/USDHKD 折人民币。 */
export function PortfolioView({
  globalWatchlist,
  stockWatchlist,
  globalQuotes,
  stockQuotes,
}: {
  globalWatchlist: string[];
  stockWatchlist: StockEntry[];
  globalQuotes: Record<string, MarketQuote>;
  stockQuotes: Record<string, StockQuote>;
}) {
  const positions = usePositions();
  const [source, setSource] = useState<PositionSource>('global');
  const [symbol, setSymbol] = useState('');
  const [quantity, setQuantity] = useState('');
  const [cost, setCost] = useState('');
  const [error, setError] = useState('');
  const [fx, setFx] = useState({ usdCny: 0, usdHkd: 0 });

  useEffect(() => {
    let alive = true;
    const load = async (): Promise<void> => {
      const quotes = await fetchQuotes(['USDCNH', 'USDHKD']).catch(() => null);
      if (!alive || !quotes) return;
      setFx({
        usdCny: quotes.USDCNH?.mid ?? 0,
        usdHkd: quotes.USDHKD?.mid ?? 0,
      });
    };
    void load();
    const timer = window.setInterval(() => void load(), 5 * 60 * 1000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, []);

  const globalOptions = globalWatchlist.map((item) => ({
    symbol: item,
    name: MARKET_CATALOG.find((entry) => entry.symbol === item)?.label ?? item,
    currency: 'USD' as PositionCurrency,
  }));
  const stockOptions = stockWatchlist.map((entry) => ({
    symbol: entry.symbol,
    name: entry.name || entry.code,
    currency: entry.currency,
  }));
  const options = source === 'global' ? globalOptions : stockOptions;
  const chosen =
    options.find((item) => item.symbol === symbol) ?? options[0] ?? null;

  const submit = (): void => {
    if (!chosen) {
      setError('先给自选里加一个品种');
      return;
    }
    const qty = Number(quantity);
    const costPrice = Number(cost);
    if (!Number.isFinite(qty) || qty <= 0) {
      setError('数量要大于 0');
      return;
    }
    if (!Number.isFinite(costPrice) || costPrice < 0) {
      setError('成本价不能为负');
      return;
    }
    positions.add({
      source,
      symbol: chosen.symbol,
      name: chosen.name,
      quantity: qty,
      cost: costPrice,
      currency: chosen.currency,
    });
    setQuantity('');
    setCost('');
    setError('');
  };

  const views = positions.positions.map((position) => {
    if (position.source === 'global') {
      const quote = globalQuotes[position.symbol];
      const price = quote?.mid ?? 0;
      const prev =
        quote && quote.dayDiffPercent > -99
          ? price / (1 + quote.dayDiffPercent / 100)
          : 0;
      return valuePosition(position, price, prev);
    }
    const quote = stockQuotes[position.symbol];
    return valuePosition(position, quote?.price ?? 0, quote?.prevClose ?? 0);
  });
  const marketTotals = sumCurrency(views);
  const pnlTotals = sumPnl(views);
  const dayTotals = sumDayPnl(views);
  const cnyTotal =
    toCny(marketTotals.CNY, 'CNY', fx.usdCny, fx.usdHkd) !== null &&
    toCny(marketTotals.USD, 'USD', fx.usdCny, fx.usdHkd) !== null &&
    toCny(marketTotals.HKD, 'HKD', fx.usdCny, fx.usdHkd) !== null
      ? (toCny(marketTotals.CNY, 'CNY', fx.usdCny, fx.usdHkd) ?? 0) +
        (toCny(marketTotals.USD, 'USD', fx.usdCny, fx.usdHkd) ?? 0) +
        (toCny(marketTotals.HKD, 'HKD', fx.usdCny, fx.usdHkd) ?? 0)
      : null;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-1.5 px-4 pb-2.5 pt-2">
      {options.length === 0 ? (
        <div className="text-[12px] text-[rgba(43,43,43,0.45)]">
          先在自选里加一个品种，再记录持仓。
        </div>
      ) : (
        <>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              className={`rounded-lg px-2 py-1 text-[11px] ${
                source === 'global'
                  ? 'bg-white text-[#2b2b2b] shadow-sm'
                  : 'text-[rgba(43,43,43,0.5)] hover:bg-white/60'
              }`}
              onClick={() => {
                setSource('global');
                setSymbol('');
              }}
            >
              全球
            </button>
            <button
              type="button"
              className={`rounded-lg px-2 py-1 text-[11px] ${
                source === 'stock'
                  ? 'bg-white text-[#2b2b2b] shadow-sm'
                  : 'text-[rgba(43,43,43,0.5)] hover:bg-white/60'
              }`}
              onClick={() => {
                setSource('stock');
                setSymbol('');
              }}
            >
              股票
            </button>
            <select
              className="cute-input min-w-0 flex-1 !py-1 text-[12px]"
              value={chosen?.symbol ?? ''}
              onChange={(event) => setSymbol(event.target.value)}
            >
              {options.map((item) => (
                <option key={item.symbol} value={item.symbol}>
                  {item.name} · {item.symbol}
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-center gap-1.5">
            <input
              className="cute-input min-w-0 flex-1 !py-1 text-[12px]"
              placeholder="数量"
              inputMode="decimal"
              value={quantity}
              onChange={(event) => setQuantity(event.target.value)}
            />
            <input
              className="cute-input min-w-0 flex-1 !py-1 text-[12px]"
              placeholder={`成本价${chosen ? `（${chosen.currency}）` : ''}`}
              inputMode="decimal"
              value={cost}
              onChange={(event) => setCost(event.target.value)}
            />
            <button type="button" className="cute-btn-primary" onClick={submit}>
              记录
            </button>
          </div>
          {error && <div className="text-[11px] text-[#d94f3d]">{error}</div>}
        </>
      )}

      <div className="cute-scroll min-h-0 flex-1 overflow-y-auto border-t border-black/[0.08] pt-1">
        {views.length === 0 ? (
          <div className="py-3 text-center text-[12px] text-[rgba(43,43,43,0.45)]">
            还没有持仓记录。
          </div>
        ) : (
          views.map((view) => {
            const position = view.position;
            const tone =
              view.pnl > 0 ? TONE.up : view.pnl < 0 ? TONE.down : TONE.flat;
            return (
              <div
                key={position.id}
                className="flex items-center gap-1.5 border-b border-black/[0.05] py-1 last:border-b-0"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate text-[12px] font-semibold text-[#2b2b2b]">
                      {position.name}
                    </span>
                    <span className="shrink-0 text-[9px] tabular-nums text-[rgba(43,43,43,0.4)]">
                      {position.symbol}
                    </span>
                  </div>
                  <div className="text-[10px] tabular-nums text-[rgba(43,43,43,0.45)]">
                    {position.quantity} @{' '}
                    {money(position.cost, position.currency)}
                    {view.quoted
                      ? ` · 现价 ${money(view.price, position.currency)}`
                      : ' · 暂无报价'}
                  </div>
                </div>
                <div className="shrink-0 text-right">
                  <div className="text-[12px] font-semibold tabular-nums text-[#1f1f1f]">
                    {view.quoted
                      ? money(view.marketValue, position.currency)
                      : '—'}
                  </div>
                  <div className={`text-[10px] tabular-nums ${tone}`}>
                    {view.quoted ? pnlText(view) : ''}
                  </div>
                </div>
                <button
                  type="button"
                  title="删除持仓"
                  aria-label={`删除持仓 ${position.name}`}
                  className="shrink-0 rounded-md px-1 text-[13px] leading-none text-[rgba(43,43,43,0.35)] hover:bg-black/[0.06] hover:text-[#d94f3d]"
                  onClick={() => positions.remove(position.id)}
                >
                  ×
                </button>
              </div>
            );
          })
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 border-t border-black/[0.08] pt-1 text-[10px] tabular-nums text-[rgba(43,43,43,0.45)]">
        <span>
          {(['CNY', 'USD', 'HKD'] as const)
            .filter((currency) => marketTotals[currency] !== 0)
            .map(
              (currency) =>
                `${currency} ${money(marketTotals[currency], currency)}`,
            )
            .join(' · ') || '暂无持仓市值'}
        </span>
        <span>
          {cnyTotal !== null
            ? `≈ ¥${cnyTotal.toLocaleString('zh-CN', { maximumFractionDigits: 2 })}`
            : '汇率未取到'}
          {' · 盈亏 '}
          {(['CNY', 'USD', 'HKD'] as const)
            .filter((currency) => pnlTotals[currency] !== 0)
            .map(
              (currency) =>
                `${currency} ${money(pnlTotals[currency], currency)}`,
            )
            .join(' / ') || '—'}
          {' · 今日 '}
          {(['CNY', 'USD', 'HKD'] as const)
            .filter((currency) => dayTotals[currency] !== 0)
            .map(
              (currency) =>
                `${currency} ${money(dayTotals[currency], currency)}`,
            )
            .join(' / ') || '—'}
        </span>
      </div>
    </div>
  );
}
