import { createRoot } from 'react-dom/client';
import '@fontsource/zcool-qingke-huangyou/400.css';
import './index.css';
import { App } from './App';
import { HistoryApp } from './history/HistoryApp';
import { SettingsApp } from './settings/SettingsApp';
import { SetupApp } from './setup/SetupApp';
import { registerVoiceProviders } from './voice/register';

const root = document.getElementById('root');
if (!root) throw new Error('missing #root');

registerVoiceProviders();

const isTauri = '__TAURI_INTERNALS__' in window;
const queryView = new URLSearchParams(window.location.search).get('view');

async function boot(): Promise<void> {
  let view = queryView;
  if (!view && isTauri) {
    try {
      // 设置/记录窗口由 Rust 动态创建，用窗口 label 决定渲染哪一页。
      const { getCurrentWindow } = await import('@tauri-apps/api/window');
      view = getCurrentWindow().label;
    } catch {
      view = 'pet';
    }
  }
  createRoot(root!).render(
    view === 'settings' ? (
      <SettingsApp />
    ) : view === 'history' ? (
      <HistoryApp />
    ) : view === 'setup' ? (
      <SetupApp />
    ) : (
      <App windowLabel={view ?? 'pet'} />
    ),
  );
}

void boot();
