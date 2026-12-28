import { useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import {
  cancelExport,
  clearExports,
  retryExport,
  useExportQueue,
} from '@/lib/exportQueue';
import { Page, Card, Notice, Table } from './Common';
import { useAction } from './useAction';
export default function Downloads() {
  const all = useExportQueue(),
    [word, search] = useState(''),
    [filter, set] = useState('全部');
  const busy = all.filter((t) => !t.end),
    failed = all.filter((t) => t.state === '失败');
  const items = all.filter(
    (t) =>
      (filter === '全部' ||
        (filter === '进行中' ? !t.end : filter === t.state)) &&
      [t.name, t.path, t.reason]
        .join(' ')
        .toLowerCase()
        .includes(word.toLowerCase()),
  );
  const job = useAction();
  const show = (path: string, openFile = false) =>
    job.run('查看', () => invoke('show_export', { path, openFile }));
  return (
    <Page
      title="导出中心"
      sub="保留本次连接最近 60 条记录。浏览器只能确认已发起下载，桌面端完成写入后会显示实际保存路径。"
      offlineHint={false}
    >
      <Notice>{job.error}</Notice>
      <Card
        title={busy.length + ' 个进行中 · ' + failed.length + ' 个失败'}
        sub="生成中可取消，系统保存窗口打开后请在窗口中取消。可以重试最近三份较小的失败文件，授权和备份需回原页面重新导出。"
      >
        <div className="wo-row">
          <input
            className="wo-field"
            placeholder="查找文件、路径或错误"
            aria-label="筛选导出记录"
            value={word}
            onChange={(e) => search(e.target.value)}
          />
          <select
            className="wo-field"
            aria-label="导出状态"
            value={filter}
            onChange={(e) => set(e.target.value)}
          >
            {['全部', '进行中', '已保存', '已发起下载', '已取消', '失败'].map(
              (v) => (
                <option key={v}>{v}</option>
              ),
            )}
          </select>
          <button
            className="wo-btn"
            disabled={!busy.some((t) => t.state === '排队中')}
            onClick={() =>
              busy
                .filter((t) => t.state === '排队中')
                .forEach((t) => cancelExport(t.id))
            }
          >
            取消全部排队
          </button>
          <button
            className="wo-btn"
            disabled={!all.some((t) => t.end)}
            onClick={clearExports}
          >
            清除已结束记录
          </button>
        </div>
        <Table
          items={items}
          identify={(t) => String(t.id)}
          columns={['文件与时间', '状态', '大小', '位置或原因', '操作']}
          empty="暂无匹配的导出任务"
          render={(t) => [
            <>
              <b>{t.name}</b>
              <div className="wo-sub">
                {new Date(t.time).toLocaleString()}
                {t.end
                  ? ' · ' + ((t.end - t.time) / 1000).toFixed(1) + ' 秒'
                  : ''}
              </div>
            </>,
            <>
              {t.state}
              {!t.end && (
                <div>
                  <progress max={100} value={t.percent} style={{ width: 86 }} />{' '}
                  {t.percent}%
                </div>
              )}
            </>,
            t.size ? Math.ceil(t.size / 1024) + ' KB' : '—',
            <span
              data-private
              style={{ overflowWrap: 'anywhere', whiteSpace: 'normal' }}
            >
              {t.path ||
                t.reason ||
                (t.state === '已发起下载' ? '浏览器下载列表' : '—')}
            </span>,
            <div className="wo-row">
              {['排队中', '生成中'].includes(t.state) && (
                <button
                  className="wo-btn sm"
                  onClick={() => cancelExport(t.id)}
                >
                  取消
                </button>
              )}
              {t.retry && (
                <button className="wo-btn sm" onClick={() => retryExport(t.id)}>
                  重新导出
                </button>
              )}
              {t.path && (
                <>
                  <button className="wo-btn sm" onClick={() => show(t.path!)}>
                    所在目录
                  </button>
                  {/\.(xlsx|pdf|jpg|jpeg|png|txt)$/i.test(t.path) && (
                    <button
                      className="wo-btn sm"
                      onClick={() => show(t.path!, true)}
                    >
                      打开文件
                    </button>
                  )}
                </>
              )}
            </div>,
          ]}
        />
      </Card>
    </Page>
  );
}
