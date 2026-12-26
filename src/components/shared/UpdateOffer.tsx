import { desktopOS } from '@/lib/platform';
import { pendingWork } from '@/lib/usePendingWork';
import { noteIssue, noteUpdate, useDiagnostics } from '@/store/useDiagnostics';
import type { Update } from '@tauri-apps/plugin-updater';
import { useEffect, useRef, useState } from 'react';
import { ArrowUpCircle } from 'lucide-react';
import { isTauriRuntime } from '@/apis/kingdee/transport';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

export function UpdateOffer({
  version,
  notes,
  open,
  busy,
  status,
  error,
  onOpenChange,
  onConfirm,
}: {
  version: string;
  notes: string;
  open: boolean;
  busy: boolean;
  status: string;
  error: string;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>发现新版本 {version}</DialogTitle>
          <DialogDescription>
            {busy ? status : '确定后会下载并安装，然后重新打开应用。'}
          </DialogDescription>
        </DialogHeader>
        {notes ? (
          <p className="max-h-40 overflow-auto whitespace-pre-wrap text-sm text-foreground">
            {notes}
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        ) : null}
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => onOpenChange(false)}
          >
            取消
          </Button>
          <Button type="button" disabled={busy} onClick={onConfirm}>
            {busy ? status : '确定'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function UpdateButton() {
  const [attempt, retry] = useState(0);
  const [update, setUpdate] = useState<Update | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const installing = useRef(false);
  const [status, setStatus] = useState('正在下载…');
  const [error, setError] = useState('');
  const state = useDiagnostics((s) => s.check.state);
  // 当前签名更新清单只发布 NSIS。其他系统使用本平台的安装包更新。
  const desktop = isTauriRuntime() && desktopOS === 'windows';

  useEffect(() => {
    if (!desktop) return;
    let active = true;
    let resource: Update | null = null;
    const close = (value: Update | null) => {
      if (value) void value.close().catch(() => undefined);
    };
    noteUpdate('检查中');
    void (async () => {
      try {
        const { check } = await import('@tauri-apps/plugin-updater');
        if (!active) return;
        resource = await check({ timeout: 15000 });
        if (!active) {
          close(resource);
          return;
        }
        setUpdate(resource);
        noteUpdate(resource ? '有可用更新' : '已是最新版');
      } catch {
        if (active) {
          noteUpdate('检查失败');
          noteIssue('应用更新', '检查', '请检查网络和连接配置');
        }
      }
    })();
    return () => {
      active = false;
      close(resource);
    };
  }, [attempt, desktop]);

  if (!desktop) return null;
  const confirm = async () => {
    if (installing.current || !update) return;
    if (pendingWork()) {
      setError('请先处理未完成的工作，暂不能安装。' + pendingWork());
      return;
    }
    installing.current = true;
    setBusy(true);
    setError('');
    setStatus('正在下载…');
    try {
      const { relaunch } = await import('@tauri-apps/plugin-process');
      await update.downloadAndInstall((event) =>
        setStatus(event.event === 'Finished' ? '正在安装…' : '正在下载…'),
      );
      await relaunch();
    } catch {
      installing.current = false;
      setBusy(false);
      setError('更新没有完成，请检查网络、安装权限和签名后重试。');
      noteUpdate('安装失败');
      noteIssue('应用更新', '安装', '请重试或联系管理员');
    }
  };
  const label = update
    ? '有可用更新'
    : state === '检查中'
      ? '正在检查更新'
      : state + '，点击重新检查更新';
  return (
    <>
      <Button
        type="button"
        size="icon"
        variant="ghost"
        aria-label={label}
        title={update ? label + ' ' + update.version : label}
        disabled={state === '检查中' || busy}
        className={
          'relative h-9 w-9 ' +
          (update
            ? 'text-[var(--metric)]'
            : state === '检查失败'
              ? 'text-amber-600'
              : 'text-muted-foreground')
        }
        onClick={() => {
          if (update) {
            setError('');
            setOpen(true);
          } else retry((n) => n + 1);
        }}
      >
        <ArrowUpCircle size={18} />
        {(state === '检查失败' || update) && (
          <span className="absolute right-0 top-0 rounded-full bg-current p-1" />
        )}
      </Button>
      {update && (
        <UpdateOffer
          version={update.version}
          notes={update.body?.trim() ?? ''}
          open={open}
          busy={busy}
          status={status}
          error={error}
          onOpenChange={setOpen}
          onConfirm={() => void confirm()}
        />
      )}
    </>
  );
}
