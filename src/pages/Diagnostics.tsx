import { useState } from 'react';
import { version } from '../../package.json';
import { isTauriRuntime } from '@/apis/kingdee/transport';
import { useDecision } from '@/components/shared/useDecision';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { useLicense } from '@/features/license/LicenseContext';
import { Components } from '@/features/diagnostics/Components';
import {
  migrateLegacy,
  type LegacySource,
} from '@/features/diagnostics/migrate';
import { registerPendingWork } from '@/lib/usePendingWork';
import {
  useDiagnostics,
  exportDiagnostics,
  localTime,
} from '@/store/useDiagnostics';
import { useKingdeeStore } from '@/store/useKingdeeStore';

function Support() {
  const state = useKingdeeStore();
  const license = useLicense();
  const { issues, check, lastQuery } = useDiagnostics();
  const connected = Boolean(state.sessionId);
  const [preview, setPreview] = useState('');
  const [message, setMessage] = useState('');
  const [copy, setCopy] = useState('');
  const [moving, setMoving] = useState(false);
  const decision = useDecision();
  async function migrate(base: LegacySource) {
    const name = base === 'analysis' ? '看板和模板' : '售后月表';
    if (
      !(await decision.confirm(
        '旧版' +
          name +
          '没有账号记录。请仅在确认全部属于以下身份时继续。\n' +
          state.serverUrl +
          ' · ' +
          state.acctName +
          ' · ' +
          (state.orgName || state.orgId || '组织未返回') +
          ' · ' +
          state.username +
          '\n迁移后其他账号将无法再导入这份旧数据。保留原始记录，当前账号已有数据不会覆盖。',
        '确认旧数据归属',
        '确认迁移',
      ))
    )
      return;
    const done = registerPendingWork('正在迁移旧数据');
    setMoving(true);
    try {
      setMessage(await migrateLegacy(base, state.generation));
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : '读取旧记录失败，请检查权限和格式',
      );
    } finally {
      setMoving(false);
      done();
    }
  }
  const rows = [
    ['应用版本', version],
    [
      '更新检查',
      isTauriRuntime()
        ? check.state + ' · ' + localTime(check.at)
        : '仅桌面应用支持更新',
    ],
    [
      '授权',
      license?.status.valid
        ? '有效 · ' + (license.status.expiresAt || '无到期日期')
        : isTauriRuntime()
          ? '未确认'
          : '浏览器开发模式',
    ],
    ['金蝶连接', connected ? '已连接' : '未连接'],
    [
      '当前身份 · 不复制',
      connected
        ? [
            state.serverUrl,
            state.acctName,
            state.orgName || state.orgId || '组织未返回',
            state.userName || state.username,
          ].join(' · ')
        : '暂无',
    ],
    ['上次成功查询', localTime(lastQuery)],
  ];
  return (
    <>
      <section className="space-y-4 rounded-xl border p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-semibold">连接与版本</h2>
          <Button
            variant="outline"
            onClick={() => {
              setPreview(
                exportDiagnostics(version, !!license?.status.valid, connected),
              );
              setCopy('');
            }}
          >
            预览脱敏诊断
          </Button>
        </div>
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          {rows.map(([label, value]) => (
            <div key={label}>
              <dt className="text-xs text-muted-foreground">{label}</dt>
              <dd className="mt-1 break-all">{value}</dd>
            </div>
          ))}
        </dl>
        {isTauriRuntime() && (
          <p className="text-xs text-muted-foreground">
            {check.state === '需手动更新'
              ? '当前程序无法原位更新。请从项目的 GitHub Releases 下载适合本机的完整安装包。'
              : '启动时会自动检查更新。点击顶部向上箭头可重新检查或查看新版。安装前请保存草稿并等待写单完成。'}
          </p>
        )}
      </section>
      <section className="space-y-3 rounded-xl border p-5">
        <h2 className="font-semibold">迁移旧版数据</h2>
        <p className="text-sm text-muted-foreground">
          仅适用于过去没有区分账号的本机数据。请先登录正确的账套并确认旧数据归属，组织未确认或目标已有数据时会停止。
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            disabled={!connected || !state.orgId || moving}
            onClick={() => void migrate('analysis')}
          >
            迁移看板和模板
          </Button>
          <Button
            variant="outline"
            disabled={!connected || !state.orgId || moving}
            onClick={() => void migrate('supplier-aftersale')}
          >
            迁移售后月表
          </Button>
        </div>
        <p role="status" className="text-sm">
          {moving ? '迁移中…' : message}
        </p>
      </section>
      <section className="space-y-3 rounded-xl border p-5">
        <h2 data-guide="diagnostic-errors" className="font-semibold">
          近期错误
        </h2>
        <p className="text-xs text-muted-foreground">
          仅保留本次连接最近 40 条分类记录。切换身份或关闭应用后清空。
        </p>
        {issues.length ? (
          issues.map((row) => (
            <div
              key={row.trace}
              className="flex flex-wrap gap-3 border-t pt-3 text-sm"
            >
              <span>{localTime(row.time)}</span>
              <strong>
                {row.operation} · {row.step}
              </strong>
              <span>{row.reason}</span>
              <code className="ml-auto text-muted-foreground">{row.trace}</code>
            </div>
          ))
        ) : (
          <p className="text-sm">暂无记录</p>
        )}
      </section>
      {decision.dialog}
      <Dialog
        open={!!preview}
        onOpenChange={(open) => {
          if (!open) setPreview('');
        }}
      >
        <DialogContent>
          <DialogTitle>脱敏诊断预览</DialogTitle>
          <DialogDescription>
            只复制下方内容，不含账套、用户、服务器地址、授权码或表单明细。
          </DialogDescription>
          <textarea
            readOnly
            className="h-64 w-full rounded border bg-transparent p-2 font-mono text-xs"
            value={preview}
            aria-label="脱敏诊断内容"
          />
          <p role="status">{copy}</p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPreview('')}>
              关闭
            </Button>
            <Button
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(preview);
                  setCopy('已复制');
                } catch {
                  setCopy('剪贴板不可用，请手工选择文字复制');
                }
              }}
            >
              复制诊断
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

export default function Diagnostics() {
  const generation = useKingdeeStore((s) => s.generation);
  return (
    <div className="mx-auto max-w-4xl space-y-5 p-5 xl:p-8">
      <h1 className="text-2xl font-semibold">本机诊断</h1>
      <Support key={generation} />
      <Components />
    </div>
  );
}
