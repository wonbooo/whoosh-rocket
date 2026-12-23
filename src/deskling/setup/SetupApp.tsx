import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { open } from '@tauri-apps/plugin-dialog';
import { useCallback, useEffect, useState } from 'react';

type BootstrapItem = {
  id: string;
  label: string;
  ready: boolean;
  detail: string | null;
  required: boolean;
};

type BootstrapStatus = {
  ready: boolean;
  petReady: boolean;
  running: boolean;
  items: BootstrapItem[];
};

type ProgressPhase = 'download' | 'extract' | 'done' | 'error';

type BootstrapProgress = {
  item: string;
  label: string;
  phase: ProgressPhase;
  received: number;
  total: number | null;
  percent: number | null;
  message: string | null;
};

type BootstrapDone = {
  ok: boolean;
  cancelled: boolean;
  errors: string[];
  status: BootstrapStatus;
};

function formatBytes(value: number): string {
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(0)} KB`;
  return `${(value / 1024 / 1024).toFixed(1)} MB`;
}

function phaseText(progress: BootstrapProgress): string {
  if (progress.phase === 'download') {
    if (progress.total && progress.percent != null) {
      return `${formatBytes(progress.received)} / ${formatBytes(progress.total)}（${progress.percent.toFixed(0)}%）`;
    }
    return progress.received > 0
      ? `已下载 ${formatBytes(progress.received)}`
      : '准备下载…';
  }
  if (progress.phase === 'extract') return progress.message ?? '正在解压…';
  if (progress.phase === 'done') return '已完成';
  return progress.message ?? '下载失败';
}

export function SetupApp() {
  const [status, setStatus] = useState<BootstrapStatus | null>(null);
  const [progress, setProgress] = useState<Record<string, BootstrapProgress>>(
    {},
  );
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    const next = await invoke<BootstrapStatus>('bootstrap_status');
    setStatus(next);
    setBusy(next.running);
    return next;
  }, []);

  useEffect(() => {
    let alive = true;
    const unlisteners: Array<() => void> = [];

    void refresh().catch((error: unknown) => {
      if (alive) setErrors([String(error)]);
    });

    void listen<BootstrapProgress>('bootstrap-progress', (event) => {
      if (!alive) return;
      setBusy(true);
      setProgress((current) => ({
        ...current,
        [event.payload.item]: event.payload,
      }));
    }).then((unlisten) => unlisteners.push(unlisten));

    void listen<BootstrapDone>('bootstrap-done', (event) => {
      if (!alive) return;
      const done = event.payload;
      setStatus(done.status);
      setBusy(false);
      setErrors(
        done.cancelled
          ? ['已取消下载，可以点击「下载」或「导入资源包」。']
          : done.errors,
      );
    }).then((unlisten) => unlisteners.push(unlisten));

    void listen('bootstrap-opened', () => {
      if (!alive) return;
      void refresh().catch(() => {});
    }).then((unlisten) => unlisteners.push(unlisten));

    return () => {
      alive = false;
      for (const unlisten of unlisteners) unlisten();
    };
  }, [refresh]);

  const start = useCallback(() => {
    setErrors([]);
    setBusy(true);
    void invoke('bootstrap_start').catch((error: unknown) => {
      setBusy(false);
      setErrors([String(error)]);
    });
  }, []);

  const cancel = useCallback(() => {
    void invoke('bootstrap_cancel');
  }, []);

  const enter = useCallback(() => {
    void invoke('bootstrap_enter').catch((error: unknown) => {
      setErrors([String(error)]);
    });
  }, []);

  const importPack = useCallback(async () => {
    const selected = await open({
      multiple: false,
      title: '选择离线资源包',
      filters: [{ name: '资源包', extensions: ['zip'] }],
    }).catch(() => null);
    if (!selected || Array.isArray(selected)) return;
    setErrors([]);
    setBusy(true);
    try {
      const next = await invoke<BootstrapStatus>('bootstrap_import', {
        path: selected,
      });
      setStatus(next);
      setProgress({});
    } catch (error: unknown) {
      setErrors([String(error)]);
    } finally {
      setBusy(false);
    }
  }, []);

  const missing = status
    ? status.items.filter(
        (item) =>
          item.required && !item.ready && progress[item.id]?.phase !== 'done',
      )
    : [];
  const platform = navigator.userAgent.includes('Macintosh')
    ? 'mac'
    : navigator.userAgent.includes('Linux')
      ? 'linux'
      : 'windows';
  const estimateMb: Record<string, Record<string, number>> = {
    windows: { pets: 54, node: 35, freellmapi: 6, bun: 60, ffmpeg: 110 },
    mac: { pets: 54, node: 46, freellmapi: 6, bun: 50, ffmpeg: 38 },
    linux: { pets: 54, node: 46, freellmapi: 6, bun: 95, ffmpeg: 58 },
  };
  const missingMb = missing.reduce((sum, item) => {
    // 粗略估算，用来给首次启动一个体量预期。
    const size = estimateMb[platform][item.id] ?? 0;
    return sum + size;
  }, 0);
  const canEnter = Boolean(status?.petReady);

  return (
    <div className="flex h-full flex-col bg-[#f7f2e8] text-[#2b2b2b]">
      <header className="px-6 pt-6 pb-4">
        <h1 className="text-[20px] font-semibold">准备桌宠</h1>
        <p className="mt-1 text-[12px] leading-relaxed text-[rgba(43,43,43,0.55)]">
          首次启动需要宠物素材、FreeLLMAPI
          路由器和本地运行时。可以联网下载，也可以导入离线 zip
          资源包。只在第一次准备，之后直接启动。macOS 还会把动画转成
          HEVC，透明背景才能正常显示。
        </p>
      </header>

      <main className="flex min-h-0 flex-1 flex-col gap-2 overflow-auto px-6 pb-4">
        {status?.items.map((item) => {
          const current = item.ready ? undefined : progress[item.id];
          const done = item.ready || current?.phase === 'done';
          const percent = current?.percent ?? (done ? 100 : 0);
          const running =
            busy &&
            current &&
            (current.phase === 'download' || current.phase === 'extract');
          const failed = current?.phase === 'error';
          return (
            <div
              key={item.id}
              className="rounded-2xl border border-black/[0.07] bg-white/85 px-4 py-3 shadow-[0_1px_3px_rgba(0,0,0,0.04)]"
            >
              <div className="flex items-center gap-3">
                <span
                  className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[12px] ${
                    done
                      ? 'bg-[#e4f2dc] text-[#3d7a32]'
                      : failed
                        ? 'bg-[#fbe3df] text-[#c23b2a]'
                        : 'bg-black/[0.06] text-[rgba(43,43,43,0.45)]'
                  }`}
                >
                  {done ? '✓' : failed ? '!' : '·'}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-[13px] font-medium">{item.label}</div>
                  <div className="mt-0.5 truncate text-[11px] text-[rgba(43,43,43,0.45)]">
                    {current
                      ? phaseText(current)
                      : item.ready
                        ? (item.detail ?? '已就绪')
                        : (item.detail ?? '等待下载或导入')}
                  </div>
                </div>
                {running && current?.percent != null && (
                  <span className="shrink-0 text-[11px] text-[rgba(43,43,43,0.45)]">
                    {current.percent.toFixed(0)}%
                  </span>
                )}
              </div>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-black/[0.06]">
                <div
                  className={`h-full rounded-full transition-[width] ${
                    failed
                      ? 'bg-[#d94f3d]'
                      : done
                        ? 'bg-[#6aa84f]'
                        : 'bg-[#4a7dff]'
                  }`}
                  style={{ width: `${done ? 100 : percent}%` }}
                />
              </div>
            </div>
          );
        })}

        {errors.length > 0 && (
          <div className="rounded-2xl border border-[#e6b3aa] bg-[#fdf0ed] px-4 py-3 text-[11px] leading-relaxed text-[#a63a2a]">
            {errors.map((error) => (
              <div key={error}>{error}</div>
            ))}
          </div>
        )}
      </main>

      <footer className="flex shrink-0 items-center gap-2 border-t border-black/[0.07] bg-white/60 px-6 py-4">
        <span className="min-w-0 flex-1 text-[11px] text-[rgba(43,43,43,0.45)]">
          {status?.ready
            ? '全部准备完成。'
            : missing.length > 0
              ? missingMb > 0
                ? `还差 ${missing.length} 项，共约 ${missingMb} MB。`
                : `还差 ${missing.length} 项。`
              : busy
                ? '正在准备…'
                : ''}
        </span>
        <button
          type="button"
          className="cute-btn"
          onClick={() => void getCurrentWindow().hide()}
        >
          稍后
        </button>
        {busy ? (
          <button type="button" className="cute-btn" onClick={cancel}>
            取消
          </button>
        ) : (
          <>
            <button
              type="button"
              className="cute-btn"
              onClick={() => void importPack()}
            >
              导入资源包
            </button>
            {!status?.ready && (
              <button type="button" className="cute-btn" onClick={start}>
                下载
              </button>
            )}
          </>
        )}
        <button
          type="button"
          className="cute-btn-primary"
          onClick={enter}
          disabled={!canEnter}
        >
          进入桌宠
        </button>
      </footer>
    </div>
  );
}
