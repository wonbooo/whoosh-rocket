import { useEffect, useMemo, useRef, useState } from 'react';
import { readGroup, writeGroup } from '../../market/groups';
import { fetchAktools, readAktoolsUrl } from '../../stocks/aktools';
import {
  formatAmount,
  formatStockPercent,
  formatStockPrice,
  stockTone,
} from '../../stocks/format';
import { entryFromInput, type StockEntry } from '../../stocks/model';
import { searchPopularStocks } from '../../stocks/popular';
import { searchStocks } from '../../stocks/search';
import {
  marketSession,
  todayInMarket,
  todayInShanghai,
} from '../../stocks/session';
import { type KlinePeriod, MARKET_CLOCK_SYMBOL } from '../../stocks/tencent';
import { useStockKline } from '../../stocks/useStockKline';
import { useStockQuotes } from '../../stocks/useStockQuotes';
import { useStockWatchlist } from '../../stocks/useStockWatchlist';
import { MAX_STOCKS, normalizeStockWatchlist } from '../../stocks/watchlist';
import { pushHistory, readHistory } from './history';
import { moveItem } from './reorder';
import { StockChart } from './StockChart';
import {
  cycleSort,
  readSort,
  SORT_LABEL,
  type SortMode,
  writeSort,
} from './sort';
import { useReorder } from './useReorder';

const SORT_KEY = 'deskling.stocks.sort';
const HISTORY_KEY = 'deskling.stocks.history';
const GROUP_KEY = 'deskling.stocks.group';

const TONE_CLASS = {
  up: 'text-[#d94f3d]',
  down: 'text-[#2e9e4f]',
  flat: 'text-[rgba(43,43,43,0.5)]',
} as const;

const MARKET_LABEL = {
  SH: '沪A',
  SZ: '深A',
  BJ: '京A',
  HK: '港股',
  US: '美股',
} as const;
const KIND_LABEL = {
  stock: 'A股',
  etf: 'ETF',
  index: '指数',
  bond: '可转债',
  hk: '港股',
  us: '美股',
} as const;

function badgeLabel(entry: StockEntry): string {
  return entry.kind === 'stock'
    ? MARKET_LABEL[entry.market]
    : KIND_LABEL[entry.kind];
}

function toInfoRows(value: unknown): Array<[string, string]> {
  const raw = Array.isArray(value)
    ? value
    : value &&
        typeof value === 'object' &&
        Array.isArray((value as { data?: unknown }).data)
      ? (value as { data: unknown[] }).data
      : [];
  const rows: Array<[string, string]> = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const record = item as Record<string, unknown>;
    const key = record.item ?? record.key ?? record.name;
    const val = record.value ?? record.val ?? record.数据;
    if (typeof key !== 'string' || key.trim() === '') continue;
    rows.push([key.trim().slice(0, 24), String(val ?? '').slice(0, 80)]);
    if (rows.length >= 14) break;
  }
  return rows;
}

function toNewsRows(value: unknown): Array<[string, string]> {
  const raw = Array.isArray(value)
    ? value
    : value &&
        typeof value === 'object' &&
        Array.isArray((value as { data?: unknown }).data)
      ? (value as { data: unknown[] }).data
      : [];
  const rows: Array<[string, string]> = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const record = item as Record<string, unknown>;
    const title = record.新闻标题 ?? record.title ?? record.name;
    const time =
      record.发布时间 ?? record.time ?? record.date ?? record.文章来源;
    if (typeof title !== 'string' || !title.trim()) continue;
    rows.push([title.trim().slice(0, 24), String(time ?? '').slice(0, 80)]);
    if (rows.length >= 4) break;
  }
  return rows;
}

