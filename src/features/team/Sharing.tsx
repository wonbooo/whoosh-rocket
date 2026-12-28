import { useState, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { z } from 'zod';
import { useDecision } from '@/components/shared/useDecision';
import { useKingdeeStore } from '@/store/useKingdeeStore';
import { tableName } from './sharedNames';
import { useOffice, updateOffice } from '../office/book';
import { Card, Notice, Table } from '../office/Common';
import {
  useAnalysisStore,
  afterWorkspaceWrite,
  workspaceSnapshot,
} from '../analysis/store';
import { boardExport, readBoardExport } from '../analysis/normalize';
import { instantiateImportedBoard } from '../analysis/templates';
import { validateLab } from '../management/lab';
import { useJob } from '../management/useJob';
import { manages, sendTeam, type Team, type Board } from './client';
const shared = z.object({
  title: z.string().min(1).max(256),
  body: z.object({ kind: z.enum(['lab', 'dashboard']), config: z.unknown() }),
});
export default function Sharing({
  d,
  sync,
}: {
  d: Team;
  sync: () => Promise<void>;
}) {
  const templates = useOffice((s) => s.book.labTemplates);
  const dashboards = useAnalysisStore((s) => s.dashboards);
  const datasets = useAnalysisStore((s) => s.datasets);
  const online = useKingdeeStore((s) => !!s.sessionId);
  const decision = useDecision(),
    job = useJob();
  const [selection, select] = useState(''),
    [id, update] = useState('');
  const [link, ready] = useState<{ path: string; name: string }>();
  const prev = d.boards.find((v) => v.id === id);
  const choices = useMemo(
    () => [
      ...(templates ?? []).map((t) => ({
        key: 'lab:' + t.name,
        label: '图表 · ' + t.name,
        name: t.name,
        content: () => ({
          kind: 'lab',
          config: {
            ...validateLab(t.config),
            filters: {},
            query: '',
            category: '',
            exact: '',
          },
        }),
      })),
      ...dashboards.map((b) => ({
        key: 'dashboard:' + b.id,
        label: '看板 · ' + b.name,
        name: b.name,
        content: () => ({
          kind: 'dashboard',
          config: boardExport(b, datasets),
        }),
      })),
    ],
    [templates, dashboards, datasets],
  );
  const chosen = choices.find((v) => v.key === selection);
  const result = useMemo(() => {
    try {
      return { body: chosen?.content() };
    } catch {
      return { error: '配置无效或版本不兼容，请检查本机模板后再分享。' };
    }
  }, [chosen]);
  const body = result.body;
  const preview = JSON.stringify(body, null, 2);
  function publish() {
    return job.start(
      '分享',
      async (_, __, guard) => {
        if (!chosen || !body) return false;
        if (body.kind === 'dashboard') {
          const board = readBoardExport(JSON.stringify(body.config));
          if (board.insight?.scope === 'all')
            throw new Error('请先将看板范围设为当前组织');
        }
        const title = chosen.name.trim();
        if (
          !(await decision.confirm(
            '配置中可能含自定义标题和筛选值。确认已检查下方的共享内容，允许团队成员读取并保存配置副本。',
            prev
              ? '替换「' + prev.title + '」v' + prev.version + ' ？'
              : '分享「' + title + '」至 ' + d.me.team + ' ？',
            '确认分享',
          ))
        )
          return false;
        guard();
        await sendTeam('board', {
          version: prev?.version ?? 0,
          id: prev?.id ?? crypto.randomUUID(),
          body,
          title,
        });
        guard();
        select('');
        update('');
        await sync();
      },
      '已发布团队配置',
    );
  }
  function copy(v: Board) {
    return job.start(
      '复制',
      async (_, __, guard) => {
        ready(undefined);
        const item = shared.parse(
          await sendTeam('open', { id: v.id, version: v.version }),
        );
        guard();
        if (item.body.kind !== v.kind) throw new Error('配置版本已发生变化');
        if (v.kind === 'lab') {
          const config = validateLab(item.body.config);
          const name = tableName(
            item.title,
            (templates ?? []).map((t) => t.name),
          );
          if (
            !(await decision.confirm(
              '将在本机保存一份独立副本，查询时使用当前金蝶权限。',
              '保存图表「' + name + '」？',
              '保存副本',
            ))
          )
            return false;
          guard();
          await updateOffice((b) => {
            if (b.labTemplates?.some((t) => t.name === name))
              throw new Error('同名模板已存在，请刷新');
            b.labTemplates = [{ config, name }, ...(b.labTemplates ?? [])];
          });
          guard();
          ready({ path: '/work/charts?mode=scene', name });
        } else {
          const imported = readBoardExport(JSON.stringify(item.body.config));
          if (imported.insight?.scope === 'all')
            throw new Error('团队看板只允许当前组织');
          const name = tableName(
            item.title,
            dashboards.map((t) => t.name),
          );
          if (
            !(await decision.confirm(
              '含 ' +
                imported.datasets.length +
                ' 个数据集和 ' +
                imported.widgets.length +
                ' 个组件。将复制到本机看板，打开后用当前金蝶身份查询。',
              '导入看板「' + name + '」？',
              '新建副本',
            ))
          )
            return false;
          guard();
          if (online) workspaceSnapshot();
          const b = instantiateImportedBoard(imported, name);
          useAnalysisStore.getState().applyTemplate(b);
          if (online && !(await afterWorkspaceWrite()))
            throw new Error('看板未保存，请到数据分析查看');
          guard();
          ready({ path: '/analysis/board', name });
        }
      },
      online ? '已保存到本机' : '已临时载入，刷新后清除',
    );
  }
  function remove(v: Board) {
    return job.run(
      '撤回',
      async () => {
        if (
          !(await decision.confirm(
            '其他成员已保存的本机副本仍然保留。',
            '撤回「' + v.title + '」？',
            '撤回',
          ))
        )
          return false;
        await sendTeam('withdraw', { id: v.id, version: v.version });
        update('');
        await sync();
      },
      '已撤回共享',
    );
  }
  return (
    <>
      {decision.dialog}
      <Notice>{job.error || result.error}</Notice>
      {link && (
        <div className="wo-row mg-panel">
          <span>已复制 · {link.name}</span>
          <Link
            to={link.path}
            state={{ template: link.name }}
            className="wo-btn sm"
          >
            查看本机副本
          </Link>
        </div>
      )}
      {manages(d) && (
        <Card
          title="共享个人图表与看板"
          sub="成员获得独立配置副本，数据由成员自行读取。个人业务图表会移除精确单号、行内搜索、条件值和已选类别。看板会保留已有筛选配置。"
        >
          <div className="wo-stack">
            <div className="mg-fields">
              <label className="wo-label">
                选择本机配置
                <select
                  className="wo-field"
                  value={selection}
                  onChange={(e) => select(e.target.value)}
                >
                  <option value="">请选择</option>
                  {choices.map((n) => (
                    <option key={n.key} value={n.key}>
                      {n.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="wo-label">
                共享方式
                <select
                  className="wo-field"
                  value={id}
                  onChange={(e) => update(e.target.value)}
                >
                  <option value="">新增共享</option>
                  {d.boards.map((v) => (
                    <option value={v.id} key={v.id}>
                      更新 · {v.title} v{v.version}
                    </option>
                  ))}
                </select>
              </label>
              <div>
                <button
                  className="wo-btn primary"
                  disabled={!!job.busy || !body || (!!id && !prev)}
                  onClick={publish}
                >
                  {prev ? '确认更新' : '分享配置'}
                </button>
              </div>
            </div>
            {body ? (
              <details className="mg-fold">
                <summary>
                  核对实际共享内容 ·{' '}
                  {Math.ceil(new TextEncoder().encode(preview).length / 1024)}{' '}
                  KB 预览
                </summary>
                <pre className="mg-evidence max-h-64 overflow-auto">
                  {preview}
                </pre>
              </details>
            ) : (
              <div className="wo-row">
                <Link className="wo-btn sm" to="/work/charts?mode=scene">
                  制作业务图表
                </Link>
                <Link className="wo-btn sm" to="/analysis/board">
                  管理个人看板
                </Link>
              </div>
            )}
          </div>
        </Card>
      )}
      <Card title={'共享配置 · ' + d.boards.length}>
        <Table
          items={d.boards}
          columns={['名称', '类型', '发布者', '版本', '更新时间', '操作']}
          render={(v) => [
            v.title,
            v.kind === 'lab' ? '业务图表' : '数据看板',
            d.members.find((m) => m.id === v.author)?.name,
            v.version,
            new Date(v.at).toLocaleString(),
            <div className="wo-row">
              <button
                className="wo-btn sm"
                disabled={!!job.busy}
                onClick={() => copy(v)}
              >
                复制到本机
              </button>
              {manages(d) && (
                <button
                  className="wo-btn sm"
                  disabled={!!job.busy}
                  onClick={() => remove(v)}
                >
                  撤回
                </button>
              )}
            </div>,
          ]}
        />
      </Card>
    </>
  );
}
