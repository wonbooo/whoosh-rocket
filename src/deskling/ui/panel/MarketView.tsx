import { useEffect, useMemo, useRef, useState } from 'react';
import {
  changeTone,
  formatChange,
  formatPrice,
  formatSpread,
  type Instrument,
  searchInstruments,
  statusLabel,
} from '../../market/biquote';
import { searchCatalog } from '../../market/catalog';
import { globalGroup, readGroup, writeGroup } from '../../market/groups';
import { useMarketQuotes } from '../../market/useMarketQuotes';
import { useWatchlist } from '../../market/useWatchlist';
import {
  isSymbol,
  MAX_WATCHLIST,
  normalizeWatchlist,
} from '../../market/watchlist';
import { pushHistory, readHistory } from './history';
import { moveItem } from './reorder';
import {
  cycleSort,
  readSort,
  SORT_LABEL,
  type SortMode,
  writeSort,
} from './sort';
import { useReorder } from './useReorder';

const SORT_KEY = 'deskling.market.sort.global';
const HISTORY_KEY = 'deskling.market.history.global';
const GROUP_KEY = 'deskling.market.group';

const TONE_CLASS = {
  up: 'text-[#d94f3d]',
  down: 'text-[#2e9e4f]',
  flat: 'text-[rgba(43,43,43,0.5)]',
} as const;

