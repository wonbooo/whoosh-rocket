import { invoke } from '@tauri-apps/api/core';
import { useEffect, useState } from 'react';
import { listen } from '@tauri-apps/api/event';
import type { AppSettings } from './types';
import type { PetConfig } from '../config';
import { Section } from './SettingsControls';
import { useDecision } from '@/components/shared/useDecision';
const isTauri = '__TAURI_INTERNALS__' in window;
type RuntimeStatus = {
  bundled: boolean;
  ready: boolean;
  node: string | null;
  bun: string | null;
  ffmpeg: string | null;
  ffprobe: string | null;
  pipeline: boolean;
};

export function DataOptions({
  draft,
  packConfig,
  onReset,
  setStatus,
}: {
  draft: AppSettings;
  packConfig: PetConfig | null;
  onReset: () => Promise<void>;
  setStatus: (value: string) => void;
}) {
  const decision = useDecision();
  const [runtimeStatus, setRuntimeStatus] = useState<RuntimeStatus | null>(
    null,
  );

  useEffect(() => {
    if (!isTauri) return;
    let active = true;
    const refresh = (): void => {
      void invoke<RuntimeStatus>('runtime_status')
        .then((value) => {
          if (active) setRuntimeStatus(value);
        })
        .catch(() => {});
    };
    refresh();
    let unlisten: (() => void) | undefined;
    void listen('bootstrap-done', refresh).then((stop) => {
      if (active) unlisten = stop;
      else stop();
    });
    return () => {
      active = false;
      unlisten?.();
    };
  }, []);

  const clearHistory = async () => {
    if (
      !isTauri ||
      !(await decision.confirm(
        '清空全部宠物的聊天记录和图片后无法恢复。',
        '清空全部聊天记录？',
        '清空',
      ))
    )
      return;
    try {
      await invoke('ai_clear_history');
      setStatus('聊天记录已清空。');
    } catch (reason) {
      setStatus(`清空失败：${String(reason)}`);
    }
  };

  return (
    <>
      {decision.dialog}{' '}
      <div className="flex max-w-[620px] flex-col gap-4">
        <Section title="聊天记录">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="cute-btn"
              onClick={() => {
                if (isTauri) {
                  void invoke('open_history', {
                    pack: draft.pet.pack,
                    petName: packConfig?.name ?? draft.pet.pack,
                  }).catch(() => setStatus('打开记录失败，请重试。'));
                }
              }}
            >
              打开完整记录
            </button>
            <button
              type="button"
              className="cute-btn"
              onClick={() => void clearHistory()}
            >
              清空聊天记录
            </button>
          </div>
          <p className="text-[11px] leading-relaxed text-[rgba(43,43,43,0.45)]">
            完整记录窗口支持单条删除、按轮清理；图片会随记录一起清理。
          </p>
        </Section>

        <Section
          title="运行环境"
          note="按需准备语音、模型或视频导入组件。仅办公无需下载这些组件。"
        >
          <div className="flex flex-col gap-1">
            {(
              [
                ['Node', runtimeStatus?.node],
                ['Bun', runtimeStatus?.bun],
                ['ffmpeg', runtimeStatus?.ffmpeg],
                ['ffprobe', runtimeStatus?.ffprobe],
              ] as const
            ).map(([label, path]) => (
              <div key={label} className="flex items-center gap-2 text-[12px]">
                <span className="w-[54px] shrink-0 text-[rgba(43,43,43,0.45)]">
                  {label}
                </span>
                {path ? (
                  <span
                    className="min-w-0 flex-1 truncate text-[#3d7a32]"
                    title={path}
                  >
                    ✓ {path}
                  </span>
                ) : (
                  <span className="text-[#d94f3d]">未找到</span>
                )}
              </div>
            ))}
            <div className="flex items-center gap-2 text-[12px]">
              <span className="w-[54px] shrink-0 text-[rgba(43,43,43,0.45)]">
                素材管线
              </span>
              {runtimeStatus?.pipeline ? (
                <span className="text-[#3d7a32]">✓ 已随安装包提供</span>
              ) : (
                <span className="text-[#d94f3d]">未找到</span>
              )}
            </div>
          </div>
          {runtimeStatus && !runtimeStatus.ready && (
            <div className="flex flex-col gap-2">
              <p className="text-[11px] leading-relaxed text-[#d94f3d]">
                有组件还没有准备好，本机模型、语音或视频导入可能不可用。
              </p>
              <button
                type="button"
                className="cute-btn"
                onClick={() =>
                  void invoke('bootstrap_open').catch(() =>
                    setStatus('打开组件准备失败，请重试。'),
                  )
                }
              >
                管理可选组件
              </button>
            </div>
          )}
        </Section>
        <Section title="重置">
          <button
            type="button"
            className="cute-btn"
            onClick={() => void onReset()}
          >
            恢复默认设置
          </button>
          <p className="text-[11px] leading-relaxed text-[rgba(43,43,43,0.45)]">
            只重置本页偏好；聊天记录、API Key、待办和城市覆盖不会被删除。
          </p>
        </Section>
      </div>
    </>
  );
}
