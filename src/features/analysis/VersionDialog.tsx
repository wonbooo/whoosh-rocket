import { useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { useDecision } from '@/components/shared/useDecision';
import { useKingdeeStore } from '@/store/useKingdeeStore';
import { useAction } from '../office/useAction';
import { Notice } from '../office/Common';
import {
  useAnalysisStore,
  afterWorkspaceWrite,
  readRevisions,
  replaceWorkspace,
} from './store';
import type { Dashboard } from './types';
import { boardExport } from './normalize';
import { history, versionBoard, compareBoards } from './versions';
export function VersionDialog({ dashboard }: { dashboard: Dashboard }) {
  const [list, put] = useState<ReturnType<typeof history>>(),
    [i, set] = useState(0);
  const decision = useDecision(),
    { busy, run, error } = useAction(),
    status = useAnalysisStore((s) => s.status);
  const old = list?.[i]?.board,
    now = boardExport(
      dashboard,
      useAnalysisStore((s) => s.datasets),
    );
  const online = useKingdeeStore((s) => !!s.sessionId);
  const changes = old ? compareBoards(old, now) : [];
  async function restore(copy: boolean) {
    if (!old) return;
    const current = useAnalysisStore.getState();
    if (
      !copy &&
      !(await decision.confirm(
        '将所选历史配置恢复为当前版本。恢复前的配置也会进入历史记录。',
        '回滚看板',
        '确定回滚',
      ))
    )
      return;
    if (current !== useAnalysisStore.getState())
      throw new Error('看板已变化，请重新查看历史');
    const restored = versionBoard(current, dashboard.id, old, copy);
    await replaceWorkspace(restored.state);
    put(undefined);
  }
  return (
    <>
      {decision.dialog}
      <Button
        variant="outline"
        size="sm"
        disabled={status === 'saving' || !online}
        title={online ? '查看保存前的版本' : '连接账号后可查看版本'}
        onClick={() =>
          run('读取', async () => {
            await afterWorkspaceWrite();
            const entries = readRevisions().filter(
              (r) => r.id === dashboard.id,
            );
            set(0);
            put(entries);
          })
        }
      >
        版本历史
      </Button>
      {!list && <Notice>{error}</Notice>}
      <Dialog
        open={!!list}
        onOpenChange={(v) => {
          if (!v) put(undefined);
        }}
      >
        <DialogContent className="max-h-[87vh] overflow-auto sm:max-w-3xl">
          <DialogTitle>版本历史 · {dashboard.name}</DialogTitle>
          <DialogDescription>
            每次成功保存时记录变更前的配置。每块看板最多 20
            版，整个工作区最多保留 128 版、4 MB，单版超过 2 MB
            时跳过。只恢复配置，业务数据按当前权限重新读取。
          </DialogDescription>
          {old ? (
            <>
              <select
                aria-label="历史版本"
                className="wo-field"
                value={i}
                onChange={(e) => set(+e.target.value)}
              >
                {list?.map((item, n) => (
                  <option key={n} value={n}>
                    {new Date(item.at).toLocaleString()} 保存前 ·{' '}
                    {item.board.name}
                  </option>
                ))}
              </select>
              <h3 className="wo-h2">从所选版本到当前版本</h3>
              {changes.length ? (
                <ul className="ml-5 list-disc text-sm">
                  {changes.map((v, n) => (
                    <li key={n}>{v}</li>
                  ))}
                </ul>
              ) : (
                <p className="wo-sub">主要配置相同</p>
              )}
              <details>
                <summary className="cursor-pointer text-sm">
                  查看完整配置对照
                </summary>
                <div className="wo-pair">
                  {[old, now].map((v, n) => (
                    <div key={n}>
                      <h4>{n ? '当前版本' : '所选版本'}</h4>
                      <pre className="max-h-72 overflow-auto rounded border p-2 text-xs">
                        {JSON.stringify(v, null, 2)}
                      </pre>
                    </div>
                  ))}
                </div>
              </details>
              <div className="wo-row">
                <button
                  className="wo-btn"
                  disabled={!!busy}
                  onClick={() =>
                    run(
                      '另存',
                      () => restore(true),
                      '已在我的看板中另存历史版本',
                    )
                  }
                >
                  另存为新看板
                </button>
                <button
                  className="wo-btn primary"
                  disabled={!!busy}
                  onClick={() =>
                    run('回滚', () => restore(false), '已回滚看板配置')
                  }
                >
                  回滚到此版本
                </button>
              </div>
            </>
          ) : (
            <p className="wo-empty">当前看板暂无更早的保存版本。</p>
          )}
          <Notice>{error}</Notice>
        </DialogContent>
      </Dialog>
    </>
  );
}
