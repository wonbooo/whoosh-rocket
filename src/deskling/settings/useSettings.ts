import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  type AppSettings,
  DEFAULT_SETTINGS,
  mergeSettings,
  type SettingsEnvelope,
} from './types';

const isTauri =
  typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
const STORAGE_KEY = 'deskling.settings';

function readLocal(): AppSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? mergeSettings(JSON.parse(raw)) : DEFAULT_SETTINGS;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

/** 设置读写：桌面走 Rust，浏览器用 localStorage，方便直接开页面调 UI。 */
export function useSettings() {
  const [settings, setSettings] = useState<AppSettings>(() =>
    isTauri ? DEFAULT_SETTINGS : readLocal(),
  );
  const [exists, setExists] = useState(false);
  const [ready, setReady] = useState(!isTauri);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const current = useRef(settings);
  current.current = settings;

  const apply = useCallback((next: AppSettings) => {
    setSettings(next);
    current.current = next;
  }, []);

  const load = useCallback(async () => {
    if (!isTauri) {
      apply(readLocal());
      setReady(true);
      return;
    }
    try {
      const envelope = await invoke<SettingsEnvelope>('settings_get');
      apply(mergeSettings(envelope.settings));
      setExists(envelope.exists);
      setError('');
    } catch (reason) {
      setError(String(reason));
    } finally {
      setReady(true);
    }
  }, [apply]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!isTauri) return;
    let unlisten: UnlistenFn | undefined;
    let alive = true;
    void listen<AppSettings>('settings-changed', (event) => {
      if (!alive) return;
      apply(mergeSettings(event.payload));
      setExists(true);
    }).then((fn) => {
      if (alive) unlisten = fn;
      else fn();
    });
    return () => {
      alive = false;
      unlisten?.();
    };
  }, [apply]);

  const save = useCallback(
    async (next?: AppSettings): Promise<AppSettings | null> => {
      const value = next ?? current.current;
      setSaving(true);
      setError('');
      try {
        if (!isTauri) {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
          apply(value);
          setExists(true);
          return value;
        }
        const saved = await invoke<AppSettings>('settings_save', {
          settings: value,
        });
        const merged = mergeSettings(saved);
        apply(merged);
        setExists(true);
        return merged;
      } catch (reason) {
        setError(String(reason));
        return null;
      } finally {
        setSaving(false);
      }
    },
    [apply],
  );

  const reset = useCallback(async (): Promise<AppSettings | null> => {
    setSaving(true);
    setError('');
    try {
      if (!isTauri) {
        localStorage.removeItem(STORAGE_KEY);
        apply(DEFAULT_SETTINGS);
        setExists(false);
        return DEFAULT_SETTINGS;
      }
      const saved = await invoke<AppSettings>('settings_reset');
      const merged = mergeSettings(saved);
      apply(merged);
      setExists(false);
      return merged;
    } catch (reason) {
      setError(String(reason));
      return null;
    } finally {
      setSaving(false);
    }
  }, [apply]);

  return {
    settings,
    exists,
    ready,
    saving,
    error,
    setSettings: apply,
    load,
    save,
    reset,
  };
}