/** 多市场自选：A股/ETF/指数走腾讯，港股/美股走腾讯+东财，交易时段 5 秒刷新。 */
export function StockView({ active }: { active: boolean }) {
  const { watchlist, update } = useStockWatchlist();
  const { quotes, loading, error, updatedAt, refresh } = useStockQuotes(
    active,
    watchlist,
  );
  const reorder = useReorder((from, to) =>
    update(moveItem(watchlist, from, to)),
  );
  const [sortMode, setSortMode] = useState<SortMode>(() => readSort(SORT_KEY));
  const cycleSortMode = (): void => {
    const next = cycleSort(sortMode);
    setSortMode(next);
    writeSort(SORT_KEY, next);
  };
  const [groupFilter, setGroupFilter] = useState(() => readGroup(GROUP_KEY));
  const groups = [
    '全部',
    ...new Set(watchlist.map((entry) => KIND_LABEL[entry.kind])),
  ];
  const activeGroup = groups.includes(groupFilter) ? groupFilter : '全部';
  const filteredWatchlist = useMemo(
    () =>
      activeGroup === '全部'
        ? watchlist
        : watchlist.filter((entry) => KIND_LABEL[entry.kind] === activeGroup),
    [watchlist, activeGroup],
  );
  const displayWatchlist = useMemo(() => {
    if (sortMode === 'manual') return filteredWatchlist;
    const next = [...filteredWatchlist];
    if (sortMode === 'change') {
      next.sort(
        (left, right) =>
          (quotes[right.symbol]?.changePercent ?? Number.NEGATIVE_INFINITY) -
          (quotes[left.symbol]?.changePercent ?? Number.NEGATIVE_INFINITY),
      );
    } else {
      next.sort((left, right) =>
        (quotes[left.symbol]?.name || left.name || left.code).localeCompare(
          quotes[right.symbol]?.name || right.name || right.code,
          'zh-CN',
        ),
      );
    }
    return next;
  }, [filteredWatchlist, sortMode, quotes]);
  const [editing, setEditing] = useState(false);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<StockEntry[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [recent, setRecent] = useState(() => readHistory(HISTORY_KEY));
  const [selected, setSelected] = useState('');
  const [period, setPeriod] = useState<KlinePeriod>('day');
  const [infoOpen, setInfoOpen] = useState(false);
  const [infoLoading, setInfoLoading] = useState(false);
  const [infoError, setInfoError] = useState('');
  const [infoRows, setInfoRows] = useState<Array<[string, string]>>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!active) {
      setEditing(false);
      setQuery('');
      setResults([]);
      setSearchError('');
    }
  }, [active]);

  useEffect(() => {
    if (editing) requestAnimationFrame(() => inputRef.current?.focus());
  }, [editing]);

  useEffect(() => {
    if (!editing) return;
    const text = query.trim();
    if (!text) {
      setResults([]);
      setSearchError('');
      setSearching(false);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      setSearching(true);
      searchStocks(text)
        .then((list) => {
          if (cancelled) return;
          setResults(list);
          setSearchError('');
        })
        .catch((reason: unknown) => {
          if (cancelled) return;
          setResults([]);
          setSearchError(
            reason instanceof Error ? reason.message : String(reason),
          );
        })
        .finally(() => {
          if (!cancelled) setSearching(false);
        });
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [editing, query]);

  const add = (entry: StockEntry): void => {
    if (watchlist.some((item) => item.symbol === entry.symbol)) return;
    const next = normalizeStockWatchlist([...watchlist, entry]);
    if (next.length === watchlist.length) return;
    update(next);
    if (query.trim()) setRecent(pushHistory(HISTORY_KEY, query));
    setQuery('');
    setResults([]);
  };

  const remove = (symbol: string): void => {
    if (selected === symbol) setSelected('');
    update(watchlist.filter((entry) => entry.symbol !== symbol));
  };

  const openInfo = async (entry: StockEntry | null): Promise<void> => {
    if (!entry) return;
    setInfoOpen(true);
    setInfoLoading(true);
    setInfoError('');
    setInfoRows([]);
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 7000);
    try {
      const base = readAktoolsUrl();
      const [info, news] = await Promise.allSettled([
        fetchAktools(
          base,
          'stock_individual_info_em',
          { symbol: entry.code },
          controller.signal,
        ),
        fetchAktools(
          base,
          'stock_news_em',
          { symbol: entry.code },
          controller.signal,
        ),
      ]);
      const rows = [
        ...(info.status === 'fulfilled' ? toInfoRows(info.value) : []),
        ...(news.status === 'fulfilled' ? toNewsRows(news.value) : []),
      ];
      if (rows.length === 0) {
        throw info.status === 'rejected'
          ? info.reason
          : news.status === 'rejected'
            ? news.reason
            : new Error('返回里没有可读字段');
      }
      setInfoRows(rows);
    } catch (reason) {
      setInfoError(
        `AKTools 读取失败：${reason instanceof Error ? reason.message : String(reason)}。请在 设置 → 行情 里填地址，并先运行 aktools。`,
      );
    } finally {
      window.clearTimeout(timer);
      setInfoLoading(false);
    }
  };

  const selectedEntry =
    watchlist.find((entry) => entry.symbol === selected) ?? null;
  const {
    bars: klineBars,
    loading: klineLoading,
    error: klineError,
  } = useStockKline(selectedEntry, period);

  useEffect(() => {
    if (selected && !watchlist.some((entry) => entry.symbol === selected))
      setSelected('');
  }, [watchlist, selected]);

  const aShareSession = marketSession('SH');
  const todayA = todayInShanghai();
  const clock = quotes[MARKET_CLOCK_SYMBOL];
  const full = watchlist.length >= MAX_STOCKS;
  const typed = query.trim();
  const localResults = searchPopularStocks(query);
  const localSymbols = new Set(localResults.map((item) => item.symbol));
  const remoteResults = results.filter(
    (item) => !localSymbols.has(item.symbol),
  );
  const direct = entryFromInput(typed);
  const directVisible = Boolean(
    direct &&
    !watchlist.some((entry) => entry.symbol === direct.symbol) &&
    !localSymbols.has(direct.symbol) &&
    remoteResults.every((entry) => entry.symbol !== direct.symbol),
  );
  const updated = updatedAt
    ? new Date(updatedAt).toLocaleTimeString('zh-CN', { hour12: false })
    : '';

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-1.5 px-4 pb-2.5 pt-2">
      {selectedEntry && !editing ? (
        <StockChart
          name={
            quotes[selectedEntry.symbol]?.name ||
            selectedEntry.name ||
            selectedEntry.code
          }
          bars={klineBars}
          period={period}
          onPeriodChange={setPeriod}
          onInfo={() => void openInfo(selectedEntry)}
          expanded
          loading={klineLoading}
          error={klineError}
          onClose={() => setSelected('')}
        />
      ) : (
        <>
          <div
            data-reorder-scroll=""
            className="cute-scroll min-h-0 flex-1 overflow-y-auto"
          >
            {watchlist.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center gap-2 text-[13px] text-[rgba(43,43,43,0.45)]">
                <span>还没有自选股票</span>
                <button
                  type="button"
                  className="cute-btn-primary"
                  onClick={() => setEditing(true)}
                >
                  添加 A 股
                </button>
              </div>
            ) : (
              displayWatchlist.map((entry, index) => {
                const quote = quotes[entry.symbol];
                const session = marketSession(entry.market);
                const today = todayInMarket(entry.market);
                const aShareHoliday =
                  entry.market === 'SH' ||
                  entry.market === 'SZ' ||
                  entry.market === 'BJ'
                    ? Boolean(
                        clock?.date &&
                        clock.date !== todayA &&
                        session.label !== '未开盘' &&
                        session.label !== '集合竞价',
                      )
                    : false;
                const overseasHoliday =
                  (entry.market === 'HK' || entry.market === 'US') &&
                  session.open &&
                  Boolean(quote?.date && quote.date !== today);
                const holiday = aShareHoliday || overseasHoliday;
                const marketClosed = !session.open || holiday;
                const marketLabel = holiday ? '休市' : session.label;
                const stopped = Boolean(
                  quote && (quote.date !== today || quote.price <= 0),
                );
                const badge = marketClosed
                  ? marketLabel
                  : stopped
                    ? '停牌'
                    : '';
                const live = !marketClosed && !stopped;
                const toneKey =
                  live && quote ? stockTone(quote.changePercent) : 'flat';
                const tone = TONE_CLASS[toneKey];
                const arrow =
                  toneKey === 'up' ? '▲ ' : toneKey === 'down' ? '▼ ' : '';
                const name = quote?.name || entry.name || entry.code;
                const edge = reorder.edgeOf(index);
                return (
                  <div
                    key={entry.symbol}
                    data-reorder-row=""
                    className={`flex items-start gap-2 border-b border-black/[0.05] py-1.5 last:border-b-0 ${
                      selected === entry.symbol ? 'bg-black/[0.03]' : ''
                    } ${reorder.dragIndex === index ? 'opacity-50' : ''}`}
                    style={
                      edge
                        ? {
                            boxShadow:
                              edge === 'before'
                                ? 'inset 0 2px 0 #4a7dff'
                                : 'inset 0 -2px 0 #4a7dff',
                          }
                        : undefined
                    }
                  >
                    {sortMode === 'manual' && activeGroup === '全部' ? (
                      <span
                        role="button"
                        aria-label={`拖动排序 ${name}`}
                        title="按住拖动排序"
                        className="mt-0.5 -ml-1 shrink-0 cursor-grab touch-none select-none rounded px-1 py-0.5 text-[14px] leading-none text-[rgba(43,43,43,0.3)] hover:bg-black/[0.05] hover:text-[rgba(43,43,43,0.65)] active:cursor-grabbing"
                        onPointerDown={(event) =>
                          reorder.startDrag(index, event)
                        }
                      >
                        ⋮⋮
                      </span>
                    ) : (
                      <span className="mt-0.5 -ml-1 w-[18px] shrink-0" />
                    )}
                    <button
                      type="button"
                      className="flex min-w-0 flex-1 items-start gap-2 text-left"
                      title="查看 K 线"
                      aria-expanded={selected === entry.symbol}
                      onClick={() =>
                        setSelected(
                          selected === entry.symbol ? '' : entry.symbol,
                        )
                      }
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-[13px] font-semibold text-[#2b2b2b]">
                            {name}
                          </span>
                          <span className="shrink-0 text-[10px] tabular-nums text-[rgba(43,43,43,0.4)]">
                            {entry.code}
                          </span>
                          {entry.currency !== 'CNY' && (
                            <span className="shrink-0 text-[9px] text-[rgba(43,43,43,0.35)]">
                              {entry.currency}
                            </span>
                          )}
                          {badge && (
                            <span className="shrink-0 rounded bg-black/[0.05] px-1 text-[10px] leading-4 text-[rgba(43,43,43,0.5)]">
                              {badge}
                            </span>
                          )}
                        </div>
                        <div className="truncate text-[11px] tabular-nums text-[rgba(43,43,43,0.45)]">
                          {quote
                            ? `高 ${formatStockPrice(quote.high)} · 低 ${formatStockPrice(
                                quote.low,
                              )} · 额 ${formatAmount(quote.amount)}`
                            : '暂无报价'}
                        </div>
                      </div>
                      <div className="shrink-0 text-right">
                        <div className="text-[17px] font-bold leading-tight tabular-nums text-[#1f1f1f]">
                          {quote ? formatStockPrice(quote.price) : '—'}
                        </div>
                        <div
                          className={`text-[12px] font-semibold tabular-nums ${tone}`}
                        >
                          {quote && !stopped
                            ? `${arrow}${formatStockPercent(quote.changePercent)}`
                            : ''}
                        </div>
                      </div>
                    </button>
                    <button
                      type="button"
                      title="移出自选"
                      aria-label={`移出自选 ${name}`}
                      className="rounded-md px-1 text-[14px] leading-none text-[rgba(43,43,43,0.35)] hover:bg-black/[0.06] hover:text-[#d94f3d]"
                      onClick={() => remove(entry.symbol)}
                    >
                      ×
                    </button>
                  </div>
                );
              })
            )}
          </div>

          {editing ? (
            <div className="border-t border-black/[0.08] pt-1.5">
              <div className="flex gap-2">
                <input
                  id="stock-query"
                  ref={inputRef}
                  className="cute-input"
                  placeholder="搜索股票：茅台 / 600519 / 平安银行"
                  spellCheck={false}
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                />
                <button
                  type="button"
                  className="cute-btn"
                  onClick={() => {
                    setEditing(false);
                    setQuery('');
                    setResults([]);
                    setSearchError('');
                  }}
                >
                  收起
                </button>
              </div>
              {searchError && localResults.length === 0 && (
                <div className="mt-1 text-[11px] text-[#d94f3d]">
                  {searchError}
                </div>
              )}
              {full && (
                <div className="mt-1 text-[11px] text-[rgba(43,43,43,0.5)]">
                  最多 {MAX_STOCKS} 只自选，先移出一个再加。
                </div>
              )}
              <div className="cute-scroll mt-1 max-h-[132px] overflow-y-auto">
                <div className="px-1 pb-0.5 pt-0.5 text-[10px] text-[rgba(43,43,43,0.4)]">
                  {typed ? '匹配结果' : '热门股票 · 点一下直接添加'}
                </div>
                {!typed && recent.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1 px-1 pb-1">
                    <span className="text-[10px] text-[rgba(43,43,43,0.4)]">
                      最近
                    </span>
                    {recent.map((term) => (
                      <button
                        key={term}
                        type="button"
                        className="rounded bg-black/[0.05] px-1.5 py-0.5 text-[10px] text-[rgba(43,43,43,0.55)] hover:bg-black/[0.09]"
                        onClick={() => setQuery(term)}
                      >
                        {term}
                      </button>
                    ))}
                  </div>
                )}
                {localResults.map((item) => {
                  const added = watchlist.some(
                    (entry) => entry.symbol === item.symbol,
                  );
                  return (
                    <button
                      key={item.symbol}
                      type="button"
                      className="flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left hover:bg-black/[0.05] disabled:opacity-45"
                      disabled={added || full}
                      onClick={() => add(item)}
                    >
                      <span className="text-[12px] font-semibold text-[#2b2b2b]">
                        {item.name}
                      </span>
                      <span className="text-[11px] tabular-nums text-[rgba(43,43,43,0.45)]">
                        {item.code}
                      </span>
                      <span className="min-w-0 flex-1" />
                      <span className="shrink-0 text-[10px] text-[rgba(43,43,43,0.4)]">
                        {added ? '已添加' : badgeLabel(item)}
                      </span>
                    </button>
                  );
                })}
                {searching && (
                  <div className="px-1 py-1 text-[12px] text-[rgba(43,43,43,0.45)]">
                    搜索中…
                  </div>
                )}
                {directVisible && direct && (
                  <button
                    type="button"
                    className="flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left hover:bg-black/[0.05]"
                    disabled={full}
                    onClick={() => add(direct)}
                  >
                    <span className="text-[12px] font-semibold text-[#2b2b2b]">
                      {direct.symbol}
                    </span>
                    <span className="text-[11px] text-[rgba(43,43,43,0.45)]">
                      按代码添加
                    </span>
                  </button>
                )}
                {remoteResults.map((item) => {
                  const added = watchlist.some(
                    (entry) => entry.symbol === item.symbol,
                  );
                  return (
                    <button
                      key={item.symbol}
                      type="button"
                      className="flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left hover:bg-black/[0.05] disabled:opacity-45"
                      disabled={added || full}
                      onClick={() => add(item)}
                    >
                      <span className="text-[12px] font-semibold text-[#2b2b2b]">
                        {item.name}
                      </span>
                      <span className="text-[11px] tabular-nums text-[rgba(43,43,43,0.45)]">
                        {item.code}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-[11px] text-[rgba(43,43,43,0.5)]" />
                      <span className="shrink-0 text-[10px] text-[rgba(43,43,43,0.4)]">
                        {added ? '已添加' : badgeLabel(item)}
                      </span>
                    </button>
                  );
                })}
                {!searching &&
                  !searchError &&
                  typed &&
                  localResults.length === 0 &&
                  remoteResults.length === 0 &&
                  !directVisible && (
                    <div className="px-1 py-1 text-[12px] text-[rgba(43,43,43,0.45)]">
                      没有匹配的股票，试试名称或代码
                    </div>
                  )}
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-2 border-t border-black/[0.08] pt-1.5">
              <button
                id="stock-add"
                type="button"
                className="cute-btn"
                onClick={() => setEditing(true)}
              >
                ＋ 添加自选
              </button>
              <span className="text-[11px] text-[rgba(43,43,43,0.4)]">
                {watchlist.length}/{MAX_STOCKS}
              </span>
            </div>
          )}
        </>
      )}

      <div className="flex items-center justify-between gap-2 border-t border-black/[0.08] pt-1 text-[11px] text-[rgba(43,43,43,0.4)]">
        <span className="min-w-0 truncate">
          {error ? (
            <span className="text-[#d94f3d]">{error}</span>
          ) : updated ? (
            `更新 ${updated}`
          ) : loading ? (
            '加载中…'
          ) : (
            ''
          )}
        </span>
        <span className="flex shrink-0 items-center gap-2">
          <select
            title="按品种类型筛选"
            className="max-w-[64px] rounded-md bg-transparent px-1 py-0.5 text-[10px] text-[rgba(43,43,43,0.45)]"
            value={activeGroup}
            onChange={(event) => {
              setGroupFilter(event.target.value);
              writeGroup(GROUP_KEY, event.target.value);
            }}
          >
            {groups.map((group) => (
              <option key={group} value={group}>
                {group}
              </option>
            ))}
          </select>
          <button
            type="button"
            title="排序方式：手动 / 涨幅 / 名称"
            className="rounded-md px-1 py-0.5 text-[10px] text-[rgba(43,43,43,0.45)] hover:bg-black/[0.06] hover:text-[#2b2b2b]"
            onClick={cycleSortMode}
          >
            {SORT_LABEL[sortMode]}
          </button>
          <span>{aShareSession.label} · 仅供参考</span>
          <button
            id="stock-refresh"
            type="button"
            title="刷新行情"
            className="rounded-md px-1.5 py-0.5 text-[14px] leading-none text-[rgba(43,43,43,0.45)] hover:bg-black/[0.06] hover:text-[#2b2b2b]"
            onClick={refresh}
          >
            ↻
          </button>
        </span>
      </div>

      {infoOpen && (
        <div
          className="absolute inset-0 z-[8] flex flex-col bg-[#fffdf8] p-4"
          role="dialog"
          aria-label="股票资料"
        >
          <div className="flex items-center gap-2 border-b border-black/[0.08] pb-2">
            <span className="text-[15px] font-semibold text-[#2b2b2b]">
              资料
            </span>
            <span className="min-w-0 truncate text-[11px] text-[rgba(43,43,43,0.5)]">
              {selectedEntry?.name || selectedEntry?.code || ''}
            </span>
            <span className="flex-1" />
            <button
              type="button"
              title="关闭资料"
              className="rounded-md px-2 py-0.5 text-[17px] leading-none text-[rgba(43,43,43,0.45)] hover:bg-black/[0.06] hover:text-[#2b2b2b]"
              onClick={() => setInfoOpen(false)}
            >
              ✕
            </button>
          </div>
          <div className="cute-scroll mt-2 min-h-0 flex-1 overflow-y-auto">
            {infoLoading ? (
              <div className="text-[12px] text-[rgba(43,43,43,0.45)]">
                正在问 AKTools…
              </div>
            ) : infoError ? (
              <div className="text-[12px] text-[#d94f3d]">{infoError}</div>
            ) : (
              <div className="grid grid-cols-1 gap-1">
                {infoRows.map(([label, value]) => (
                  <div
                    key={label}
                    className="flex items-baseline justify-between gap-3 border-b border-black/[0.05] py-1 text-[12px]"
                  >
                    <span className="text-[rgba(43,43,43,0.5)]">{label}</span>
                    <span className="text-right font-semibold tabular-nums text-[#1f1f1f]">
                      {value}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
          <div className="border-t border-black/[0.08] pt-1 text-[10px] text-[rgba(43,43,43,0.4)]">
            来源：AKTools · stock_individual_info_em / stock_news_em（可选服务）
          </div>
        </div>
      )}
    </div>
  );
}
