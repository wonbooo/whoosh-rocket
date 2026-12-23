import type { RefObject } from 'react';
import type { EnvironmentStore } from '../../types';
import { WeatherView } from './WeatherView';

/**
 * 天气浮层：和待办一样挂在宠物头顶；菜单「查询天气」打开并强制刷新一次。
 * 城市覆盖、检测、保存等操作都收在这里。
 */
export function WeatherFloat({
  open,
  env,
  petHeight,
  onClose,
  panelRef,
}: {
  open: boolean;
  env: EnvironmentStore;
  petHeight: number;
  onClose: () => void;
  panelRef: RefObject<HTMLDivElement | null>;
}) {
  return (
    <div
      id="weather-panel"
      ref={panelRef}
      className="speech-card cute pointer-events-auto absolute left-1/2 z-[7] flex h-[330px] w-[min(500px,94%)] -translate-x-1/2 flex-col"
      style={{ bottom: petHeight + 8 }}
      hidden={!open}
      role="dialog"
      aria-label="天气"
    >
      <div className="flex h-[34px] shrink-0 items-center gap-2.5 border-b border-black/[0.07] px-4">
        <span className="text-[15px] font-semibold text-[#2b2b2b]">天气</span>
        <span className="text-[12px] text-[rgba(43,43,43,0.45)]">
          可填城市修正
        </span>
        <span className="flex-1" />
        <button
          id="weather-close"
          type="button"
          title="关闭"
          className="rounded-md px-2 py-0.5 text-[17px] leading-none text-[rgba(43,43,43,0.45)] hover:bg-black/[0.06] hover:text-[#2b2b2b]"
          onClick={onClose}
        >
          ✕
        </button>
      </div>
      <WeatherView env={env} active={open} />
    </div>
  );
}
