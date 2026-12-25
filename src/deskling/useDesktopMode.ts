import { useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';

interface DesktopMode {
  pets: boolean;
  market: boolean;
  petAi: boolean;
  visible: number;
}
export function useDesktopMode(desktop: boolean) {
  const [mode, setMode] = useState<DesktopMode>({
    pets: !desktop,
    market: false,
    petAi: false,
    visible: 0,
  });
  useEffect(() => {
    if (!desktop) return;
    let alive = true,
      epoch = 0;
    const stop = listen<DesktopMode>('desktop-mode', (event) => {
      if (alive) {
        epoch++;
        setMode(event.payload);
      }
    })
      .then(async (unlisten) => {
        const job = epoch;
        try {
          const state = await invoke<DesktopMode>('pet_mode');
          if (alive && job === epoch) setMode(state);
        } catch {
          /* 无法确认开关时保持停用 */
        }
        return unlisten;
      })
      .catch(() => undefined);
    return () => {
      alive = false;
      void stop.then((fn) => fn?.());
    };
  }, [desktop]);
  return mode;
}
