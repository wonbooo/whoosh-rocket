import { renderHook, act } from '@testing-library/react';
import { vi } from 'vitest';
import { createQuoteFeed } from '@/deskling/market/quoteFeed';
import { useMarketCenter } from '@/deskling/market/useMarketCenter';
import { useMarketQuotes } from '@/deskling/market/useMarketQuotes';
import { useStockQuotes } from '@/deskling/stocks/useStockQuotes';

const calls = vi.hoisted(() => ({ stock: vi.fn(), global: vi.fn() }));
vi.mock('@/deskling/stocks/tencent', () => ({ fetchStockQuotes: calls.stock }));
vi.mock('@/deskling/market/biquote', () => ({ fetchQuotes: calls.global }));
vi.mock('@/deskling/stocks/session', () => ({
  marketSession: () => ({ open: true }),
}));

class Bus {
  static windows = new Set<Bus>();
  onmessage: ((event: unknown) => void) | null = null;
  constructor() {
    Bus.windows.add(this);
  }
  postMessage(data: unknown) {
    for (const other of Bus.windows)
      if (other !== this)
        other.onmessage?.({ target: other, data: structuredClone(data) });
  }
  close() {
    Bus.windows.delete(this);
  }
}
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('BroadcastChannel', Bus);
  localStorage.clear();
  calls.global.mockReset().mockResolvedValue({ XAUUSD: { mid: 3 } });
  calls.stock.mockReset().mockResolvedValue({ sh600519: { price: 8 } });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  Bus.windows.clear();
});
it('three subscriptions plus both panels share a single scheduler, suspend and resume once', async () => {
  const hook = renderHook(
    (active: boolean) => {
      const a = useMarketCenter(active),
        b = useMarketCenter(active),
        c = useMarketCenter(active);
      const g = useMarketQuotes(),
        s = useStockQuotes();
      return { a, b, c, g, s };
    },
    { initialProps: false },
  );
  expect(calls.global).not.toHaveBeenCalled();
  hook.rerender(true);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(calls.global).toHaveBeenCalledOnce();
  expect(calls.stock).toHaveBeenCalledOnce();
  const { a, b, c, g, s } = hook.result.current;
  expect(g.quotes).toBe(a.globalQuotes);
  expect(s.quotes).toBe(b.stockQuotes);
  expect(c.stockQuotes).toBe(a.stockQuotes);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(20000);
  });
  expect(calls.global).toHaveBeenCalledTimes(2);
  expect(calls.stock).toHaveBeenCalledTimes(3);
  hook.rerender(false);
  expect(vi.getTimerCount()).toBe(0);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(60000);
  });
  expect(calls.global).toHaveBeenCalledTimes(2);
  hook.rerender(true);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(calls.global).toHaveBeenCalledTimes(3);
  hook.unmount();
  expect(vi.getTimerCount()).toBe(0);
});
it('one primary broadcasts to two independent windows, handles late joins and coalesces refresh', async () => {
  const [p, q, r] = [createQuoteFeed(), createQuoteFeed(), createQuoteFeed()];
  const stopQ = q.start(false),
    stopP = p.start(true);
  await vi.advanceTimersByTimeAsync(0);
  const stopR = r.start(false);
  expect(calls.global).toHaveBeenCalledOnce();
  expect(calls.stock).toHaveBeenCalledOnce();
  expect(q.get().globalQuotes.XAUUSD.mid).toBe(3);
  expect(r.get().stockQuotes.sh600519.price).toBe(8);
  await vi.advanceTimersByTimeAsync(2000);
  await Promise.all([q.refresh('global'), r.refresh('global')]);
  await vi.advanceTimersByTimeAsync(0);
  expect(calls.global).toHaveBeenCalledTimes(2);
  expect(calls.stock).toHaveBeenCalledOnce();
  stopQ();
  stopR();
  stopP();
  expect(Bus.windows.size).toBe(0);
  expect(vi.getTimerCount()).toBe(0);
});
it('a changed watchlist invalidates a pending result and unmount cancels transport', async () => {
  let resolve!: (data: unknown) => void;
  calls.global.mockReturnValueOnce(
    new Promise((done) => {
      resolve = done;
    }),
  );
  const p = createQuoteFeed(),
    stop = p.start(true);
  localStorage.setItem('deskling.market.watchlist', '["XAGUSD"]');
  calls.global.mockResolvedValue({ XAGUSD: { mid: 9 } });
  window.dispatchEvent(new Event('deskling:watchlist-changed'));
  await vi.advanceTimersByTimeAsync(0);
  expect(calls.global.mock.calls[0][1].aborted).toBe(true);
  resolve({ XAUUSD: { mid: 1 } });
  await vi.advanceTimersByTimeAsync(0);
  expect(p.get().globalQuotes).toEqual({ XAGUSD: { mid: 9 } });
  calls.global.mockReturnValueOnce(new Promise(() => {}));
  await vi.advanceTimersByTimeAsync(20000);
  stop();
  expect(calls.global.mock.calls.at(-1)![1].aborted).toBe(true);
  expect(vi.getTimerCount()).toBe(0);
});
