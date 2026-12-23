import { invoke } from '@tauri-apps/api/core';
import { type RefObject, useEffect, useRef, useState } from 'react';
import type { Pet } from '../engine/pet';
import type { BubbleApi } from '../ui/contracts';

type ForegroundInfo = {
  process: string;
  title: string;
  pid: number;
};

type Options = {
  enabled: boolean;
  react: boolean;
  pollSeconds: number;
  petRef: RefObject<Pet | null>;
  bubble: BubbleApi;
  onLog: (tag: string, data: Record<string, unknown>) => void;
};

const REACTIONS: Record<string, string> = {
  code: '又在写代码呀，记得活动一下脖子。',
  cursor: '又在写代码呀，记得喝水。',
  devenv: '在写代码呀，慢慢来。',
  idea64: '在写 Java 吗？加油。',
  pycharm64: '在写 Python 呀。',
  webstorm64: '在写前端呀。',
  sublime_text: '在敲代码呀。',
  notepad: '在写东西呀。',
  chrome: '在浏览网页呀。',
  msedge: '在浏览网页呀。',
  firefox: '在浏览网页呀。',
  explorer: '在整理文件呀。',
  wechat: '在聊天呀。',
  qq: '在聊天呀。',
  telegram: '在聊天呀。',
  discord: '在聊天呀。',
  steam: '要玩游戏了吗？',
  epicgameslauncher: '要玩游戏了吗？',
  winword: '在忙工作呀。',
  excel: '在忙表格呀。',
  powerpnt: '在做演示稿呀。',
  spotify: '在听歌呀。',
  cloudmusic: '在听歌呀。',
  windowsterminal: '在敲命令呀。',
  powershell: '在敲命令呀。',
  cmd: '在敲命令呀。',
};

/** 前台应用感知：只在进程变化时做一句本地反应；标题默认不外传。 */
export function useForeground(options: Options): ForegroundInfo | null {
  const current = useRef(options);
  current.current = options;
  const [info, setInfo] = useState<ForegroundInfo | null>(null);

  useEffect(() => {
    if (!options.enabled || !options.react) return;
    let alive = true;
    let timer: number | null = null;
    let previous = '';
    let sawFirst = false;
    let lastReact = 0;

    const tick = async (): Promise<void> => {
      if (!alive) return;
      try {
        const info = await invoke<ForegroundInfo>('foreground_get');
        if (!alive) return;
        setInfo((previous) =>
          previous &&
          previous.process === info.process &&
          previous.title === info.title &&
          previous.pid === info.pid
            ? previous
            : info,
        );
        const process = info.process.trim().toLowerCase();
        if (!sawFirst) {
          sawFirst = true;
          previous = process;
        } else if (process && process !== previous) {
          previous = process;
          const line = REACTIONS[process];
          const pet = current.current.petRef.current;
          const now = Date.now();
          if (
            line &&
            process !== 'deskling' &&
            pet &&
            pet.canSpeak() &&
            !pet.isSleeping() &&
            now - lastReact > 30_000
          ) {
            lastReact = now;
            current.current.bubble.show(line, 5000);
            current.current.onLog('foreground-react', {
              process,
              hasTitle: Boolean(info.title),
            });
          }
        }
      } catch {
        /* 读不到前台窗口就安静地跳过 */
      } finally {
        if (alive) {
          const seconds = Math.max(
            2,
            Math.min(120, Number(current.current.pollSeconds) || 8),
          );
          timer = window.setTimeout(tick, seconds * 1000);
        }
      }
    };
    if (document.visibilityState === 'visible') void tick();
    else timer = window.setTimeout(tick, 3000);

    return () => {
      alive = false;
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [options.enabled, options.react]);

  if (!options.enabled || !options.react) return null;
  return info;
}
