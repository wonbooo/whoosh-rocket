import { type RefObject, useCallback, useEffect, useRef } from 'react';
import type { PetConfig } from '../../config';
import type { Pet } from '../../engine/pet';
import type { EnvironmentFacts, Todo } from '../../types';
import type { BubbleApi } from '../contracts';
import { pickMutterLine } from './mutter';

type MutterOptions = {
  config: PetConfig | null;
  petRef: RefObject<Pet | null>;
  bubble: BubbleApi;
  panelOpen: boolean;
  menuOpen: boolean;
  todos: Todo[];
  environment: EnvironmentFacts | null;
  marketLine?: string;
  onLog: (tag: string, data: Record<string, unknown>) => void;
  /** 可选：把这句话念出来（语音开关由调用方判断）。 */
  speak?: (text: string) => void;
  /** 可选：AI 生成一句碎碎念；失败返回 null，由调用方回落配置台词。 */
  generate?: () => Promise<string | null>;
  /** AI 碎碎念概率（0–100）。 */
  aiChance?: number;
};

/** 空闲碎碎念：定时触发；菜单里的「碎碎念」用 force 立即来一句。 */
export function useMutter(options: MutterOptions): {
  speak: (force?: boolean) => boolean;
} {
  const current = useRef(options);
  current.current = options;
  const lastLine = useRef<string | null>(null);

  const speak = useCallback((force = false): boolean => {
    const {
      config,
      petRef,
      bubble,
      panelOpen,
      menuOpen,
      todos,
      environment,
      marketLine,
      onLog,
    } = current.current;
    if (!config) return false;
    if (!force && !config.mutter.enabled) return false;
    if (document.visibilityState !== 'visible') return false;
    if (!force && (panelOpen || menuOpen)) return false;
    const pet = petRef.current;
    if (!pet) return false;
    if (force ? !pet.canSpeak() : !pet.canMutter()) return false;

    const line = pickMutterLine({
      lines: config.mutter.lines,
      todos,
      environment,
      marketLine,
      now: new Date(),
      last: lastLine.current,
    });
    if (!line) return false;
    lastLine.current = line;
    bubble.show(line, 6000);
    onLog('mutter', { line, forced: force });

    const generate = current.current.generate;
    const chance = current.current.aiChance ?? 0;
    if (generate && Math.random() * 100 < chance) {
      // 先把配置台词放出来，AI 回来再替换；这样即使模型很慢，宠物也不会发呆。
      void (async () => {
        try {
          const generated = await generate();
          if (!generated) {
            current.current.speak?.(line);
            return;
          }
          const petNow = current.current.petRef.current;
          if (!petNow || (force ? !petNow.canSpeak() : !petNow.canMutter())) {
            current.current.speak?.(line);
            return;
          }
          lastLine.current = generated;
          bubble.show(generated, 6000);
          current.current.speak?.(generated);
          current.current.onLog('mutter-ai', {
            line: generated,
            forced: force,
          });
        } catch {
          current.current.speak?.(line);
        }
      })();
    } else {
      current.current.speak?.(line);
    }
    return true;
  }, []);

  useEffect(() => {
    if (!options.config?.mutter.enabled) return;
    let timer: number;
    const schedule = (): void => {
      const config = current.current.config;
      if (!config) return;
      const min = Math.max(10, config.mutter.minSeconds) * 1000;
      const max = Math.max(min, config.mutter.maxSeconds * 1000);
      timer = window.setTimeout(
        () => {
          speak(false);
          schedule();
        },
        min + Math.random() * (max - min),
      );
    };
    schedule();
    return () => window.clearTimeout(timer);
  }, [options.config, speak]);

  return { speak };
}
