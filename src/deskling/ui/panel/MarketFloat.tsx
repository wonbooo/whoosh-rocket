import { useEffect } from 'react';
import { quoteFeed } from '../../market/quoteFeed';
import { type RefObject, useState } from 'react';
import type { AlertStore } from '../../market/alerts';
import type { MarketQuote } from '../../market/biquote';
import type { StockEntry } from '../../stocks/model';
import type { StockQuote } from '../../stocks/tencent';
import { AlertView } from './AlertView';
import { MarketView } from './MarketView';
import { PortfolioView } from './PortfolioView';
import { StockView } from './StockView';

type Tab = 'market' | 'stocks' | 'positions' | 'alerts';

const TAB_KEY = 'deskling.market.tab';
const TAB_ACTIVE =
  'rounded-lg bg-white px-2 py-1 text-[12px] text-[#2b2b2b] shadow-sm';
const TAB_IDLE =
  'rounded-lg px-2 py-1 text-[12px] text-[rgba(43,43,43,0.5)] hover:bg-white/60';

function readTab(): Tab {
  try {
    const saved = localStorage.getItem(TAB_KEY);
    return saved === 'stocks' || saved === 'positions' || saved === 'alerts'
      ? saved
      : 'market';
  } catch {
    return 'market';
  }
}

function saveTab(tab: Tab): void {
  try {
    localStorage.setItem(TAB_KEY, tab);
  } catch {
    /* 存储不可用时只影响下次默认页签 */
  }
}

/** 行情浮层：全球 / 股票 / 提醒，打开时轮询自选。 */
export function MarketFloat({
  open,
  enabled,
  alerts,
  globalWatchlist,
  stockWatchlist,
  globalQuotes,
  stockQuotes,
  petHeight,
  onClose,
  panelRef,
}: {
  open: boolean;
  enabled: boolean;
  alerts: AlertStore;
  globalWatchlist: string[];
  stockWatchlist: StockEntry[];
  globalQuotes: Record<string, MarketQuote>;
  stockQuotes: Record<string, StockQuote>;
  petHeight: number;
  onClose: () => void;
  panelRef: RefObject<HTMLDivElement | null>;
}) {
  const [tab, setTab] = useState<Tab>(readTab);
  useEffect(() => {
    if (enabled && open) {
      quoteFeed.panel(tab);
      return () => quoteFeed.panel('');
    }
  }, [tab, enabled, open]);
  const choose = (next: Tab): void => {
    setTab(next);
    saveTab(next);
  };
  return (
    <div
      id="market-panel"
      ref={panelRef}
      className="speech-card cute pointer-events-auto absolute left-1/2 z-[7] flex w-[min(500px,94%)] -translate-x-1/2 flex-col overflow-hidden"
      style={{
        bottom: petHeight + 8,
        height: `min(380px, calc(100vh - ${petHeight + 16}px))`,
      }}
      hidden={!open}
      role="dialog"
      aria-label="行情"
    >
      <div className="flex h-[34px] shrink-0 items-center gap-2.5 border-b border-black/[0.07] px-4">
        <span className="text-[15px] font-semibold text-[#2b2b2b]">行情</span>
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            className={tab === 'market' ? TAB_ACTIVE : TAB_IDLE}
            onClick={() => choose('market')}
          >
            全球
          </button>
          <button
            type="button"
            className={tab === 'stocks' ? TAB_ACTIVE : TAB_IDLE}
            onClick={() => choose('stocks')}
          >
            股票
          </button>
          <button
            type="button"
            className={tab === 'positions' ? TAB_ACTIVE : TAB_IDLE}
            onClick={() => choose('positions')}
          >
            持仓
          </button>
          <button
            type="button"
            className={tab === 'alerts' ? TAB_ACTIVE : TAB_IDLE}
            onClick={() => choose('alerts')}
          >
            提醒
          </button>
        </div>
        <span className="flex-1" />
        <button
          id="market-close"
          type="button"
          title="关闭"
          className="rounded-md px-2 py-0.5 text-[17px] leading-none text-[rgba(43,43,43,0.45)] hover:bg-black/[0.06] hover:text-[#2b2b2b]"
          onClick={onClose}
        >
          ✕
        </button>
      </div>
      {!enabled ? (
        <p className="p-5 text-sm">
          行情已停用或暂停。请在主窗口的「本机诊断」中查看桌宠设置。
        </p>
      ) : tab === 'market' ? (
        <MarketView active={open} />
      ) : tab === 'stocks' ? (
        <StockView active={open} />
      ) : tab === 'positions' ? (
        <PortfolioView
          globalWatchlist={globalWatchlist}
          stockWatchlist={stockWatchlist}
          globalQuotes={globalQuotes}
          stockQuotes={stockQuotes}
        />
      ) : (
        <AlertView
          alerts={alerts}
          globalWatchlist={globalWatchlist}
          stockWatchlist={stockWatchlist}
        />
      )}
    </div>
  );
}
