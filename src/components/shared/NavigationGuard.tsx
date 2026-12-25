import { isTauriRuntime } from '@/apis/kingdee/transport';
import { useDecision } from './useDecision';
import { useEffect } from 'react';
import { useBlocker } from 'react-router-dom';
import { pendingWork, usePendingSummary } from '@/lib/usePendingWork';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';

export function NavigationGuard() {
  const summary = usePendingSummary();
  const { confirm, dialog } = useDecision();
  useEffect(() => {
    if (!isTauriRuntime()) return;
    let active = true;
    let asking = false;
    const stop = import('@tauri-apps/api/window')
      .then(({ getCurrentWindow }) =>
        getCurrentWindow().onCloseRequested(async (event) => {
          const pending = pendingWork();
          if (!active || !pending) return;
          if (asking) {
            event.preventDefault();
            return;
          }
          asking = true;
          try {
            if (
              !(await confirm(
                pending +
                  '。退出会丢失未保存的内容，未完成的写单请在下次启动后核实。',
                '确定退出应用？',
                '仍然退出',
              ))
            )
              event.preventDefault();
          } finally {
            asking = false;
          }
        }),
      )
      .catch(() => undefined);
    return () => {
      active = false;
      void stop.then((unlisten) => unlisten?.());
    };
  }, [confirm]);
  const blocked = useBlocker(
    ({ currentLocation, nextLocation }) =>
      !!summary &&
      summary !== '正在处理金蝶单据' &&
      (currentLocation.pathname !== nextLocation.pathname ||
        currentLocation.search !== nextLocation.search),
  );
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (pendingWork()) {
        event.preventDefault();
        event.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);
  return (
    <>
      {dialog}
      <Dialog
        open={blocked.state === 'blocked'}
        onOpenChange={(open) => {
          if (!open) blocked.reset?.();
        }}
      >
        <DialogContent>
          <DialogTitle>仍有未完成的工作</DialogTitle>
          <DialogDescription>
            {summary}
            。离开后临时内容可能丢失。已发送的金蝶操作仍会记录在原批次。
          </DialogDescription>
          <DialogFooter>
            <Button variant="outline" onClick={() => blocked.reset?.()}>
              留在此页
            </Button>
            <Button onClick={() => blocked.proceed?.()}>仍然离开</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
