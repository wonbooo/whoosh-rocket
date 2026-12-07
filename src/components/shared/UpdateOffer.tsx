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

interface AvailableUpdate {
  version: string;
  notes: string;
  install: (onStatus: (status: string) => void) => Promise<void>;
}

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
        {error ? <p className="text-sm text-red-600">{error}</p> : null}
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
  const updateRef = useRef<AvailableUpdate | null>(null);
  const [ready, setReady] = useState(false);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('正在下载…');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isTauriRuntime()) {
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const { check } = await import('@tauri-apps/plugin-updater');
        const { relaunch } = await import('@tauri-apps/plugin-process');
        const found = await check();
        if (!found || cancelled) {
          await found?.close();
          return;
        }
        updateRef.current = {
          version: found.version,
          notes: found.body?.trim() ?? '',
          install: async (onStatus) => {
            await found.downloadAndInstall((event) => {
              onStatus(event.event === 'Finished' ? '正在安装…' : '正在下载…');
            });
            await relaunch();
          },
        };
        setReady(true);
      } catch {
        updateRef.current = null;
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const update = updateRef.current;
  if (!ready || !update) {
    return null;
  }

  const confirm = () => {
    if (busy) {
      return;
    }
    setBusy(true);
    setError('');
    setStatus('正在下载…');
    void update.install(setStatus).catch((cause: unknown) => {
      setBusy(false);
      setError(cause instanceof Error ? cause.message : '更新没有完成。');
    });
  };

  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label="有可用更新"
        title={`有可用更新 ${update.version}`}
        className="h-9 w-9 text-[var(--metric)] hover:text-[var(--metric)]"
        onClick={() => setOpen(true)}
      >
        <ArrowUpCircle className="h-5 w-5" />
      </Button>
      <UpdateOffer
        version={update.version}
        notes={update.notes}
        open={open}
        busy={busy}
        status={status}
        error={error}
        onOpenChange={setOpen}
        onConfirm={confirm}
      />
    </>
  );
}
