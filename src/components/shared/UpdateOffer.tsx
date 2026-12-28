import { useState } from 'react';
import { ArrowUpCircle } from 'lucide-react';
import {
  updateHelp,
  useDesktopUpdate,
  type UpdateBundle,
  type UpdateStep,
} from '@/lib/useDesktopUpdate';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

const actions = {
  download: '下载并更新',
  install: '继续安装',
  restart: '立即重启',
};

export function UpdateOffer({
  version,
  notes,
  bundle,
  step,
  open,
  status,
  error,
  onOpenChange,
  onConfirm,
}: {
  version: string;
  notes: string;
  bundle: UpdateBundle;
  step: UpdateStep;
  open: boolean;
  status: string;
  error: string;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
}) {
  const busy = !!status;
  const installed = step === 'restart';
  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {installed ? '已安装新版本 ' : '发现新版本 '}
            {version}
          </DialogTitle>
          <DialogDescription>
            {installed
              ? '重新打开应用后，新版本才会生效。请先保存工作。'
              : (step === 'install'
                  ? '更新包已通过签名校验。'
                  : '请先保存工作。') + updateHelp[bundle]}
          </DialogDescription>
        </DialogHeader>
        {notes ? (
          <p className="max-h-40 overflow-auto whitespace-pre-wrap text-sm text-foreground">
            {notes}
          </p>
        ) : null}
        {busy && (
          <p role="status" className="text-sm">
            {status}
          </p>
        )}
        {error && (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => onOpenChange(false)}
          >
            稍后再说
          </Button>
          <Button type="button" disabled={busy} onClick={onConfirm}>
            {busy ? '更新中…' : actions[step]}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function UpdateButton() {
  const [open, setOpen] = useState(false);
  const {
    desktop,
    state,
    offer,
    status,
    error,
    step,
    confirm,
    resetError,
    recheck,
  } = useDesktopUpdate();
  if (!desktop || state === '需手动更新') return null;
  const label = offer
    ? step === 'restart'
      ? '已安装，待重启'
      : step === 'install'
        ? '继续安装更新'
        : '有可用更新'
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
        title={offer ? label + ' ' + offer.update.version : label}
        disabled={state === '检查中' || state === '安装程序已启动' || !!status}
        className={
          'relative h-9 w-9 ' +
          (offer
            ? 'text-[var(--metric)]'
            : state === '检查失败'
              ? 'text-amber-600'
              : 'text-muted-foreground')
        }
        onClick={() => {
          if (offer) {
            resetError();
            setOpen(true);
          } else recheck();
        }}
      >
        <ArrowUpCircle size={18} />
        {(state === '检查失败' || offer) && (
          <span className="absolute right-0 top-0 rounded-full bg-current p-1" />
        )}
      </Button>
      {offer && (
        <UpdateOffer
          version={offer.update.version}
          notes={offer.update.body?.trim() ?? ''}
          bundle={offer.bundle}
          step={step}
          open={open && state !== '安装程序已启动'}
          status={status}
          error={error}
          onOpenChange={setOpen}
          onConfirm={() => void confirm()}
        />
      )}
    </>
  );
}
