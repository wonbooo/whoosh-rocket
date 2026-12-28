import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ShieldCheck } from 'lucide-react';
import { useDecision } from '@/components/shared/useDecision';
import { useKingdeeStore } from '@/store/useKingdeeStore';
import { Card, Table, Notice } from './Common';
import { useAction } from './useAction';
import {
  downloadPrivateBackup,
  preparePrivateRestore,
  restorePrivateBackup,
  type RestorePlan,
} from './fullBackup';
import { maxEncrypted } from './vault';
export default function PrivateBackups() {
  const [pass, secret] = useState(''),
    [again, repeat] = useState(''),
    [theme, include] = useState(false);
  const [plan, preview] = useState<RestorePlan>();
  const online = useKingdeeStore((s) => !!s.sessionId);
  const file = useRef<HTMLInputElement>(null),
    job = useAction(),
    ask = useDecision();
  const clear = () => {
    secret('');
    repeat('');
  };
  const exportAll = () =>
    job.run('加密', async () => {
      if (pass !== again) throw Error('两次口令不一致');
      clear();
      return downloadPrivateBackup(pass);
    });
  function read(f: File) {
    preview(undefined);
    include(false);
    void job.run('解密与核对', async () => {
      if (!f.size || f.size > maxEncrypted)
        throw Error('请选择有效的 .wrbackup 文件，最大 96 MB');
      clear();
      preview(
        await preparePrivateRestore(
          new Uint8Array(await f.arrayBuffer()),
          pass,
        ),
      );
    });
  }
  const restore = () =>
    job.run(
      '恢复',
      async () => {
        if (!plan) return false;
        if (
          !(await ask.confirm(
            '将覆盖本机看板、办公资料、草稿、供应资料和规则。现有批次会保留，恢复后新增的未完结回执需重新核对。不会向金蝶发送操作。建议先备份当前资料。',
            '确认恢复原账套的业务备份？',
            '恢复本机记录',
          ))
        )
          return false;
        await restorePrivateBackup(plan, theme);
        preview(undefined);
      },
      '本机业务备份已恢复，请到回执恢复中心核对',
    );
  const disabled = !online || !!job.busy;
  return (
    <Card
      title="加密业务备份"
      action={<ShieldCheck size={20} />}
      sub="包含分析与办公工作区、下单草稿与版本、预算、批次回执、供应与履约资料、附件、规则日志和自检基准。排除演练、登录凭据、团队密钥与缓存。"
    >
      {ask.dialog}
      <div className="wo-stack" data-private>
        <Notice>{job.error}</Notice>
        {!plan ? (
          <>
            <p className="wo-sub">
              仅可在原服务器、账套、组织和账号下恢复。使用独立口令，忘记后无法找回。恢复时只填第一栏。
            </p>
            <div className="wo-filter">
              <label className="wo-label">
                备份口令
                <input
                  className="wo-field"
                  type="password"
                  placeholder="至少 10 个字符"
                  maxLength={256}
                  autoComplete="new-password"
                  disabled={disabled}
                  value={pass}
                  onChange={(e) => secret(e.target.value)}
                />
              </label>
              <label className="wo-label">
                再次输入口令
                <input
                  className="wo-field"
                  type="password"
                  autoComplete="new-password"
                  disabled={disabled}
                  value={again}
                  onChange={(e) => repeat(e.target.value)}
                />
              </label>
              <button
                className="wo-btn primary"
                disabled={disabled || pass.trim().length < 10 || !again}
                onClick={exportAll}
              >
                加密备份全部业务
              </button>
              <button
                className="wo-btn"
                disabled={disabled || pass.trim().length < 10}
                onClick={() => file.current?.click()}
              >
                选择备份并预览
              </button>
              <input
                ref={file}
                type="file"
                hidden
                accept=".wrbackup"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) read(f);
                }}
              />
            </div>
            {job.busy && (
              <Notice tone="info">正在{job.busy}，请等待完成。</Notice>
            )}
            {!online && (
              <Notice tone="info">
                连接账套后，可备份和恢复对应账号的本机记录。
              </Notice>
            )}
          </>
        ) : (
          <>
            <b>即将恢复 {new Date(plan.at).toLocaleString()} 的备份</b>
            <p>
              保留本机 {plan.receipt.kept} 个批次 · 新增 {plan.receipt.added}{' '}
              个批次 · {plan.receipt.review} 组需核实
            </p>
            {plan.receipt.conflicts.length > 0 && (
              <Notice>
                发现回执历史冲突，不能覆盖。请核对这些批次{' '}
                {plan.receipt.conflicts.join('、')}
              </Notice>
            )}
            <Table
              columns={['覆盖内容', '本机', '恢复后']}
              items={plan.items}
              size={20}
              render={(v) => [v.name, v.before, v.after]}
            />
            <label>
              <input
                type="checkbox"
                checked={theme}
                onChange={(e) => include(e.target.checked)}
              />{' '}
              一并恢复外观
            </label>
            <div className="wo-row">
              <button
                className="wo-btn"
                disabled={disabled}
                onClick={() => preview(undefined)}
              >
                取消预览
              </button>
              <button
                className="wo-btn danger"
                disabled={disabled || !!plan.receipt.conflicts.length}
                onClick={restore}
              >
                核对后恢复
              </button>
            </div>
          </>
        )}
        <Link className="wo-btn sm" to="/work/recovery">
          回执恢复中心
        </Link>
      </div>
    </Card>
  );
}