/** 自选行情：现价、日内涨跌与高低；可直接搜索添加、移除品种。 */
export function MarketView({ active }: { active: boolean }) {
  const { watchlist, update } = useWatchlist();
  const { quotes, loading, error, updatedAt, refresh } = useMarketQuotes(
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
  const groups = ['全部', ...new Set(watchlist.map(globalGroup))];
  const activeGroup = groups.includes(groupFilter) ? groupFilter : '全部';
  const filteredWatchlist = useMemo(
    () =>
      activeGroup === '全部'
        ? watchlist
        : watchlist.filter((symbol) => globalGroup(symbol) === activeGroup),
    [watchlist, activeGroup],
  );
  const displayWatchlist = useMemo(() => {
    if (sortMode === 'manual') return filteredWatchlist;
    const next = [...filteredWatchlist];
    if (sortMode === 'change') {
      next.sort(
        (left, right) =>
          (quotes[right]?.dayDiffPercent ?? Number.NEGATIVE_INFINITY) -
          (quotes[left]?.dayDiffPercent ?? Number.NEGATIVE_INFINITY),
      );
    } else {
      next.sort((left, right) =>
        (quotes[left]?.description || left).localeCompare(
          quotes[right]?.description || right,
          'zh-CN',
        ),
      );
    }
    return next;
  }, [filteredWatchlist, sortMode, quotes]);
  const [editing, setEditing] = useState(false);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Instrument[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [recent, setRecent] = useState(() => readHistory(HISTORY_KEY));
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
    if (!text || !/[a-z0-9]/i.test(text)) {
      setResults([]);
      setSearchError('');
      setSearching(false);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setSearching(true);
      searchInstruments(text, controller.signal)
        .then((list) => {
          if (controller.signal.aborted) return;
          setResults(list);
          setSearchError('');
        })
        .catch((reason: unknown) => {
          if (controller.signal.aborted) return;
          setSearchError(
            reason instanceof Error ? reason.message : String(reason),
          );
        })
        .finally(() => {
          if (!controller.signal.aborted) setSearching(false);
        });
    }, 250);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [editing, query]);

  const add = (raw: string): void => {
    const next = normalizeWatchlist([...watchlist, raw]);
    if (next.length === watchlist.length) return;
    update(next);
    if (query.trim()) setRecent(pushHistory(HISTORY_KEY, query));
    setQuery('');
    setResults([]);
  };

  const remove = (symbol: string): void => {
    update(watchlist.filter((item) => item !== symbol));
  };

  const typed = query.trim();
  const localResults = searchCatalog(query);
  const localSymbols = new Set(localResults.map((item) => item.symbol));
  const remoteResults = results.filter((item) => !localSymbols.has(item.name));
  const direct =
    isSymbol(typed) && typed === typed.toUpperCase() ? typed.toUpperCase() : '';
  const directVisible =
    Boolean(direct) &&
    !watchlist.includes(direct) &&
    !localSymbols.has(direct) &&
    remoteResults.every((item) => item.name !== direct);
  const full = watchlist.length >= MAX_WATCHLIST;
  const updated = updatedAt
    ? new Date(updatedAt).toLocaleTimeString('zh-CN', { hour12: false })
    : '';

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-1.5 px-4 pb-2.5 pt-2">
      <div
        data-reorder-scroll=""
        className="cute-scroll min-h-0 flex-1 overflow-y-auto"
      >
        {watchlist.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-[13px] text-[rgba(43,43,43,0.45)]">
            <span>还没有自选品种</span>
            <button
              type="button"
              className="cute-btn-primary"
              onClick={() => setEditing(true)}
            >
              添加黄金或其它品种
            </button>
          </div>
        ) : (
          displayWatchlist.map((symbol, index) => {
            const quote = quotes[symbol];
            const badge = quote ? statusLabel(quote) : '';
            const live = quote?.marketState === 'open' && !quote.stale;
            const toneKey =
              live && quote ? changeTone(quote.dayDiffPercent) : 'flat';
            const tone = TONE_CLASS[toneKey];
            const arrow =
              toneKey === 'up' ? '▲ ' : toneKey === 'down' ? '▼ ' : '';
            const edge = reorder.edgeOf(index);
            return (
              <div
                key={symbol}
                data-reorder-row=""
                className={`flex items-start gap-2 border-b border-black/[0.05] py-1.5 last:border-b-0 ${
                  reorder.dragIndex === index ? 'opacity-50' : ''
                }`}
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
                    aria-label={`拖动排序 ${symbol}`}
                    title="按住拖动排序"
                    className="mt-0.5 -ml-1 shrink-0 cursor-grab touch-none select-none rounded px-1 py-0.5 text-[14px] leading-none text-[rgba(43,43,43,0.3)] hover:bg-black/[0.05] hover:text-[rgba(43,43,43,0.65)] active:cursor-grabbing"
                    onPointerDown={(event) => reorder.startDrag(index, event)}
                  >
                    ⋮⋮
                  </span>
                ) : (
                  <span className="mt-0.5 -ml-1 w-[18px] shrink-0" />
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[13px] font-semibold text-[#2b2b2b]">
                      {symbol}
                    </span>
                    {badge && (
                      <span className="rounded bg-black/[0.05] px-1 text-[10px] leading-4 text-[rgba(43,43,43,0.5)]">
                        {badge}
                      </span>
                    )}
                  </div>
                  <div className="truncate text-[11px] text-[rgba(43,43,43,0.45)]">
                    {quote?.description || (quote ? '' : '暂无报价')}
                  </div>
                  {quote && (
                    <div className="text-[11px] tabular-nums text-[rgba(43,43,43,0.45)]">
                      高 {formatPrice(quote.high)} · 低 {formatPrice(quote.low)}{' '}
                      · 点差 {formatSpread(quote.spread)}
                    </div>
                  )}
                </div>
                <div className="shrink-0 text-right">
                  <div className="text-[17px] font-bold leading-tight tabular-nums text-[#1f1f1f]">
                    {quote ? formatPrice(quote.mid) : '—'}
                  </div>
                  <div
                    className={`text-[12px] font-semibold tabular-nums ${tone}`}
                  >
                    {quote
                      ? `${arrow}${formatChange(quote.dayDiffPercent)}`
                      : ''}
                  </div>
                </div>
                <button
                  type="button"
                  title="移出自选"
                  aria-label={`移出自选 ${symbol}`}
                  className="rounded-md px-1 text-[14px] leading-none text-[rgba(43,43,43,0.35)] hover:bg-black/[0.06] hover:text-[#d94f3d]"
                  onClick={() => remove(symbol)}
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
              id="market-query"
              ref={inputRef}
              className="cute-input"
              placeholder="搜索品种：黄金 / 原油 / 比特币，或输入 XAUUSD"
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
          {searchError && (
            <div className="mt-1 text-[11px] text-[#d94f3d]">{searchError}</div>
          )}
          {full && (
            <div className="mt-1 text-[11px] text-[rgba(43,43,43,0.5)]">
              最多 {MAX_WATCHLIST} 个自选，先移出一个再加。
            </div>
          )}
          <div className="cute-scroll mt-1 max-h-[132px] overflow-y-auto">
            <div className="px-1 pb-0.5 pt-0.5 text-[10px] text-[rgba(43,43,43,0.4)]">
              {typed ? '匹配结果' : '常用品种 · 点一下直接添加'}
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
              const added = watchlist.includes(item.symbol);
              return (
                <button
                  key={item.symbol}
                  type="button"
                  className="flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left hover:bg-black/[0.05] disabled:opacity-45"
                  disabled={added || full}
                  title={item.description}
                  onClick={() => add(item.symbol)}
                >
                  <span className="w-[96px] shrink-0 truncate text-[12px] font-semibold text-[#2b2b2b]">
                    {item.label}
                  </span>
                  <span className="w-[76px] shrink-0 text-[10px] tabular-nums text-[rgba(43,43,43,0.45)]">
                    {item.symbol}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-[10px] text-[rgba(43,43,43,0.45)]">
                    {item.description}
                  </span>
                  <span className="shrink-0 text-[10px] text-[rgba(43,43,43,0.4)]">
                    {added ? '已添加' : item.group}
                  </span>
                </button>
              );
            })}
            {searching && (
              <div className="px-1 py-1 text-[12px] text-[rgba(43,43,43,0.45)]">
                搜索中…
              </div>
            )}
            {directVisible && (
              <button
                type="button"
                className="flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left hover:bg-black/[0.05]"
                disabled={full}
                onClick={() => add(direct)}
              >
                <span className="text-[12px] font-semibold text-[#2b2b2b]">
                  {direct}
                </span>
                <span className="text-[11px] text-[rgba(43,43,43,0.45)]">
                  按代码添加（需要有报价）
                </span>
              </button>
            )}
            {remoteResults.map((item) => {
              const added = watchlist.includes(item.name);
              return (
                <button
                  key={item.name}
                  type="button"
                  className="flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left hover:bg-black/[0.05] disabled:opacity-45"
                  disabled={added || full}
                  onClick={() => add(item.name)}
                >
                  <span className="text-[12px] font-semibold text-[#2b2b2b]">
                    {item.name}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-[11px] text-[rgba(43,43,43,0.5)]">
                    {item.description}
                  </span>
                  <span className="shrink-0 text-[10px] text-[rgba(43,43,43,0.4)]">
                    {added ? '已添加' : item.type}
                  </span>
                </button>
              );
            })}
            {!searching &&
              typed &&
              localResults.length === 0 &&
              remoteResults.length === 0 &&
              !directVisible && (
                <div className="px-1 py-1 text-[12px] text-[rgba(43,43,43,0.45)]">
                  没有匹配的品种，试试中文名、英文名或代码
                </div>
              )}
          </div>
        </div>
      ) : (
        <div className="flex items-center justify-between gap-2 border-t border-black/[0.08] pt-1.5">
          <button
            id="market-add"
            type="button"
            className="cute-btn"
            onClick={() => setEditing(true)}
          >
            ＋ 添加自选
          </button>
          <span className="text-[11px] text-[rgba(43,43,43,0.4)]">
            {watchlist.length}/{MAX_WATCHLIST}
          </span>
        </div>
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
            className="max-w-[74px] rounded-md bg-transparent px-1 py-0.5 text-[10px] text-[rgba(43,43,43,0.45)]"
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
          <span>仅供参考 · biquote.io</span>
          <button
            id="market-refresh"
            type="button"
            title="刷新行情"
            className="rounded-md px-1.5 py-0.5 text-[14px] leading-none text-[rgba(43,43,43,0.45)] hover:bg-black/[0.06] hover:text-[#2b2b2b]"
            onClick={refresh}
          >
            ↻
          </button>
        </span>
      </div>
    </div>
  );
}
