import { invoke } from '@tauri-apps/api/core';

export type Rect = { x: number; y: number; w: number; h: number };

/** 一只宠物的运动快照，供跨窗口互撞与 HTTP /state 使用。 */
export type PetState = {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  vx: number;
  vy: number;
  anim: string;
  sleeping: boolean;
  updatedAt?: number;
};

export type MonitorInfo = {
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  work_x: number;
  work_y: number;
  work_w: number;
  work_h: number;
  scale: number;
  primary: boolean;
};

export type DesktopGeometry = {
  monitors: MonitorInfo[];
  work_x: number;
  work_y: number;
  work_w: number;
  work_h: number;
  scale: number;
  view_dpr: number;
  cursor_x: number;
  cursor_y: number;
  win_x: number;
  win_y: number;
  win_w: number;
  win_h: number;
};

/**
 * 宠物引擎与桌面壳之间唯一的接缝。
 * Tauri 实现走 IPC；浏览器实现全部 no-op，方便直接开页面调 UI。
 */
export interface DesktopBridge {
  readonly isDesktop: boolean;
  setInteractiveRects(rects: Rect[]): Promise<void>;
  setViewMetrics(dpr: number): Promise<void>;
  moveWindowCss(x: number, y: number): Promise<void>;
  getWindowPositionCss(): Promise<{ x: number; y: number }>;
  setWindowSizeCss(w: number, h: number): Promise<void>;
  getGeometry(): Promise<DesktopGeometry>;
  quit(): Promise<void>;
  hide(): Promise<void>;
  log(line: string): Promise<void>;
  /** 弹一条系统通知；权限被拒或环境不支持时静默跳过。 */
  notify(title: string, body: string): Promise<void>;
  /** 上报本宠物的运动快照（跨窗口互撞/HTTP 状态）。 */
  reportPetState(state: PetState): Promise<void>;
  /** 读取其它宠物的最新快照。 */
  getPetStates(): Promise<PetState[]>;
}

const isTauri = '__TAURI_INTERNALS__' in window;

class TauriBridge implements DesktopBridge {
  readonly isDesktop = true;

  async setInteractiveRects(rects: Rect[]): Promise<void> {
    await invoke('set_interactive_rects', { rects });
  }

  async setViewMetrics(dpr: number): Promise<void> {
    await invoke('set_view_metrics', { dpr });
  }

  async moveWindowCss(x: number, y: number): Promise<void> {
    await invoke('move_window_css', { x, y });
  }

  async getWindowPositionCss(): Promise<{ x: number; y: number }> {
    const [x, y] = await invoke<[number, number]>('get_window_position_css');
    return { x, y };
  }

  async setWindowSizeCss(w: number, h: number): Promise<void> {
    await invoke('set_window_size_css', { w, h });
  }

  async getGeometry(): Promise<DesktopGeometry> {
    return invoke<DesktopGeometry>('get_desktop_geometry');
  }

  async quit(): Promise<void> {
    await invoke('quit_app');
  }

  async hide(): Promise<void> {
    await invoke('hide_window');
  }

  async log(line: string): Promise<void> {
    await invoke('debug_log', { line });
  }

  async notify(title: string, body: string): Promise<void> {
    try {
      const { isPermissionGranted, requestPermission, sendNotification } =
        await import('@tauri-apps/plugin-notification');
      let granted = await isPermissionGranted();
      if (!granted) granted = (await requestPermission()) === 'granted';
      if (granted) sendNotification({ title, body });
    } catch {
      /* 插件不可用或用户拒绝 */
    }
  }

  async reportPetState(state: PetState): Promise<void> {
    await invoke('report_pet_state', { state });
  }

  async getPetStates(): Promise<PetState[]> {
    return invoke<PetState[]>('get_pet_states');
  }
}

class BrowserBridge implements DesktopBridge {
  readonly isDesktop = false;

  async setInteractiveRects(): Promise<void> {}

  async setViewMetrics(): Promise<void> {}

  async moveWindowCss(): Promise<void> {}

  async getWindowPositionCss(): Promise<{ x: number; y: number }> {
    return { x: 0, y: 0 };
  }

  async setWindowSizeCss(): Promise<void> {}

  async getGeometry(): Promise<DesktopGeometry> {
    const dpr = window.devicePixelRatio || 1;
    return {
      monitors: [],
      work_x: 0,
      work_y: 0,
      work_w: window.innerWidth * dpr,
      work_h: window.innerHeight * dpr,
      scale: dpr,
      view_dpr: dpr,
      cursor_x: 0,
      cursor_y: 0,
      win_x: 0,
      win_y: 0,
      win_w: window.innerWidth * dpr,
      win_h: window.innerHeight * dpr,
    };
  }

  async quit(): Promise<void> {
    window.close();
  }

  async hide(): Promise<void> {}

  async log(line: string): Promise<void> {
    console.log('[deskling]', line);
  }

  async notify(title: string, body: string): Promise<void> {
    if (!('Notification' in window)) return;
    try {
      if (Notification.permission === 'default')
        await Notification.requestPermission();
      if (Notification.permission === 'granted')
        new Notification(title, { body });
    } catch {
      /* 浏览器权限被拒 */
    }
  }

  async reportPetState(): Promise<void> {}

  async getPetStates(): Promise<PetState[]> {
    return [];
  }
}

export function createBridge(): DesktopBridge {
  return isTauri ? new TauriBridge() : new BrowserBridge();
}
