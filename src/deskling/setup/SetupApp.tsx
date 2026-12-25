import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { open } from '@tauri-apps/plugin-dialog';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useDecision } from '@/components/shared/useDecision';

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
  const { dialog, confirm } = useDecision();
  const cancelled = useRef(false);
  const [importPhase, setImportPhase] = useState('');
  const [status, setStatus] = useState<BootstrapStatus | null>(null);
  const [progress, setProgress] = useState<Record<string, BootstrapProgress>>(
    {},
  );
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [selection, setSelection] = useState({
    pets: false,
    ai: false,
    video: false,
  });
  const [enabled, setEnabled] = useState(false);
  const chosen = (id: string) =>
    ['pets', 'pets-mov'].includes(id)
      ? selection.pets
      : id === 'node' || id === 'freellmapi'
        ? selection.ai
        : id === 'ffmpeg'
          ? selection.video ||
            (selection.pets && navigator.userAgent.includes('Mac'))
          : id === 'bun'
            ? selection.video
            : false;
  const any = Object.values(selection).some(Boolean);

  const refresh = useCallback(async () => {
    const mode = await invoke<{ pets: boolean }>('pet_mode');
    setEnabled(mode.pets);
    setSelection({ pets: mode.pets, ai: !mode.pets, video: false });
    const next = await invoke<BootstrapStatus>('bootstrap_status');
    setStatus(next);
    setBusy(next.running);
    return next;
  }, []);

  useEffect(() => {
    let alive = true;
    const unlisteners: Array<() => void> = [];
    const register = (stop: () => void) => {
      if (alive) unlisteners.push(stop);
      else stop();
    };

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
    }).then(register);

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
    }).then(register);

    void listen('bootstrap-opened', () => {
      if (!alive) return;
      void refresh().catch(() => {});
    }).then(register);

    return () => {
      alive = false;
      for (const unlisten of unlisteners) unlisten();
    };
  }, [refresh]);

  const start = useCallback(() => {
    setErrors([]);
    setBusy(true);
    setProgress({});
    void invoke('bootstrap_start', { selection }).catch((error: unknown) => {
      setBusy(false);
      setErrors([String(error)]);
    });
  }, [selection]);

  const cancel = useCallback(() => {
    cancelled.current = true;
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
    setImportPhase('校验离线包…');
    cancelled.current = false;
    try {
      const info = await invoke<{
        digest: string;
        matched: boolean;
        size: number;
      }>('bootstrap_preview', { path: selected });
      if (cancelled.current) return;
      const labels = [
        selection.pets && '宠物素材',
        selection.ai && 'AI 与语音',
        selection.video && '视频导入工具',
      ]
        .filter(Boolean)
        .join('、');
      if (
        !(await confirm(
          [
            selected + ' · ' + formatBytes(info.size),
            '所选组件为' + labels + '。',
            'SHA-256 ' + info.digest,
            info.matched
              ? '与同名 .sha256 校验文件一致。'
              : '未找到同名 .sha256 文件，请向提供方核对上方校验值。',
            '校验值只用于确认内容一致，不能证明来源可信。导入时会运行所选工具的版本检查并替换对应文件。',
          ].join('\n'),
          '确认离线资源来源？',
          '信任来源并导入',
        ))
      )
        return;
      if (cancelled.current) return;
      setImportPhase('正在导入…');
      const next = await invoke<BootstrapStatus>('bootstrap_import', {
        path: selected,
        digest: info.digest,
        selection,
      });
      setStatus(next);
      setProgress({});
    } catch (error: unknown) {
      setErrors([String(error)]);
    } finally {
      setImportPhase('');
      setBusy(false);
    }
  }, [selection, confirm]);

  const missing = status
    ? status.items.filter(
        (item) =>
          chosen(item.id) && !item.ready && progress[item.id]?.phase !== 'done',
      )
    : [];
  const platform = navigator.userAgent.includes('Macintosh')
    ? 'mac'
    : navigator.userAgent.includes('Linux')
      ? 'linux'
      : 'windows';
  const estimateMb: Record<string, Record<string, number>> = {
    windows: { pets: 54, node: 35, freellmapi: 6, bun: 38, ffmpeg: 114 },
    mac: { pets: 54, node: 46, freellmapi: 6, bun: 50, ffmpeg: 38 },
    linux: { pets: 54, node: 46, freellmapi: 6, bun: 95, ffmpeg: 58 },
  };
  const missingMb = missing.reduce((sum, item) => {
    // 粗略估算，用来给首次启动一个体量预期。
    const size = estimateMb[platform][item.id] ?? 0;
    return sum + size;
  }, 0);
  const canEnter = Boolean(status?.petReady && enabled && !busy);

  return (
    <div className="flex h-full flex-col bg-[#f7f2e8] text-[#2b2b2b]">
      {dialog}
      <header className="px-6 pt-6 pb-4">
        <h1 className="text-[20px] font-semibold">管理可选组件</h1>
        {importPhase && <p role="status">{importPhase}</p>}
        <p className="mt-1 text-[12px] leading-relaxed text-[rgba(43,43,43,0.55)]">
          只下载或导入已勾选的组件。办公功能无需这些资源。离线 ZIP
          可能包含可执行文件，请只选择来源可信的资源包。macOS 动画转换另需
          ffmpeg。
        </p>
        <div className="mt-3 flex flex-wrap gap-3 text-[13px]">
          {(
            [
              ['pets', '宠物素材'],
              ['ai', 'AI 与语音'],
              ['video', '视频导入工具'],
            ] as const
          ).map(([k, title]) => (
            <label key={k} className="flex items-center gap-1">
              <input
                type="checkbox"
                checked={selection[k]}
                disabled={busy}
                onChange={(event) =>
                  setSelection((prev) => ({
                    ...prev,
                    [k]: event.target.checked,
                  }))
                }
              />
              {title}
            </label>
          ))}
        </div>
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
                  <div className="text-[13px] font-medium">
                    {item.label}{' '}
                    {!done && estimateMb[platform][item.id]
                      ? ' · 约 ' + estimateMb[platform][item.id] + ' MB'
                      : ''}
                    {!done && chosen(item.id) ? ' · 已选' : ''}
                  </div>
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
          {!any
            ? '请选择组件'
            : status && !busy && missing.length === 0
              ? '所选组件已就绪。'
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
              disabled={!any}
              onClick={() => void importPack()}
            >
              导入资源包
            </button>
            {missing.length > 0 && (
              <button type="button" className="cute-btn" onClick={start}>
                {errors.length ? '重试' : '下载'}
              </button>
            )}
          </>
        )}
        {enabled && (
          <button
            type="button"
            className="cute-btn-primary"
            onClick={enter}
            disabled={!canEnter}
          >
            进入桌宠
          </button>
        )}
      </footer>
    </div>
  );
}
