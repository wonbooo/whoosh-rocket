import { useState } from 'react';
import {
  type AlertKind,
  type AlertSource,
  type AlertStore,
  alertText,
} from '../../market/alerts';
import { MARKET_CATALOG } from '../../market/catalog';
import type { StockEntry } from '../../stocks/model';

const KIND_OPTIONS: Array<{ id: AlertKind; label: string }> = [
  { id: 'above', label: '价格高于' },
  { id: 'below', label: '价格低于' },
  { id: 'changeUp', label: '涨幅达到' },
  { id: 'changeDown', label: '跌幅达到' },
];

/** 到价提醒：规则存在 localStorage，App 的后台行情负责触发。 */
export function AlertView({
  alerts,
  globalWatchlist,
  stockWatchlist,
}: {
  alerts: AlertStore;
  globalWatchlist: string[];
  stockWatchlist: StockEntry[];
}) {
  const [source, setSource] = useState<AlertSource>('global');
  const [symbol, setSymbol] = useState('');
  const [kind, setKind] = useState<AlertKind>('above');
  const [value, setValue] = useState('');
  const [error, setError] = useState('');

  const globalOptions = globalWatchlist.map((item) => ({
    symbol: item,
    name: MARKET_CATALOG.find((entry) => entry.symbol === item)?.label ?? item,
  }));
  const stockOptions = stockWatchlist.map((entry) => ({
    symbol: entry.symbol,
    name: entry.name || entry.code,
  }));
  const options = source === 'global' ? globalOptions : stockOptions;
  const chosen =
    options.find((item) => item.symbol === symbol) ?? options[0] ?? null;
  const changeUnit = kind === 'changeUp' || kind === 'changeDown';

  const submit = (): void => {
    if (!chosen) {
      setError('先给自选里加一个品种');
      return;
    }
    const number = Number(value);
    if (!Number.isFinite(number) || number <= 0) {
      setError('填一个大于 0 的数字');
      return;
    }
    alerts.add({
      source,
      symbol: chosen.symbol,
      name: chosen.name,
      kind,
      value: number,
    });
    setValue('');
    setError('');
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-1.5 px-4 pb-2.5 pt-2">
      {options.length === 0 ? (
        <div className="flex h-full flex-col items-center justify-center gap-2 text-[13px] text-[rgba(43,43,43,0.45)]">
          <span>
            {source === 'global' ? '全球自选还是空的' : '股票自选还是空的'}
          </span>
          <span className="text-[11px]">
            先在对应页签加一个品种，再回来设提醒
          </span>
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
            <select
              className="cute-input !py-1 text-[12px]"
              value={kind}
              onChange={(event) => setKind(event.target.value as AlertKind)}
            >
              {KIND_OPTIONS.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </select>
            <input
              className="cute-input min-w-0 flex-1 !py-1 text-[12px]"
              placeholder={changeUnit ? '百分比，例如 5' : '价格，例如 3650'}
              inputMode="decimal"
              value={value}
              onChange={(event) => setValue(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') submit();
              }}
            />
            <button type="button" className="cute-btn-primary" onClick={submit}>
              添加
            </button>
          </div>
          {error && <div className="text-[11px] text-[#d94f3d]">{error}</div>}
        </>
      )}

      <div className="cute-scroll min-h-0 flex-1 overflow-y-auto border-t border-black/[0.08] pt-1.5">
        {alerts.rules.length === 0 ? (
          <div className="py-3 text-center text-[12px] text-[rgba(43,43,43,0.45)]">
            还没有提醒。设一条，到价时桌宠会冒泡、通知并朗读。
          </div>
        ) : (
          alerts.rules.map((rule) => (
            <div
              key={rule.id}
              className="flex items-center gap-1.5 border-b border-black/[0.05] py-1 last:border-b-0"
            >
              <span className="shrink-0 rounded bg-black/[0.05] px-1 text-[9px] leading-4 text-[rgba(43,43,43,0.5)]">
                {rule.source === 'global' ? '全球' : '股票'}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="truncate text-[12px] font-semibold text-[#2b2b2b]">
                    {rule.name || rule.symbol}
                  </span>
                  <span className="shrink-0 text-[9px] tabular-nums text-[rgba(43,43,43,0.4)]">
                    {rule.symbol}
                  </span>
                  {rule.triggered && (
                    <span className="shrink-0 rounded bg-[#d94f3d]/10 px-1 text-[9px] leading-4 text-[#d94f3d]">
                      已触发
                    </span>
                  )}
                </div>
                <div className="text-[10px] text-[rgba(43,43,43,0.5)]">
                  {alertText(rule)}
                </div>
              </div>
              <button
                type="button"
                className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] ${
                  rule.enabled
                    ? 'bg-[#4a7dff]/10 text-[#385cc4]'
                    : 'bg-black/[0.05] text-[rgba(43,43,43,0.45)]'
                }`}
                onClick={() => alerts.toggle(rule.id)}
              >
                {rule.enabled ? '监控中' : '已停用'}
              </button>
              <button
                type="button"
                title="删除提醒"
                aria-label={`删除提醒 ${rule.name || rule.symbol}`}
                className="shrink-0 rounded-md px-1 text-[13px] leading-none text-[rgba(43,43,43,0.35)] hover:bg-black/[0.06] hover:text-[#d94f3d]"
                onClick={() => alerts.remove(rule.id)}
              >
                ×
              </button>
            </div>
          ))
        )}
      </div>

      <div className="flex items-center justify-between border-t border-black/[0.08] pt-1 text-[10px] text-[rgba(43,43,43,0.4)]">
        <span>只在实时行情下判断，休市不会误报</span>
        <span>{alerts.rules.length} 条</span>
      </div>
    </div>
  );
}
