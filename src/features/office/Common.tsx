import { useState, useMemo, type ReactNode, type RefObject } from 'react';
import { SheetSwitch } from '../sheets/SheetSwitch';
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Image,
  FileText,
  FileSpreadsheet,
  Search,
  RefreshCw,
} from 'lucide-react';
import type { Cell, Sheet } from './files';
import { reloadOffice, useOffice } from './book';
import { useKingdeeStore } from '@/store/useKingdeeStore';
import { useAction } from './useAction';
export function Notice({
  children,
  tone = 'error',
}: {
  children: ReactNode;
  tone?: 'error' | 'info' | 'ok';
}) {
  if (!children) return null;
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={'wo-note ' + tone}
    >
      <AlertCircle size={16} />
      <span>{children}</span>
    </div>
  );
}
export function OfficeStatus({
  offlineHint = true,
}: { offlineHint?: boolean } = {}) {
  const { ready, busy, error } = useOffice();
  const online = useKingdeeStore((s) => !!s.sessionId);
  if (error)
    return (
      <Notice>
        {error}{' '}
        <button onClick={reloadOffice} disabled={busy} className="underline">
          重新读取
        </button>
      </Notice>
    );
  if (!ready) return <Notice tone="info">正在读取当前账号的记录…</Notice>;
  if (!online && offlineHint)
    return (
      <Notice tone="info">
        离线模式 ·
        可使用本地工具、预览模板。临时记录在刷新页面、连接、切换账号或退出后清除。
      </Notice>
    );
  return null;
}
export function Page({
  title,
  sub,
  action,
  children,
  offlineHint,
}: {
  offlineHint?: boolean;
  title: string;
  sub?: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="wo-wrap">
      <div className="wo-row spread">
        <div>
          <h1 className="wo-title">{title}</h1>
          {sub && <p className="wo-sub">{sub}</p>}
        </div>
        {action}
      </div>
      <OfficeStatus offlineHint={offlineHint} />
      {children}
    </div>
  );
}
export function Card({
  title,
  sub,
  action,
  children,
  className = '',
  anchor,
  guide,
}: {
  guide?: string;
  title?: string;
  sub?: ReactNode;
  action?: ReactNode;
  children?: ReactNode;
  className?: string;
  anchor?: RefObject<HTMLElement | null>;
}) {
  return (
    <section
      ref={anchor}
      data-guide={guide}
      tabIndex={anchor ? -1 : undefined}
      className={'wo-card ' + className}
    >
      {(title || action) && (
        <div className="wo-row spread mb-3">
          <div>
            <h2>{title}</h2>
            {sub && <div className="wo-sub">{sub}</div>}
          </div>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}
export function PollControl({
  busy,
  onRefresh,
}: {
  busy: boolean;
  onRefresh: () => void;
}) {
  return (
    <button disabled={busy} className="wo-btn" onClick={onRefresh}>
      <RefreshCw className={busy ? 'animate-spin' : ''} size={14} />
      {busy ? '查询中…' : '刷新数据'}
    </button>
  );
}
export function ExportView({
  title,
  target,
  sheets,
}: {
  title: string;
  target: RefObject<HTMLElement | null>;
  sheets?: () => Sheet[] | Promise<Sheet[]>;
}) {
  const { run, busy, error } = useAction();
  return (
    <div data-no-export="">
      <div className="wo-row">
        {sheets && (
          <button
            className="wo-btn"
            disabled={!!busy}
            onClick={() =>
              run('Excel', async () => {
                const f = await import('./files');
                await f.saveSheets(title, await sheets());
              })
            }
          >
            <FileSpreadsheet size={14} />
            Excel
          </button>
        )}
        {(['png', 'pdf'] as const).map((k) => (
          <button
            className="wo-btn"
            key={k}
            disabled={!!busy}
            title="仅导出当前显示的画面"
            onClick={() =>
              run(k, async () => {
                const f = await import('./files');
                await f.snapshot(title, target.current, k);
              })
            }
          >
            {k === 'png' ? <Image size={14} /> : <FileText size={14} />}
            {k.toUpperCase()}
          </button>
        ))}
        {busy && <span className="wo-sub">导出中…</span>}
      </div>
      <Notice>{error}</Notice>
    </div>
  );
}
export function SearchBox({
  value,
  onChange,
  placeholder = '搜索',
}: {
  value: string;
  onChange: (s: string) => void;
  placeholder?: string;
}) {
  return (
    <label className="wo-search">
      <Search size={15} />
      <input
        aria-label={placeholder}
        type="search"
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}
export function Table<T>({
  items,
  columns,
  render,
  empty = '没有符合条件的记录',
  size = 15,
  identify,
  onPage,
}: {
  items: T[];
  columns: string[];
  render: (row: T, index: number) => ReactNode[];
  empty?: string;
  size?: number;
  identify?: (r: T) => string;
  onPage?: (rows: T[]) => ReactNode;
}) {
  const [page, change] = useState(0);
  const pages = Math.max(1, Math.ceil(items.length / size)),
    current = Math.min(page, pages - 1),
    start = current * size;
  const rows = items.slice(start, start + size);
  if (!items.length) return <p className="wo-empty">{empty}</p>;
  return (
    <>
      <div className="wo-table">
        <table>
          <thead>
            <tr>
              {columns.map((s, i) => (
                <th key={i}>{s}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={identify ? identify(r) : start + i}>
                {render(r, start + i).map((v, k) => (
                  <td key={k}>{v ?? '—'}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {(pages > 1 || onPage) && (
        <div className="wo-row spread pt-2" data-no-export="">
          <span className="wo-sub">
            共 {items.length} 行 · 第 {current + 1} / {pages} 页
          </span>
          <div className="wo-row">
            {onPage?.(rows)}
            <button
              className="wo-btn"
              aria-label="上一页"
              disabled={!current}
              onClick={() => change(current - 1)}
            >
              <ChevronLeft size={14} />
            </button>
            <button
              className="wo-btn"
              aria-label="下一页"
              disabled={current >= pages - 1}
              onClick={() => change(current + 1)}
            >
              <ChevronRight size={14} />
            </button>
          </div>
        </div>
      )}
    </>
  );
}
export function GridPreview({
  data,
  limit = 15,
}: {
  data: Cell[][];
  limit?: number;
}) {
  const model = useMemo(
    () => ({
      headers: (data[0] ?? []).map((s) => String(s ?? '')),
      rows: data.slice(1),
    }),
    [data],
  );
  return (
    <SheetSwitch model={model}>
      <Table
        items={model.rows}
        columns={model.headers}
        size={limit}
        render={(r) => r.map((v) => String(v ?? ''))}
      />
    </SheetSwitch>
  );
}
