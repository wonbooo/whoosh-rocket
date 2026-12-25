import { useCallback, useEffect, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { Button } from '@/components/ui/button';
import { isTauriRuntime } from '@/apis/kingdee/transport';
import { noteIssue } from '@/store/useDiagnostics';
import { useDecision } from '@/components/shared/useDecision';

interface Preferences {
  pets: boolean;
  market: boolean;
  pauseHidden: boolean;
  petAi: boolean;
}
interface DesktopStatus {
  settings: Preferences;
  mode: { pets: boolean; market: boolean; visible: number };
  aiRunning: boolean;
  petReady: boolean;
  control: boolean;
}
type Action = 'show' | 'hide' | 'stop-ai' | 'prepare';
export function Components() {
  const desktop = isTauriRuntime();
  const [data, setData] = useState<DesktopStatus>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const epoch = useRef(0);
  const decision = useDecision();
  const read = useCallback(async (signal?: AbortSignal) => {
    if (pending.current) return;
    const id = ++epoch.current;
    try {
      const current = await invoke<DesktopStatus>('desktop_get');
      if (!signal?.aborted && id === epoch.current) setData(current);
    } catch {
      if (!signal?.aborted && id === epoch.current)
        setError('组件状态读取失败，请重新检查。');
    }
  }, []);
  useEffect(() => {
    if (!desktop) return;
    const controller = new AbortController();
    const onFocus = () => {
      void read(controller.signal);
    };
    const stop = listen('desktop-mode', onFocus).catch(() => undefined);
    window.addEventListener('focus', onFocus);
    void read(controller.signal);
    return () => {
      controller.abort();
      window.removeEventListener('focus', onFocus);
      void stop.then((fn) => fn?.());
    };
  }, [read, desktop]);
  if (!desktop)
    return (
      <section className="rounded-xl border p-5 text-sm">
        可选组件仅在桌面应用中提供。
      </section>
    );
  async function run(action: Action | Preferences) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    epoch.current++;
    setError('');
    try {
      const result =
        typeof action === 'string'
          ? await invoke<DesktopStatus>('desktop_action', { action })
          : await invoke<DesktopStatus>('desktop_set', { settings: action });
      setData(result);
    } catch (e) {
      noteIssue('可选组件', '初始化', '请重试或联系管理员');
      setError(typeof e === 'string' ? e : '操作失败，请重新检查。');
    } finally {
      pending.current = false;
      setBusy(false);
      void read();
    }
  }
  const settings = data?.settings;
  async function toggle(key: keyof Preferences) {
    if (!settings) return;
    const next = { ...settings, [key]: !settings[key] };
    if (
      key === 'petAi' &&
      next.petAi &&
      !(await decision.confirm(
        '桌宠对话和已开启的 AI 碎碎念可将聊天、待办和已允许共享的上下文发送至桌宠设置里的模型服务。请核对提供方。本开关与供应商 AI 授权独立。',
        '启用桌宠 AI',
        '启用',
      ))
    )
      return;
    if (
      key === 'pets' &&
      !next.pets &&
      !(await decision.confirm(
        '会关闭宠物、聊天和设置窗口，停止行情和本机控制。窗口中未保存的输入会丢失。',
        '停用桌宠',
        '停用',
      ))
    )
      return;
    await run(next);
  }
  const choices = [
    ['pets', '启用桌宠'],
    ['market', '启用行情与提醒'],
    ['pauseHidden', '隐藏全部宠物时暂停行情'],
    ['petAi', '启用桌宠 AI'],
  ] as const;
  return (
    <section className="space-y-4 rounded-xl border p-5">
      {decision.dialog}
      <div className="flex flex-wrap justify-between gap-2">
        <h2 className="font-semibold">
          可选组件 ·{' '}
          {settings ? (settings.pets ? '桌宠已启用' : '仅办公') : '检查中'}
        </h2>
        <button
          className="text-xs underline"
          disabled={busy}
          onClick={() => {
            setError('');
            void read();
          }}
        >
          重新检查
        </button>
      </div>
      <p className="text-sm text-muted-foreground">
        按本机保存，重启后生效状态不变。启用桌宠可能按桌宠设置查询天气等外部服务。模型服务由已授权的功能按需启动，不影响金蝶连接。
      </p>
      {data && settings && (
        <>
          <fieldset disabled={busy} className="grid gap-3 sm:grid-cols-2">
            {choices.map(([key, label]) => (
              <label key={key} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={
                    key === 'pets'
                      ? settings.pets
                      : settings.pets && settings[key]
                  }
                  disabled={
                    (key !== 'pets' && !settings.pets) ||
                    (key === 'pauseHidden' && !settings.market)
                  }
                  onChange={() => void toggle(key)}
                />
                {label}
              </label>
            ))}
          </fieldset>
          <p className="text-xs leading-6 text-muted-foreground" role="status">
            宠物素材{data.petReady ? '已就绪' : '待准备'} · {data.mode.visible}{' '}
            个宠物可见 · 行情
            {data.mode.market
              ? '已启用'
              : settings.pets && settings.market
                ? '已暂停'
                : '已停用'}{' '}
            · 本机控制{data.control ? '已启用' : '已关闭'} · 模型服务
            {data.aiRunning ? '运行中' : '未运行'}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => void run('prepare')}
            >
              下载或导入离线组件
            </Button>
            {settings.pets && (
              <>
                <Button
                  disabled={busy}
                  variant="outline"
                  onClick={() => void run('show')}
                >
                  显示宠物窗口
                </Button>
                <Button
                  disabled={busy}
                  variant="outline"
                  onClick={() => void run('hide')}
                >
                  隐藏所有助手窗口
                </Button>
              </>
            )}
            {data.aiRunning && (
              <Button
                variant="outline"
                disabled={busy}
                onClick={async () => {
                  if (
                    await decision.confirm(
                      '进行中的 AI 请求将中断。下次使用已授权的模型功能时会再次启动。',
                      '停止本机模型服务',
                      '停止',
                    )
                  )
                    await run('stop-ai');
                }}
              >
                停止本机模型服务
              </Button>
            )}
          </div>
        </>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </section>
  );
}
