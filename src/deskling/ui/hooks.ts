import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  BubbleApi,
  MenuApi,
  MenuItem,
  ScoreApi,
  ScoreInfo,
} from './contracts';
import { SCORE_POPUP_MS } from './score';

export type BubbleState = { kind: 'text'; text: string; on: boolean };

/** 气泡状态：引擎/菜单调 show/hide，React 只负责渲染。 */
export function useBubbleApi(): { api: BubbleApi; state: BubbleState } {
  const [state, setState] = useState<BubbleState>({
    kind: 'text',
    text: '',
    on: false,
  });
  const timer = useRef<number | null>(null);

  const arm = useCallback((ms: number) => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      timer.current = null;
      setState((prev) => ({ ...prev, on: false }));
    }, ms);
  }, []);

  const api = useMemo<BubbleApi>(
    () => ({
      show(text, ms = 3500) {
        if (!text) return;
        setState({ kind: 'text', text, on: true });
        arm(ms);
      },
      hide() {
        if (timer.current !== null) {
          window.clearTimeout(timer.current);
          timer.current = null;
        }
        setState((prev) => (prev.on ? { ...prev, on: false } : prev));
      },
    }),
    [arm],
  );

  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    },
    [],
  );

  return { api, state };
}

export type ScoreState = ScoreInfo & { on: boolean; seq: number };

const SCORE_OFF: ScoreState = {
  on: false,
  x: 0,
  y: 0,
  score: 0,
  speed: 0,
  size: 0,
  seq: 0,
};

/** 得分信息卡状态：引擎调 show，React 只负责渲染；到点自动收起。 */
export function useScoreApi(): { api: ScoreApi; state: ScoreState } {
  const [state, setState] = useState<ScoreState>(SCORE_OFF);
  const timer = useRef<number | null>(null);

  const api = useMemo<ScoreApi>(
    () => ({
      show(info) {
        // seq 递增：即使上一次还在显示，也按新的点击点重挂一次。
        setState((prev) => ({ ...info, on: true, seq: prev.seq + 1 }));
        if (timer.current !== null) window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => {
          timer.current = null;
          setState((prev) => ({ ...prev, on: false }));
        }, SCORE_POPUP_MS);
      },
    }),
    [],
  );

  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    },
    [],
  );

  return { api, state };
}

export type MenuState = {
  open: boolean;
  x: number;
  y: number;
  items: MenuItem[];
  onClose: (() => void) | null;
};

/** 右键菜单状态：开/关、位置、菜单项都由引擎驱动。 */
export function useMenuApi(): { api: MenuApi; state: MenuState } {
  const [state, setState] = useState<MenuState>({
    open: false,
    x: 0,
    y: 0,
    items: [],
    onClose: null,
  });
  const current = useRef(state);
  current.current = state;

  const open = useCallback(
    (x: number, y: number, items: MenuItem[], onClose: () => void) => {
      current.current = { open: true, x, y, items, onClose };
      setState(current.current);
    },
    [],
  );

  const close = useCallback(() => {
    const snapshot = current.current;
    if (!snapshot.open) return;
    current.current = { ...snapshot, open: false, items: [], onClose: null };
    setState(current.current);
    snapshot.onClose?.();
  }, []);

  const api = useMemo<MenuApi>(
    () => ({
      open,
      close,
      get isOpen() {
        return current.current.open;
      },
    }),
    [open, close],
  );

  return { api, state };
}
