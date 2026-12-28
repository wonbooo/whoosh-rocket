import { useState, useEffect } from 'react';
import { normalizeServerUrl, useKingdeeStore } from '@/store/useKingdeeStore';
import { accountProtection } from '@/apis/kingdee/access';
import { ShieldCheck, Shield } from 'lucide-react';
import { useDecision } from '@/components/shared/useDecision';
import { changeErpAccess, useErpAccess } from '@/apis/kingdee/access';
import { Card, Notice } from './Common';
import { useAction } from './useAction';

export function ReadOnlyCard() {
  const server = useKingdeeStore((s) => normalizeServerUrl(s.serverUrl)),
    account = useKingdeeStore((s) => s.acctName);
  const [remember, record] = useState<boolean>(),
    [warning, warn] = useState('');
  useEffect(() => {
    let live = true;
    record(undefined);
    warn('');
    if (account && server)
      void accountProtection(server, account)
        .then((v) => {
          if (live) record(v);
        })
        .catch(() => {
          if (live) warn('无法读取此账套的默认保护设置');
        });
    return () => {
      live = false;
    };
  }, [server, account]);
  const { locked, busy, error } = useErpAccess();
  const action = useAction(),
    decision = useDecision();
  return (
    <Card
      title="金蝶只读保护"
      sub="开启后可查询、核对、导出和在本机预检，拦截保存、提交、审核、下推等金蝶写入。切换账号继续生效。可单独设置本机登录此账套时自动开启。"
    >
      {decision.dialog}
      <div className="wo-row">
        <button
          className="wo-btn"
          role="switch"
          aria-label="金蝶只读保护"
          aria-checked={locked}
          disabled={busy || !!action.busy || !!error}
          onClick={() =>
            action.run('切换', async () => {
              if (
                locked &&
                !(await decision.confirm(
                  '关闭后可按原流程执行金蝶写单操作。请先确认已完成只读核对。',
                  '关闭只读保护？',
                  '恢复原有权限',
                ))
              )
                return;
              await changeErpAccess(!locked);
            })
          }
        >
          {locked ? <ShieldCheck size={16} /> : <Shield size={16} />}
          {busy ? '正在核对…' : locked ? '已开启 · 仅查询' : '开启只读保护'}
        </button>
        <span className="wo-sub">
          {error
            ? '当前已暂停写入'
            : locked
              ? '本次运行中所有账号均受保护'
              : '未开启，金蝶原有权限和操作确认仍然生效'}
        </span>
        {error && (
          <button className="wo-btn" onClick={() => changeErpAccess()}>
            重新检查
          </button>
        )}
      </div>
      {server && account && (
        <label className="wo-row mt-3 text-sm">
          <input
            type="checkbox"
            checked={!!remember}
            disabled={remember == null || busy || !!action.busy}
            onChange={(e) => {
              const next = e.target.checked;
              void action.run(
                '默认只读',
                async () => {
                  if (next) {
                    await changeErpAccess(true);
                    if (!useErpAccess.getState().locked)
                      throw new Error('无法开启只读保护');
                  }
                  record(await accountProtection(server, account, next));
                },
                next
                  ? '已记住此账套的只读设置'
                  : '已取消默认开启，本次运行的保护状态不变',
              );
            }}
          />
          登录此账套时自动开启只读保护（本机所有账号）
        </label>
      )}
      <Notice>{error || action.error || warning}</Notice>
    </Card>
  );
}
