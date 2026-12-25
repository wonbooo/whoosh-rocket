import { useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { usePendingWork } from '@/lib/usePendingWork';
import { useKingdeeStore } from '@/store/useKingdeeStore';
import { loadWorkspace, useAnalysisStore } from './store';

export function WorkspaceStatus() {
  const connected = useKingdeeStore((s) => !!s.sessionId);
  const status = useAnalysisStore((s) => s.status);
  const failure = useAnalysisStore((s) => s.failure);
  const draft = useAnalysisStore((s) => !!s.draft);
  const restore = useAnalysisStore((s) => s.canRestore);
  const [confirm, setConfirm] = useState<'restore' | 'reload' | null>(null);
  usePendingWork(
    '看板修改',
    draft || status === 'failed' || status === 'saving',
  );
  return (
    <div
      className="mb-3 flex flex-wrap items-center gap-3 text-xs"
      aria-live="polite"
    >
      {!connected ? (
        <p>
          离线体验 ·
          只可试用公共模板和临时配置。连接金蝶后加载该账号的看板，离线改动不会写入账套。
        </p>
      ) : status === 'loading' ? (
        <p>正在加载本机看板…</p>
      ) : status === 'saving' ? (
        <p>正在保存到本机…</p>
      ) : status === 'failed' || status === 'damaged' ? (
        <>
          <p role="alert" className="text-destructive">
            {status === 'failed'
              ? '本次修改未保存'
              : '未能读取看板，已保护原数据'}{' '}
            · {failure}
          </p>
          <button
            className="underline"
            onClick={() => useAnalysisStore.getState().retry()}
          >
            重试
          </button>
          {status === 'failed' ? (
            <button className="underline" onClick={() => setConfirm('reload')}>
              放弃修改并重新加载
            </button>
          ) : null}
        </>
      ) : draft ? (
        <p>布局编辑中 · 修改尚未保存</p>
      ) : status === 'saved' ? (
        <p>已保存到当前账号的本机看板</p>
      ) : (
        <p>当前账号的本机看板</p>
      )}
      {restore && !draft && status !== 'saving' ? (
        <button
          className="ml-auto underline"
          onClick={() => setConfirm('restore')}
        >
          恢复上一版
        </button>
      ) : null}
      <Dialog
        open={!!confirm}
        onOpenChange={(open) => {
          if (!open) setConfirm(null);
        }}
      >
        <DialogContent>
          <DialogTitle>
            {confirm === 'restore'
              ? '恢复上一版看板配置？'
              : '放弃未保存的改动？'}
          </DialogTitle>
          <DialogDescription>
            操作会替换当前账号的全部看板、数据集和个人模板，不会更改金蝶数据。
          </DialogDescription>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setConfirm(null)}>
              取消
            </Button>
            <Button
              onClick={() => {
                if (confirm === 'restore')
                  useAnalysisStore.getState().restore();
                else loadWorkspace();
                setConfirm(null);
              }}
            >
              确认
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
