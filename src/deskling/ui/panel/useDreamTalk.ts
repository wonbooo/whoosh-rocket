import { type RefObject, useEffect, useRef } from 'react';
import type { PetConfig } from '../../config';
import type { Pet } from '../../engine/pet';
import type { BubbleApi } from '../contracts';

type Options = {
  enabled: boolean;
  config: PetConfig | null;
  petRef: RefObject<Pet | null>;
  bubble: BubbleApi;
  onLog: (tag: string, data: Record<string, unknown>) => void;
  speak?: (text: string) => void;
};

/** 说梦话：只在小家伙睡着时触发，间隔由 pet.jsonc / 设置里的 dreamTalk 控制。 */
export function useDreamTalk(options: Options): void {
  const current = useRef(options);
  current.current = options;
  const lastLine = useRef<string | null>(null);

  useEffect(() => {
    if (!options.enabled) return;
    let timer: number | null = null;
    let nextAt = 0;
    let wasSleeping = false;

    const interval = (): number => {
      const talk = current.current.config?.dreamTalk;
      if (!talk) return 600_000;
      const min = Math.max(30, talk.minSeconds) * 1000;
      const max = Math.max(min, talk.maxSeconds * 1000);
      return min + Math.random() * (max - min);
    };
    nextAt = Date.now() + interval();

    const tick = (): void => {
      const { config, petRef, bubble, onLog, speak } = current.current;
      const pet = petRef.current;
      if (!config || !pet) {
        timer = window.setTimeout(tick, 5000);
        return;
      }
      const sleeping = pet.isSleeping();
      if (wasSleeping && !sleeping) {
        // 醒来后重新计时，避免刚睡下就立刻说梦话。
        nextAt = Date.now() + interval();
      }
      wasSleeping = sleeping;
      if (sleeping && pet.canDream() && Date.now() >= nextAt) {
        const pool =
          config.lines.dream.length > 0 ? config.lines.dream : ['唔……'];
        const usable = pool.filter((line) => line !== lastLine.current);
        const source = usable.length > 0 ? usable : pool;
        const line =
          source[Math.floor(Math.random() * source.length)] ?? '唔……';
        lastLine.current = line;
        bubble.show(line, 6000);
        speak?.(line);
        onLog('dream-talk', { line });
        nextAt = Date.now() + interval();
      }
      timer = window.setTimeout(tick, 5000);
    };
    timer = window.setTimeout(tick, 5000);
    return () => {
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [options.enabled]);
}
