import { shortcuts } from '@/lib/platform';
import { Power } from 'lucide-react';
import { useEffect } from 'react';
import { isTauriRuntime } from '@/apis/kingdee/transport';
import { pendingWork } from '@/lib/usePendingWork';
import { toast } from '@/hooks/use-toast';
import { useDiagnostics } from '@/store/useDiagnostics';
import { Button } from '@/components/ui/button';
import { useDecision } from './useDecision';

const eventName = 'whoosh-exit-requested';

export function ExitButton() {
  if (!isTauriRuntime()) return null;
  return (
    <Button
      variant="ghost"
      type="button"
      size="icon"
      title={'彻底退出。点击窗口关闭按钮会最小化到' + shortcuts.minimize}
      aria-label="彻底退出"
      className="h-9 w-9 text-zinc-500 hover:text-red-600 dark:hover:text-red-300"
      onClick={() => window.dispatchEvent(new Event(eventName))}
    >
      <Power className="h-4 w-4" />
    </Button>
  );
}

/** 仅响应明确退出。系统的关窗请求由桌面宿主直接最小化，授权页也可从托盘退出。 */
export function ExitGuard() {
  const { confirm, dialog } = useDecision();
  useEffect(() => {
    if (!isTauriRuntime()) return;
    let active = true;
    let asking = false;
    const ask = async () => {
      if (!active || asking) return;
      if (useDiagnostics.getState().check.state === '正在安装') {
        toast({ title: '正在安装更新，请等待安装完成后再退出' });
        return;
      }
      asking = true;
      try {
        const pending = pendingWork();
        const allow = await confirm(
          pending
            ? pending +
                '。退出会丢失未保存的内容，未完成的写单请在下次启动后核实。'
            : '退出后桌宠、提醒和定时报告将停止运行。想继续接收提醒，请使用关闭按钮最小化到' +
                shortcuts.minimize +
                '。',
          '确定退出咻咻小火箭？',
          pending ? '仍然退出' : '彻底退出',
        );
        if (!active || !allow) return;
        const { getCurrentWindow } = await import('@tauri-apps/api/window');
        if (!active) return;
        if (
          useDiagnostics.getState().check.state === '正在安装' ||
          pendingWork() !== pending
        ) {
          toast({ title: '未完成的工作有变化，请确认后重新退出' });
          return;
        }
        await getCurrentWindow().destroy();
      } catch {
        toast({ title: '退出未完成，请稍后重试', variant: 'destructive' });
      } finally {
        asking = false;
      }
    };
    window.addEventListener(eventName, ask);
    const stop = import('@tauri-apps/api/window')
      .then(({ getCurrentWindow }) =>
        active ? getCurrentWindow().listen(eventName, ask) : undefined,
      )
      .catch(() => undefined);
    return () => {
      active = false;
      window.removeEventListener(eventName, ask);
      void stop.then((unlisten) => unlisten?.());
    };
  }, [confirm]);
  return dialog;
}
