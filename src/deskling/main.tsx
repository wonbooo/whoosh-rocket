import { createRoot } from 'react-dom/client';
import '@fontsource/zcool-qingke-huangyou/400.css';
import './index.css';

const element = document.getElementById('root');
if (!element) throw new Error('missing #root');
const root = createRoot(element);

async function boot() {
  // 桌面端只按宿主标签启动。查询参数仅用于浏览器开发预览。
  const view =
    '__TAURI_INTERNALS__' in window
      ? (await import('@tauri-apps/api/window')).getCurrentWindow().label
      : new URLSearchParams(location.search).get('view') || 'pet';
  if (view === 'history') {
    const { HistoryApp } = await import('./history/HistoryApp');
    return root.render(<HistoryApp />);
  }
  if (view === 'setup') {
    const { SetupApp } = await import('./setup/SetupApp');
    return root.render(<SetupApp />);
  }
  const { registerVoiceProviders } = await import('./voice/register');
  registerVoiceProviders();
  if (view === 'settings') {
    const { SettingsApp } = await import('./settings/SettingsApp');
    return root.render(<SettingsApp />);
  }
  if (!['pet', 'pet-2', 'pet-3'].includes(view))
    throw new Error('unknown label');
  const { App } = await import('./App');
  root.render(<App windowLabel={view} />);
}

void boot().catch(() => {
  root.render(
    <div className="bg-white p-4 text-black" role="alert">
      无法加载桌面组件。
      <button className="underline" onClick={() => location.reload()}>
        重新加载
      </button>
    </div>,
  );
});
