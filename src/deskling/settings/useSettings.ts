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
    if (isTauri && next.updatedAt < current.current.updatedAt) return;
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
      const saved = mergeSettings(envelope.settings);
      if (saved.updatedAt < current.current.updatedAt) return;
      apply(saved);
      setExists(envelope.exists);
      setError('');
    } catch (reason) {
      setError(String(reason));
    } finally {
      setReady(true);
    }
  }, [apply]);

  useEffect(() => {
    if (!isTauri) return;
    let unlisten: UnlistenFn | undefined;
    let alive = true;
    void listen<AppSettings>('settings-changed', (event) => {
      if (!alive) return;
      apply(mergeSettings(event.payload));
      setExists(true);
    })
      .then((fn) => {
        if (!alive) {
          fn();
          return;
        }
        unlisten = fn;
        void load();
      })
      .catch(() => {
        if (alive) void load();
      });
    return () => {
      alive = false;
      unlisten?.();
    };
  }, [apply, load]);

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
        return current.current;
      } catch (reason) {
        if (isTauri) await load();
        setError(String(reason));
        return null;
      } finally {
        setSaving(false);
      }
    },
    [apply, load],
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
      const saved = await invoke<AppSettings>('settings_reset', {
        expected: current.current.updatedAt,
      });
      const merged = mergeSettings(saved);
      apply(merged);
      setExists(false);
      return current.current;
    } catch (reason) {
      if (isTauri) await load();
      setError(String(reason));
      return null;
    } finally {
      setSaving(false);
    }
  }, [apply, load]);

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
