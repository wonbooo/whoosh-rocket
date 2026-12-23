import { useState } from 'react';
import { normalizeAlerts, readAlerts, writeAlerts } from '../market/alerts';
import {
  normalizePositions,
  readPositions,
  writePositions,
} from '../market/positions';
import {
  DEFAULT_WATCHLIST,
  normalizeWatchlist,
  readWatchlist,
  writeWatchlist,
} from '../market/watchlist';
import {
  checkAktools,
  readAktoolsUrl,
  writeAktoolsUrl,
} from '../stocks/aktools';
import { entryFromInput } from '../stocks/model';
import {
  DEFAULT_STOCKS,
  normalizeStockWatchlist,
  readStockWatchlist,
  writeStockWatchlist,
} from '../stocks/watchlist';

function buildSnapshot() {
  return {
    version: 1,
    global: readWatchlist(),
    stocks: readStockWatchlist(),
    alerts: readAlerts(),
    positions: readPositions(),
    aktools: readAktoolsUrl(),
  };
}

function PanelSection({
  title,
  note,
  children,
}: {
  title: string;
  note?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-2xl border border-black/[0.07] bg-white/80 p-4 shadow-[0_1px_3px_rgba(0,0,0,0.04)]">
      <h2 className="mb-3 text-[15px] font-semibold text-[#2b2b2b]">{title}</h2>
      <div className="flex flex-col gap-3">{children}</div>
      {note && (
        <p className="mt-2 text-[11px] leading-relaxed text-[rgba(43,43,43,0.45)]">
          {note}
        </p>
      )}
    </section>
  );
}

/** 设置 → 行情：自选/提醒/持仓备份，以及可选 AKTools 地址。 */
export function MarketSettingsPanel() {
  const [snapshot, setSnapshot] = useState(() =>
    JSON.stringify(buildSnapshot(), null, 2),
  );
  const [importText, setImportText] = useState('');
  const [status, setStatus] = useState('');
  const [aktools, setAktools] = useState(readAktoolsUrl);
  const [testing, setTesting] = useState(false);

  const refresh = (): void =>
    setSnapshot(JSON.stringify(buildSnapshot(), null, 2));

  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(snapshot);
      setStatus('已复制到剪贴板');
    } catch {
      setStatus('复制失败，可以手动选中文本框复制');
    }
  };

  const importSnapshot = (): void => {
    try {
      const parsed = JSON.parse(importText) as Record<string, unknown>;
      const global = normalizeWatchlist(parsed.global);
      const stocksRaw = Array.isArray(parsed.stocks)
        ? parsed.stocks.map((item) =>
            typeof item === 'string' ? entryFromInput(item) : item,
          )
        : [];
      const stocks = normalizeStockWatchlist(stocksRaw.filter(Boolean));
      const alerts = normalizeAlerts(parsed.alerts);
      const positions = normalizePositions(parsed.positions);
      writeWatchlist(global);
      writeStockWatchlist(stocks);
      writeAlerts(alerts);
      writePositions(positions);
      if (typeof parsed.aktools === 'string') {
        writeAktoolsUrl(parsed.aktools);
        setAktools(readAktoolsUrl());
      }
      refresh();
      setImportText('');
      setStatus('已导入');
    } catch (reason) {
      setStatus(
        reason instanceof Error
          ? `导入失败：${reason.message}`
          : '导入失败：JSON 不合法',
      );
    }
  };

  const reset = (): void => {
    writeWatchlist(DEFAULT_WATCHLIST);
    writeStockWatchlist(DEFAULT_STOCKS);
    writeAlerts([]);
    writePositions([]);
    refresh();
    setStatus('已恢复默认自选');
  };

  const clear = (): void => {
    writeWatchlist([]);
    writeStockWatchlist([]);
    writeAlerts([]);
    writePositions([]);
    refresh();
    setStatus('已清空自选、提醒和持仓');
  };

  const testAktools = async (): Promise<void> => {
    setTesting(true);
    setStatus('正在连接 AKTools…');
    try {
      await checkAktools(aktools);
      setStatus('AKTools 可用');
    } catch (reason) {
      setStatus(
        `AKTools 不可用：${reason instanceof Error ? reason.message : String(reason)}`,
      );
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <PanelSection
        title="自选与持仓备份"
        note="数据都存在本机 WebView 的 localStorage；换机器或重装前可以复制下面的 JSON。"
      >
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="cute-btn"
            onClick={() => void copy()}
          >
            复制备份
          </button>
          <button type="button" className="cute-btn" onClick={refresh}>
            刷新内容
          </button>
          <button type="button" className="cute-btn" onClick={reset}>
            恢复默认自选
          </button>
          <button type="button" className="cute-btn" onClick={clear}>
            清空自选 / 提醒 / 持仓
          </button>
        </div>
        <textarea
          className="cute-input h-[220px] w-full resize-none font-mono text-[11px]"
          readOnly
          value={snapshot}
          spellCheck={false}
        />
        {status && <div className="text-[12px] text-[#2b2b2b]">{status}</div>}
      </PanelSection>

      <PanelSection
        title="导入备份"
        note="粘贴之前导出的 JSON，会覆盖当前自选、提醒和持仓。"
      >
        <textarea
          className="cute-input h-[160px] w-full resize-none font-mono text-[11px]"
          placeholder='{"version":1,"global":["XAUUSD"],"stocks":[]...}'
          value={importText}
          onChange={(event) => setImportText(event.target.value)}
          spellCheck={false}
        />
        <div>
          <button
            type="button"
            className="cute-btn-primary"
            disabled={!importText.trim()}
            onClick={importSnapshot}
          >
            导入
          </button>
        </div>
      </PanelSection>

      <PanelSection
        title="AKTools（可选）"
        note="基本面、新闻、板块等数据需要本机另跑 AKTools：pip install aktools 后执行 python -m aktools。Deskling 不内置 Python。"
      >
        <div className="flex gap-2">
          <input
            className="cute-input min-w-0 flex-1"
            value={aktools}
            spellCheck={false}
            onChange={(event) => setAktools(event.target.value)}
          />
          <button
            type="button"
            className="cute-btn"
            onClick={() => {
              writeAktoolsUrl(aktools);
              setAktools(readAktoolsUrl());
              setStatus('已保存 AKTools 地址');
            }}
          >
            保存
          </button>
          <button
            type="button"
            className="cute-btn-primary"
            disabled={testing}
            onClick={() => void testAktools()}
          >
            {testing ? '测试中…' : '测试'}
          </button>
        </div>
      </PanelSection>
    </div>
  );
}
