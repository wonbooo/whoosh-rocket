import type { RefObject } from 'react';
import type { SystemStats } from '../../types';

function formatBytes(bytes: number): string {
  const gb = bytes / 1024 ** 3;
  if (gb >= 1024) return `${(gb / 1024).toFixed(1)} TB`;
  if (gb >= 1) return `${gb.toFixed(1)} GB`;
  return `${Math.max(0, Math.round(bytes / 1024 ** 2))} MB`;
}

function formatRate(bytesPerSecond: number): string {
  if (bytesPerSecond >= 1024 ** 3)
    return `${(bytesPerSecond / 1024 ** 3).toFixed(2)} GB/s`;
  if (bytesPerSecond >= 1024 ** 2)
    return `${(bytesPerSecond / 1024 ** 2).toFixed(1)} MB/s`;
  if (bytesPerSecond >= 1024)
    return `${(bytesPerSecond / 1024).toFixed(0)} KB/s`;
  return `${Math.max(0, Math.round(bytesPerSecond))} B/s`;
}

function formatUptime(seconds: number): string {
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (days > 0) return `${days} 天 ${hours} 小时`;
  if (hours > 0) return `${hours} 小时 ${minutes} 分`;
  return `${minutes} 分`;
}

function barColor(percent: number): string {
  if (percent >= 90) return '#d94f3d';
  if (percent >= 70) return '#d9822b';
  return '#4a7dff';
}

function Bar({ percent }: { percent: number }) {
  const value = Math.max(0, Math.min(100, percent));
  return (
    <div className="h-2 overflow-hidden rounded-full bg-black/[0.08]">
      <div
        className="h-full rounded-full transition-[width] duration-500 ease-out"
        style={{ width: `${value}%`, background: barColor(value) }}
      />
    </div>
  );
}

function StatRow({
  label,
  value,
  percent,
  id,
}: {
  label: string;
  value: string;
  percent: number;
  id?: string;
}) {
  return (
    <div className="flex flex-col gap-1" id={id}>
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-[13px] text-[rgba(43,43,43,0.55)]">{label}</span>
        <span className="text-[13px] font-semibold tabular-nums text-[#1f1f1f]">
          {value}
        </span>
      </div>
      <Bar percent={percent} />
    </div>
  );
}

/** 系统资源浮层：CPU / 内存 / GPU / 网络速率，每秒刷新（GPU 2 秒采样）。 */
export function SystemFloat({
  open,
  stats,
  error,
  petHeight,
  onClose,
  panelRef,
}: {
  open: boolean;
  stats: SystemStats | null;
  error: string;
  petHeight: number;
  onClose: () => void;
  panelRef: RefObject<HTMLDivElement | null>;
}) {
  return (
    <div
      id="system-panel"
      ref={panelRef}
      className="speech-card cute pointer-events-auto absolute left-1/2 z-[7] flex h-[300px] w-[min(500px,94%)] -translate-x-1/2 flex-col"
      style={{ bottom: petHeight + 12 }}
      hidden={!open}
      role="dialog"
      aria-label="系统资源"
    >
      <div className="flex h-[34px] shrink-0 items-center gap-2.5 border-b border-black/[0.07] px-4">
        <span className="text-[15px] font-semibold text-[#2b2b2b]">
          系统资源
        </span>
        <span className="text-[13px] text-[rgba(43,43,43,0.45)]">
          每秒刷新 · GPU 2s
        </span>
        <span className="flex-1" />
        <button
          id="system-close"
          type="button"
          title="关闭"
          className="rounded-md px-2 py-0.5 text-[17px] leading-none text-[rgba(43,43,43,0.45)] hover:bg-black/[0.06] hover:text-[#2b2b2b]"
          onClick={onClose}
        >
          ✕
        </button>
      </div>

      <div className="cute-scroll flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 pb-3 pt-3">
        {error ? (
          <div className="text-[12px] text-[#d94f3d]">{error}</div>
        ) : !stats ? (
          <div className="text-[13px] text-[rgba(43,43,43,0.45)]">读取中…</div>
        ) : (
          <>
            <StatRow
              id="system-cpu"
              label="CPU"
              value={`${Math.round(stats.cpu)}%`}
              percent={stats.cpu}
            />
            <StatRow
              id="system-memory"
              label="内存"
              value={`${formatBytes(stats.memoryUsed)} / ${formatBytes(stats.memoryTotal)}`}
              percent={stats.memoryPercent}
            />
            {stats.gpus.length === 0 ? (
              <div
                id="system-gpu"
                className="text-[12px] text-[rgba(43,43,43,0.45)]"
              >
                GPU：没有读到显卡信息
              </div>
            ) : (
              stats.gpus.slice(0, 2).map((gpu) => (
                <div key={`${gpu.name}-${gpu.vendor}`} id="system-gpu">
                  <StatRow
                    label={`GPU ${gpu.name}`}
                    value={
                      gpu.usage !== undefined
                        ? `${Math.round(gpu.usage)}%${
                            gpu.memoryUsed !== undefined && gpu.memoryTotal
                              ? ` · ${formatBytes(gpu.memoryUsed)} / ${formatBytes(gpu.memoryTotal)}`
                              : ''
                          }`
                        : '采样中…'
                    }
                    percent={gpu.usage ?? 0}
                  />
                </div>
              ))
            )}
            <div className="h-px bg-black/[0.07]" />
            <div id="system-network" className="flex flex-col gap-1.5">
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-[13px] text-[rgba(43,43,43,0.55)]">
                  网络
                </span>
                <span className="text-[13px] font-semibold tabular-nums text-[#1f1f1f]">
                  ↓ {formatRate(stats.networkDownBps)} · ↑{' '}
                  {formatRate(stats.networkUpBps)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3 text-[11px] text-[rgba(43,43,43,0.4)]">
                <span>本次开机累计</span>
                <span className="tabular-nums">
                  ↓ {formatBytes(stats.networkTotalReceived)} · ↑{' '}
                  {formatBytes(stats.networkTotalTransmitted)}
                </span>
              </div>
            </div>
            <div className="mt-auto flex items-center justify-between border-t border-black/[0.08] pt-2 text-[11px] text-[rgba(43,43,43,0.4)]">
              <span>已运行 {formatUptime(stats.uptime)}</span>
              <span>
                {stats.gpus.length} 个 GPU · {stats.disks.length} 个磁盘
              </span>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
