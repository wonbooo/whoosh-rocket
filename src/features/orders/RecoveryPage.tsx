import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useBatches, stageLabels } from './batches';
import {
  buckets,
  recoveryRows,
  recoverySheets,
  type Recovery,
} from './recovery';
import { viewOriginal, type VerifiedBill } from './operations';
import { useAction } from '../office/useAction';
import { Page, Card, Notice, Table } from '../office/Common';
import { saveSheets } from '../office/files';
import { batchLabels } from './types';
function Inspect({ r }: { r: Recovery }) {
  const job = useAction(),
    [no, number] = useState(
      r.item.bills[0]?.billNo || r.item.candidates?.[0]?.billNo || '',
    );
  const [proof, show] = useState<VerifiedBill>();
  return (
    <Card
      title={'核对第 ' + (r.index + 1) + ' 组 · ' + r.supplier}
      sub={r.tip}
      action={
        <Link className="wo-btn primary" to={r.link}>
          打开原分组核对
        </Link>
      }
    >
      <p className="wo-sub">
        {r.batch.id} · {r.batch.filename} · {r.batch.operator}
      </p>
      {r.stage !== '处理中' &&
        r.stage !== '未发送' &&
        r.stage !== '转新草稿' &&
        r.item.action !== 'push' && (
          <div className="wo-row">
            <input
              aria-label="原单单号"
              className="wo-field"
              disabled={!!job.busy || !!r.item.bills.length}
              placeholder="填写一个完整原单号"
              value={no}
              onChange={(e) => {
                number(e.target.value);
                show(undefined);
              }}
            />
            <button
              className="wo-btn"
              disabled={!!job.busy || (!no.trim() && !r.item.bills[0]?.billId)}
              onClick={() =>
                job.run('回读', async () => {
                  show(undefined);
                  show(await viewOriginal(r.batch, r.item, no));
                })
              }
            >
              只读回读原单
            </button>
          </div>
        )}
      <Notice>{job.error}</Notice>
      {proof && (
        <Notice tone="ok">
          {proof.bill.billNo} · {stageLabels[proof.stage]} · 核对{' '}
          {proof.materialLines.length} 行。结果仅供比对，未变更回执。
        </Notice>
      )}
      <Table
        columns={['源行', '物料编码', '数量', '单位', '仓库', '原单回读']}
        items={r.item.lines}
        render={(v, i) => [
          v.sourceRow,
          v.materialNumber,
          v.qty,
          v.unit,
          v.warehouse,
          proof?.materialLines[i] ?? '—',
        ]}
      />
      <details>
        <summary>操作记录 · {r.item.attempts.length} 次</summary>
        <Table
          items={r.item.attempts}
          columns={['请求编号', '时间', '操作', '状态', '说明']}
          render={(a) => [a.id, a.at, a.action, a.result, a.message]}
        />
      </details>
    </Card>
  );
}
export default function RecoveryPage() {
  const job = useAction(),
    history = useBatches(),
    [stage, choose] = useState('需处理'),
    [q, search] = useState(''),
    [id, focus] = useState('');
  const all = useMemo(() => recoveryRows(history.batches), [history.batches]);
  const filtered = all.filter(
    (v) =>
      (stage === '全部' ||
        (stage === '需处理'
          ? buckets.indexOf(v.stage) < 4
          : stage === v.stage)) &&
      [
        v.batch.filename,
        v.batch.operator,
        v.batch.id,
        v.supplier,
        v.numbers,
        ...v.item.lines.map((t) => t.materialNumber),
      ]
        .join(' ')
        .toLowerCase()
        .includes(q.toLowerCase()),
  );
  const selected = filtered.find((v) => v.link === id);
  return (
    <Page
      title="回执恢复中心"
      sub="中断后的发送记录按待核实处理。此页仅回读与导出，所有后续处理需在原分组确认。"
      action={
        <Link className="wo-btn" to="/batches">
          全部批次
        </Link>
      }
    >
      <Notice>{history.error || job.error}</Notice>
      <Card
        title={
          '本机 ' + history.batches.length + ' 个批次 · ' + all.length + ' 组'
        }
        sub="候选单号不代表创建成功。未知结果不会自动重发，核对前请勿另开批次重复创建。"
      >
        <div
          className="wo-row"
          data-guide="buckets"
          data-help-screen={
            filtered.length
              ? 'receipts'
              : history.error
                ? 'load-error'
                : all.length
                  ? 'filtered'
                  : 'empty'
          }
        >
          {['需处理', ...buckets, '全部'].map((s) => (
            <button
              key={s}
              className="wo-btn sm"
              aria-pressed={stage === s}
              onClick={() => choose(s)}
            >
              {s}{' '}
              {
                all.filter(
                  (v) =>
                    s === '全部' ||
                    (s === '需处理'
                      ? buckets.indexOf(v.stage) < 4
                      : s === v.stage),
                ).length
              }
            </button>
          ))}
        </div>
        <div className="wo-row">
          <input
            type="search"
            className="wo-field"
            placeholder="批次、操作人、供应商、单号或物料"
            aria-label="查找回执"
            value={q}
            onChange={(e) => search(e.target.value)}
          />
          <button
            className="wo-btn"
            disabled={!filtered.length || !!job.busy}
            onClick={() =>
              job.run('导出', () =>
                saveSheets('异常回执与核对明细', recoverySheets(filtered)),
              )
            }
          >
            导出当前清单
          </button>
        </div>
        <Table
          items={filtered}
          columns={[
            '最后操作',
            '批次 / 分组',
            '业务',
            '供应商',
            '回执',
            '原单或候选',
            '操作',
          ]}
          identify={(r) => r.link}
          empty={history.ready ? '当前筛选下没有批次分组' : '读取本机批次中…'}
          render={(v) => [
            new Date(v.time).toLocaleString(),
            v.batch.filename + ' / ' + (v.index + 1),
            batchLabels[v.batch.kind].form,
            v.supplier,
            <>
              <b>{v.state}</b>
              <p className="wo-sub">{v.item.message}</p>
            </>,
            v.numbers || '—',
            <div className="wo-row">
              <button className="wo-btn sm" onClick={() => focus(v.link)}>
                核对详情
              </button>
              <Link className="wo-btn sm" to={v.link}>
                原分组
              </Link>
            </div>,
          ]}
        />
      </Card>
      {selected && <Inspect key={selected.link + selected.time} r={selected} />}
    </Page>
  );
}
