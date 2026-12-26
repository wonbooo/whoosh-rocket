import { useSyncExternalStore } from 'react';
import { chooseScene, useAppearance, initAppearance } from './appearance';

export type ColorMode = 'light' | 'dark';

export const COLOR_MODE_KEY = 'whoosh-theme';

const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) {
    listener();
  }
}

export function storedColorMode(): ColorMode {
  try {
    return localStorage.getItem(COLOR_MODE_KEY) === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

export function applyColorMode(mode: ColorMode): void {
  document.documentElement.classList.toggle('dark', mode === 'dark');
  document.documentElement.style.colorScheme = mode;
  emit();
}

export function setColorMode(mode: ColorMode): void {
  try {
    localStorage.setItem(COLOR_MODE_KEY, mode);
  } catch {
    /* private mode */
  }
  const { saved } = useAppearance.getState();
  chooseScene(mode === 'dark' ? saved.night : saved.day);
  emit();
}

export function initColorMode(): void {
  initAppearance();
  emit();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  const unsubscribe = useAppearance.subscribe(listener);
  return () => {
    unsubscribe();
    listeners.delete(listener);
  };
}

function currentMode(): ColorMode {
  return document.documentElement.classList.contains('dark') ? 'dark' : 'light';
}

export function useColorMode(): ColorMode {
  return useSyncExternalStore(subscribe, currentMode, () => 'light');
}
