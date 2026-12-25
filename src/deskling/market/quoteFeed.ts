import { marketSession } from '../stocks/session';
import { fetchStockQuotes, type StockQuote } from '../stocks/tencent';
import { readStockWatchlist } from '../stocks/watchlist';
import { fetchQuotes, type MarketQuoteMap } from './biquote';
import { readWatchlist } from './watchlist';

type Source = 'global' | 'stock';
type Data = {
  globalWatchlist: ReturnType<typeof readWatchlist>;
  stockWatchlist: ReturnType<typeof readStockWatchlist>;
  globalQuotes: MarketQuoteMap;
  stockQuotes: Record<string, StockQuote>;
  globalAt: number | null;
  stockAt: number | null;
  globalError: string;
  stockError: string;
  loading: boolean;
};
const empty = (): Data => ({
  globalWatchlist: readWatchlist(),
  stockWatchlist: readStockWatchlist(),
  globalQuotes: {},
  stockQuotes: {},
  globalAt: null,
  stockAt: null,
  globalError: '',
  stockError: '',
  loading: false,
});
type Message =
  | { type: 'snapshot'; data: Data }
  | { type: 'hello' }
  | { type: 'refresh'; source: Source }
  | { type: 'active'; id: string; tab: string };
const signature = (value: Data) =>
  JSON.stringify([value.globalWatchlist, value.stockWatchlist]);

/** 每个 WebView 一份快照。只有主宠物能创建调度器，浮层和副窗只订阅结果。 */
export function createQuoteFeed() {
  let value = empty();
  const subscribers = new Set<() => void>();
  let primary = false;
  let users = 0;
  let channel: BroadcastChannel | undefined;
  let timer: number | undefined;
  let timeout: number | undefined;
  let request: AbortController | undefined;
  const last = { global: -Infinity, stock: -Infinity };
  const panels = new Map<string, string>();
  const id = crypto.randomUUID();
  const publish = (next: Data) => {
    value = next;
    if (primary) channel?.postMessage({ type: 'snapshot', data: value });
    subscribers.forEach((cb) => cb());
  };
  const tick = async (force?: Source) => {
    if (!primary || !users || request) return;
    const now = Date.now();
    const active = [...panels.values()];
    const { globalWatchlist, stockWatchlist } = value;
    const stockOpen = stockWatchlist.some(
      (item) => marketSession(item.market).open,
    );
    const globalDelay = active.includes('market') ? 5000 : 20000;
    const stockDelay = stockOpen
      ? active.includes('stocks')
        ? 5000
        : 10000
      : 60000;
    const global =
      (globalWatchlist.length > 0 || active.includes('positions')) &&
      now - last.global >= (force === 'global' ? 1000 : globalDelay);
    const stock =
      stockWatchlist.length > 0 &&
      now - last.stock >= (force === 'stock' ? 1000 : stockDelay);
    if (!global && !stock) return;
    const job = new AbortController();
    request = job;
    if (global) last.global = now;
    if (stock) last.stock = now;
    publish({ ...value, loading: true });
    timeout = window.setTimeout(() => job.abort(), 15000);
    try {
      const [a, b] = await Promise.allSettled([
        global ? fetchQuotes(globalWatchlist, job.signal, true) : undefined,
        stock ? fetchStockQuotes(stockWatchlist, job.signal) : undefined,
      ]);
      if (job !== request || !users) return;
      const next = { ...value, loading: false };
      if (global) {
        const result =
          a.status === 'fulfilled' && !job.signal.aborted ? a.value : undefined;
        next.globalQuotes = result ?? {};
        next.globalAt = result ? Date.now() : null;
        next.globalError = result ? '' : '全球行情暂不可用，请重试';
      }
      if (stock) {
        const result =
          b.status === 'fulfilled' && !job.signal.aborted ? b.value : undefined;
        next.stockQuotes = result ?? {};
        next.stockAt = result ? Date.now() : null;
        next.stockError = result ? '' : '股票行情暂不可用，请重试';
      }
      publish(next);
    } finally {
      if (request === job) {
        window.clearTimeout(timeout);
        request = undefined;
      }
    }
  };
  const cancel = () => {
    window.clearTimeout(timeout);
    request?.abort();
    request = undefined;
    last.global = last.stock = -Infinity;
  };
  const sync = () => {
    if (!primary) return;
    const next = empty();
    if (signature(value) === signature(next)) return;
    cancel();
    publish(next);
    void tick();
  };
  const setPanel = (owner: string, tab: string) => {
    if (tab) panels.set(owner, tab);
    else panels.delete(owner);
    if (tab === 'positions' && !value.globalQuotes.USDCNH) void tick('global');
  };
  const receive = (event: MessageEvent<Message>) => {
    if (!users || event.target !== channel) return;
    const m = event.data;
    if (!primary) {
      if (m?.type === 'snapshot') publish(m.data);
      return;
    }
    if (m?.type === 'hello')
      channel?.postMessage({ type: 'snapshot', data: value });
    if (m?.type === 'refresh') void tick(m.source);
    if (m?.type === 'active') setPanel(m.id, m.tab);
  };
  const refresh = async (source: Source) => {
    if (!users) return;
    if (primary) await tick(source);
    else channel?.postMessage({ type: 'refresh', source });
  };
  let activeTab = '';
  const panel = (tab: string) => {
    activeTab = tab;
    if (primary) setPanel(id, tab);
    else channel?.postMessage({ type: 'active', id, tab });
  };
  const start = (leader: boolean) => {
    users++;
    if (users === 1) {
      primary = leader;
      if (typeof BroadcastChannel !== 'undefined') {
        channel = new BroadcastChannel('deskling-market-v2');
        channel.onmessage = receive;
      }
      if (primary) {
        window.addEventListener('storage', sync);
        window.addEventListener('deskling:watchlist-changed', sync);
        publish(empty());
        if (activeTab) setPanel(id, activeTab);
        void tick();
        timer = window.setInterval(() => void tick(), 5000);
      } else {
        channel?.postMessage({ type: 'hello' });
        if (activeTab) panel(activeTab);
      }
    }
    return () => {
      if (--users > 0) return;
      window.removeEventListener('storage', sync);
      window.removeEventListener('deskling:watchlist-changed', sync);
      if (timer !== undefined) window.clearInterval(timer);
      cancel();
      panel('');
      panels.clear();
      channel?.close();
      channel = undefined;
      primary = false;
      publish(empty());
    };
  };
  const subscribe = (fn: () => void) => {
    subscribers.add(fn);
    return () => {
      subscribers.delete(fn);
    };
  };
  return { subscribe, start, refresh, panel, get: () => value };
}
export const quoteFeed = createQuoteFeed();
