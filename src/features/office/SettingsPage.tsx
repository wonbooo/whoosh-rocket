import { closeHelp } from '@/lib/platform';
import { isTauriRuntime } from '@/apis/kingdee/transport';
import { ReadOnlyCard } from './ReadOnlyCard';
import { useState, useRef } from 'react';
import { Link } from 'react-router-dom';
import {
  Cloud,
  Download,
  Upload,
  Palette,
  Bell,
  FolderLock,
} from 'lucide-react';
import { useDecision } from '@/components/shared/useDecision';
import { useKingdeeStore } from '@/store/useKingdeeStore';
import { styleFor } from '@/theme/gallery';
import { useAppearance } from '@/theme/appearance';
import { useAiConsent } from '../supplier/useAiConsent';
import { useAction } from './useAction';
import { Card, Notice, Page, Table } from './Common';
import { updateOffice, useOffice, emptyOffice } from './book';
import { ShareButton } from './ShareButton';
import {
  downloadBackup,
  prepareRestore,
  applyRestore,
  totals,
  type Preview,
} from './backup';

import PrivateBackups from './PrivateBackups';
function Backups() {
  const [pending, stage] = useState<Preview>(),
    [theme, include] = useState(true);
  const online = useKingdeeStore((s) => !!s.sessionId);
  const file = useRef<HTMLInputElement>(null);
  const { run, busy, error } = useAction(),
    decision = useDecision();
  const labels = [
    '个人看板',
    '数据集',
    '已存模板',
    '跟单与待办',
    '报告摘要',
    '常用问法',
    '字段映射',
    '安全库存',
  ];
  const old = pending?.current,
    after = pending?.data.records;
  const current = old ? totals(old.workspace.value, old.office.value) : [];
  const next = after ? totals(after.workspace, after.office) : [];
  const restore = () =>
    run('恢复', async () => {
      if (!pending) return;
      const items = [
        after ? '当前账号的看板、模板、跟单、待办、报告和办公设置' : '',
        theme ? '本机所有账号共用的外观' : '',
      ].filter(Boolean);
      if (
        !(await decision.confirm(
          '将替换' + items.join('与') + '。建议先下载当前备份。确认继续？',
          '确认恢复',
          '覆盖并恢复',
        ))
      )
        return;
      await applyRestore(pending, theme);
      stage(undefined);
      setNotice('已恢复所选配置');
    });
  const [notice, setNotice] = useState('');
  return (
    <Card
      title="备份与恢复"
      sub="工作区备份限原服务器、账套、组织和用户恢复。外观备份可以跨账号使用。"
    >
      {decision.dialog}
      <div className="wo-stack">
        <p className="wo-sub">
          工作区包括当前看板、数据集定义、个人模板、导航、提醒与字段配置、跟单、待办、报告摘要、常用问法和外观。文件为明文，可能含单号、价格和备注，请妥善保管。
        </p>
        <div className="wo-row">
          <button
            className="wo-btn primary"
            disabled={!online || !!busy}
            onClick={() => run('备份', () => downloadBackup(true))}
          >
            <Download size={15} />
            备份工作区
          </button>
          <button
            className="wo-btn"
            disabled={!!busy}
            onClick={() => run('外观', () => downloadBackup(false))}
          >
            仅导出外观
          </button>
          <input
            hidden
            type="file"
            aria-label="备份文件"
            accept=".json,application/json"
            ref={file}
            onChange={(e) => {
              const selected = e.target.files?.[0];
              e.target.value = '';
              if (selected)
                void run('读取', async () => {
                  stage(undefined);
                  setNotice('');
                  const p = await prepareRestore(selected);
                  stage(p);
                  include(true);
                });
            }}
          />
          <button
            disabled={!!busy}
            className="wo-btn"
            onClick={() => file.current?.click()}
          >
            <Upload size={15} />
            选择备份并预览
          </button>
        </div>
        <div className="wo-row wo-sub">
          <FolderLock size={14} />
          排除登录凭据、授权、机器人密钥、模型授权、业务源表、下单批次、原始
          Excel 和看板历史版本。恢复时保留本机通知、自动扫描及定时报告开关。
        </div>
        <Notice>{error}</Notice>
        <Notice tone="ok">{notice}</Notice>
        {pending && (
          <div className="wo-hr wo-stack">
            <h2>
              恢复预览 · {after ? '工作区' : '外观'} ·{' '}
              {new Date(pending.data.at).toLocaleString()}
            </h2>
            {after && (
              <Table
                columns={['记录', '当前', '备份']}
                items={labels}
                render={(v, i) => [v, current[i], next[i]]}
              />
            )}
            <label className="wo-row text-sm">
              <input
                type="checkbox"
                disabled={!after || !!busy}
                checked={theme}
                onChange={(e) => include(e.target.checked)}
              />
              同时应用本机外观 · {styleFor(pending.data.appearance.id).name}
            </label>
            <div className="wo-row">
              <button
                className="wo-btn danger"
                disabled={!!busy}
                onClick={restore}
              >
                恢复所选内容
              </button>
              <button
                className="wo-btn"
                disabled={!!busy}
                onClick={() => stage(undefined)}
              >
                取消
              </button>
            </div>
          </div>
        )}
      </div>
    </Card>
  );
}
function AiChoice({
  title,
  purpose,
}: {
  title: string;
  purpose: Parameters<typeof useAiConsent>[0];
}) {
  const c = useAiConsent(purpose);
  return (
    <div>
      <div className="wo-row spread">
        <span>{title}</span>
        <button
          className="wo-btn sm"
          disabled={!c.active}
          onClick={() => void c.set(false)}
        >
          {c.active ? '停用服务' : '未启用'}
        </button>
      </div>
      {c.active && <p className="wo-sub break-all">{c.destination}</p>}
      <Notice>{c.error}</Notice>
    </div>
  );
}
export default function SettingsPage() {
  const { book, busy } = useOffice(),
    theme = useAppearance((s) => s.scene.name);
  const decision = useDecision();
  const { run, error } = useAction();
  return (
    <Page
      title="系统设置"
      sub="工作区按当前连接保存，外观在本机共用。"
      action={
        <button
          className="wo-btn"
          onClick={() =>
            window.dispatchEvent(new Event('whoosh-connection-settings'))
          }
        >
          <Cloud size={15} />
          连接与授权
        </button>
      }
    >
      {decision.dialog}
      <div className="wo-pair">
        <Card
          title="外观、导航与提醒"
          sub={
            '当前外观 · ' +
            theme +
            '，已固定 ' +
            book.pinned.length +
            ' 项，隐藏 ' +
            book.hidden.length +
            ' 项。'
          }
        >
          <div className="wo-row">
            <Link to="/work/appearance" className="wo-btn">
              <Palette size={15} />
              主题库
            </Link>
            <Link to="/work/alerts" className="wo-btn">
              <Bell size={15} />
              规则与通知
            </Link>
            <button
              className="wo-btn"
              disabled={busy}
              onClick={() =>
                run('重置导航', async () => {
                  if (
                    await decision.confirm('取消导航固定和隐藏，恢复默认入口？')
                  )
                    await updateOffice((d) => {
                      d.pinned = emptyOffice().pinned;
                      d.hidden = [];
                    });
                })
              }
            >
              重置导航
            </button>
          </div>
          <Notice>{error}</Notice>
        </Card>
        <Card
          title="群机器人"
          sub="企业微信、钉钉、飞书。每次核对一个收件群，支持从跟进、预警和报告中带入正文。"
        >
          <ShareButton title="撰写消息" />
        </Card>
      </div>
      {isTauriRuntime() && <Card title="最小化与退出" sub={closeHelp} />}
      <ReadOnlyCard />
      <div className="wo-row">
        <Link className="wo-btn" to="/work/compatibility">
          账套自检与查询性能
        </Link>
        <Link className="wo-btn" to="/work/downloads">
          导出记录
        </Link>
      </div>
      <PrivateBackups />
      <Backups />
      <Card
        title="模型服务授权"
        sub="在对应功能中查看服务地址并按需启用，此处可分别停用。关闭后仍可使用本机问数及统计。"
      >
        <div className="wo-grid">
          <AiChoice title="问数与报表" purpose="office" />
          <AiChoice title="看板字段" purpose="analysis-fields" />
          <AiChoice title="供应商评价" purpose="supplier" />
        </div>
      </Card>
    </Page>
  );
}
