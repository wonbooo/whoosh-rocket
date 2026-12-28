import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Clipboard, FileDown, RefreshCw } from 'lucide-react';
import { Card, Table, Notice } from '../office/Common';
import { saveSheets } from '../office/files';
import { Metrics } from '../management/Kit';
import { batchLabels } from '../orders/types';
import { businessDay } from '@/lib/businessDate';
import { shift } from './model';
import {
  followLines,
  readProgress,
  followSheet,
  reminders,
  type Progress,
} from './tracking';
import type { Center } from './useCenter';
export default function Follow({ c }: { c: Center }) {
  const { job, history } = c;
  const { setError } = job;
  const [from, start] = useState(shift(businessDay(), -89)),
    [search, find] = useState(''),
    [filter, view] = useState('全部');
  const [snapshot, store] = useState<Progress>();
  const filtered = useMemo(
    () => history.batches.filter((v) => v.documentDate >= from),
    [from, history.batches],
  );
  function refresh() {
    return job.start('刷新进度', async (signal, progress, guard) => {
      progress('逐张核对来源、采购订单与分录');
      const data = await readProgress(filtered, signal);
      guard();
      store(data);
    });
  }
  useEffect(() => {
    if (!history.ready || !c.online || !filtered.length) return;
    const ctl = new AbortController();
    let active = true;
    const value = setTimeout(() => {
      void readProgress(filtered, ctl.signal)
        .then((v) => {
          if (active) store(v);
        })
        .catch(() => {
          if (active) setError('进度读取失败，请手动刷新');
        });
    }, 100);
    return () => {
      clearTimeout(value);
      active = false;
      ctl.abort();
    };
  }, [history.ready, c.online, filtered, setError]);
  const all = useMemo(
    () => followLines(filtered, c.w.settings, snapshot),
    [filtered, c.w.settings, snapshot],
  );
  const rows = all.filter(
    (r) =>
      (filter === '全部' ||
        r.reminder === filter ||
        (filter === '异常' && r.flags.length) ||
        (filter === '待核' && !r.verified)) &&
      [r.bill, r.po, r.supplier, r.material, r.buyer]
        .join(' ')
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
  );
  const groups = reminders(rows);
  const count = (s: string) => all.filter((v) => v.reminder === s).length;
  return (
    <>
      <Metrics
        items={[
          ['待核分录', all.filter((t) => !t.verified).length],
          ['已逾期', count('已逾期')],
          ['今日到期', count('今日到期')],
          [
            '即将到期',
            count('即将到期'),
            '按 ' + c.w.settings.remindDays + ' 天提醒',
          ],
        ]}
      />
      <Card
        title="批次到货跟踪"
        sub={
          '进入本页自动只读刷新。按来源单据内码和分录关联，申请剩余为未转单量，采购订单剩余为待入库量。' +
          (snapshot
            ? ' 核对时间 ' + new Date(snapshot.at).toLocaleString()
            : '')
        }
        action={
          <div className="wo-row">
            <button
              className="wo-btn"
              disabled={!c.online || !filtered.length}
              onClick={refresh}
            >
              <RefreshCw size={14} />
              刷新进度
            </button>
            <button
              className="wo-btn"
              disabled={!rows.length}
              onClick={() =>
                job.run('导出', () =>
                  saveSheets('到货跟踪', [followSheet(rows)]),
                )
              }
            >
              <FileDown size={14} />
              导出跟踪表
            </button>
          </div>
        }
      >
        <div className="wo-filter mb-3">
          <label className="wo-label">
            批次起始日
            <input
              className="wo-field"
              type="date"
              value={from}
              max={businessDay()}
              onChange={(e) => {
                store(undefined);
                start(e.target.value);
              }}
            />
          </label>
          <label className="wo-label">
            跟进范围
            <select
              className="wo-field"
              value={filter}
              onChange={(e) => view(e.target.value)}
            >
              {['全部', '已逾期', '今日到期', '即将到期', '异常', '待核'].map(
                (k) => (
                  <option key={k}>{k}</option>
                ),
              )}
            </select>
          </label>
          <label className="wo-label">
            搜索
            <input
              className="wo-field"
              value={search}
              onChange={(e) => find(e.target.value)}
              placeholder="单号、供应商、采购员、物料"
            />
          </label>
        </div>
        {!!snapshot?.issues.length && (
          <Notice>{snapshot.issues.join('。')}</Notice>
        )}
        <Table
          items={rows}
          columns={[
            '来源单',
            '类型',
            '阶段',
            '采购单 / 分录',
            '物料',
            '供应商',
            '交期',
            '进度',
            '订单量',
            '收料',
            '入库',
            '退料',
            '剩余',
            '单位',
            '提醒',
            '异常',
          ]}
          render={(v) => [
            <Link
              className="underline"
              to={'/batches/' + encodeURIComponent(v.batch)}
            >
              {v.bill}
            </Link>,
            batchLabels[v.kind].form,
            v.stage === 'pushed'
              ? '已下推'
              : v.stage === 'audited'
                ? '已审核'
                : v.stage === 'submitted'
                  ? '已提交'
                  : '已创建',
            v.po ? v.po + ' / ' + v.poEntry : '—',
            v.material,
            v.supplier,
            v.due,
            v.status,
            v.ordered,
            v.received,
            v.stocked,
            v.returned,
            v.pending,
            v.unit,
            v.reminder,
            v.flags.join('、'),
          ]}
        />
      </Card>
      <Card
        title="按供应商催单"
        sub="仅汇总当前筛选内已审核、执行中且剩余入库量为正的采购分录。只生成文字和文件，不自动发送。"
      >
        <Table
          items={groups}
          columns={['供应商', '分录数', '催单内容', '操作']}
          render={(g) => [
            g.supplier,
            g.rows.length,
            <details>
              <summary>查看文字</summary>
              <p className="whitespace-pre-wrap">{g.text}</p>
            </details>,
            <div className="wo-row">
              <button
                className="wo-btn sm"
                onClick={() =>
                  job.run(
                    '复制',
                    () => navigator.clipboard.writeText(g.text),
                    '催单文字已复制',
                  )
                }
              >
                <Clipboard size={14} />
                复制
              </button>
              <button
                className="wo-btn sm"
                onClick={() =>
                  job.run('导出', () =>
                    saveSheets('催单明细 · ' + g.supplier, [
                      {
                        name: '催单明细',
                        rows: [
                          [
                            '订单编号',
                            '分录内码',
                            '物料编码',
                            '交货日期',
                            '剩余入库数量',
                            '单位',
                          ],
                          ...g.rows.map((v) => [
                            v.po,
                            v.poEntry,
                            v.material,
                            v.due,
                            v.pending,
                            v.unit,
                          ]),
                        ],
                      },
                    ]),
                  )
                }
              >
                导出 Excel
              </button>
            </div>,
          ]}
        />
      </Card>
    </>
  );
}
