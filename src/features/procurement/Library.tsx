import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { businessDay } from '@/lib/businessDate';
import { Card, Notice, Table } from '../office/Common';
import { batchLabels } from '../orders/types';
import { BatchList } from '../orders/BatchList';
import { pendingVerification, verifiedItem } from '../orders/batches';
import { saveSheets } from '../office/files';
import { groupingName, assignDemand, copyRows, versionDiff } from './drafts';
import { historicalDraft } from './sources';
import { demandLedger } from './evidence';
import {
  allocationProgress,
  followLines,
  readProgress,
  type FollowLine,
} from './tracking';
import {
  draft,
  formatOrigin,
  key,
  scenarios,
  shift,
  type Draft,
  type Row,
} from './model';
import { mutate } from './workspace';
import { draftSheets } from './export';
import { inspectDraft } from './risk';
import type { Center } from './useCenter';
import Smart from './Smart';
import { movable, returnToDraft, uncertain } from './replan';

function savedDate(at: string) {
  return new Date(at).toLocaleString();
}
function LibraryDrafts({ c, lists }: { c: Center; lists: boolean }) {
  const [compare, open] = useState(''),
    [version, pick] = useState(0);
  const [date, set] = useState(shift(businessDay(), 7)),
    [q, search] = useState('');
  const [shelf, chooseShelf] = useState('全部');
  const stats = c.workspace.stats;
  const w = c.w;
  const values = lists
    ? w.lists.map((draft) => ({
        draft,
        versions: [] as Draft[],
        filed: false,
        archived: false,
      }))
    : w.drafts
        .slice()
        .sort((a, b) => b.draft.updated.localeCompare(a.draft.updated));
  const saved = values.find((v) => v.draft.id === compare);
  const snapshot = saved?.versions[version];
  const filtered = values.filter(
    (v) =>
      (lists ||
        shelf === '全部' ||
        (shelf === '已归档'
          ? !!v.filed
          : shelf === '已登记'
            ? v.archived
            : !v.filed && !v.archived)) &&
      [
        v.draft.title,
        scenarios[v.draft.scenario][0],
        ...v.draft.rows.map((r) => r.material),
      ]
        .join(' ')
        .includes(q),
  );
  const reuse = (d: Draft) =>
    c.job.run('复用', () =>
      c.open(
        draft(
          d.scenario,
          copyRows(d.rows, date, lists ? '常用清单' : '历史批次'),
          '复用 · ' + d.title.slice(0, 160),
        ),
      ),
    );
  const remove = (d: Draft) =>
    c.job.run(
      '移除',
      async () => {
        if (
          !(await c.ask.confirm(
            '将移除本机保存的“' + d.title + '”及其版本。已登记批次保留。',
            '移除本机记录？',
            '移除',
          ))
        )
          return false;
        const active = !lists && d.id === c.d.id;
        if (active) await c.open(draft(), 0);
        await mutate((w) => {
          if (lists) w.lists = w.lists.filter((t) => t.id !== d.id);
          else w.drafts = w.drafts.filter((t) => t.draft.id !== d.id);
        }, '移除本机记录 ' + d.title);
      },
      '本机记录已移除',
    );
  return (
    <>
      <Card
        title={lists ? '常用采购清单' : '本机草稿箱'}
        sub={
          lists
            ? '按所选日期平移各行交期。复用后重新选择有效报价与核验资料。'
            : '自动保存当前进度，手动保存版本可留存最近 12 个对照点。已登记批次的草稿只能复用。'
        }
      >
        <div className="wo-filter mb-3">
          <label className="wo-label">
            搜索
            <input
              className="wo-field"
              value={q}
              onChange={(e) => search(e.target.value)}
              placeholder="名称、场景、物料"
            />
          </label>
          {!lists && (
            <label className="wo-label">
              草稿状态
              <select
                className="wo-field"
                aria-label="草稿状态"
                data-guide="shelf"
                value={shelf}
                onChange={(e) => chooseShelf(e.target.value)}
              >
                {['全部', '可编辑', '已登记', '已归档'].map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </label>
          )}
          <label className="wo-label">
            复用起始交期
            <input
              type="date"
              className="wo-field"
              value={date}
              onChange={(e) => set(e.target.value)}
            />
          </label>
        </div>
        {!lists && (
          <p className="wo-sub">
            {stats.segmented
              ? '分块存储 · ' + stats.pieces + ' 块'
              : '单文件存储'}{' '}
            · 已用约 {Math.ceil(stats.bytes / 1024)} KB · 最近一次变更{' '}
            {stats.writes}{' '}
            条记录。归档只整理视图，保留需求占用、预检依据和历史版本。
          </p>
        )}
        <Table
          items={filtered}
          columns={['名称', '场景', '行数', '状态', '更新时间', '操作']}
          render={(v) => {
            const d = v.draft;
            return [
              d.title,
              scenarios[d.scenario][0],
              d.rows.length,
              v.filed
                ? v.archived
                  ? '已登记 · 归档'
                  : '已归档'
                : v.archived
                  ? '已登记'
                  : v.draft.id === c.d.id
                    ? '当前'
                    : '可用',
              savedDate(d.updated),
              <div className="wo-row">
                {!lists && d.id !== c.d.id && (
                  <button
                    className="wo-btn sm"
                    onClick={() =>
                      c.job.run('整理草稿', () =>
                        mutate(
                          (book) => {
                            const match = book.drafts.find(
                              (t) => t.draft.id === d.id,
                            );
                            if (!match) throw Error('草稿已变动');
                            match.filed = !v.filed;
                          },
                          (v.filed ? '移出归档 · ' : '归档 · ') +
                            d.title.slice(0, 176),
                        ),
                      )
                    }
                  >
                    {v.filed ? '移出归档' : '归档'}
                  </button>
                )}
                {!lists && !v.archived && !v.filed && (
                  <button
                    className="wo-btn sm"
                    onClick={() =>
                      c.job.run('打开草稿', () =>
                        c.open(
                          c.d.id === d.id ? c.d : d,
                          d.rows.length ? 1 : 0,
                          true,
                        ),
                      )
                    }
                  >
                    继续编辑
                  </button>
                )}
                <button className="wo-btn sm" onClick={() => reuse(d)}>
                  复用
                </button>
                <button
                  className="wo-btn sm"
                  onClick={() => {
                    open(d.id);
                    pick(Math.max(0, v.versions.length - 1));
                  }}
                >
                  {lists ? '查看' : '版本'} {lists ? '' : v.versions.length}
                </button>
                <button
                  className="wo-btn sm"
                  onClick={() =>
                    c.job.run('导出', () =>
                      saveSheets(
                        d.title,
                        draftSheets(d, inspectDraft(d, w.settings)),
                      ),
                    )
                  }
                >
                  导出
                </button>
                <button className="wo-btn sm danger" onClick={() => remove(d)}>
                  移除
                </button>
              </div>,
            ];
          }}
        />
      </Card>
      {saved && (
        <Card
          title={saved.draft.title}
          sub={groupingName(saved.draft.grouping)}
          action={
            <button className="wo-btn sm" onClick={() => open('')}>
              收起
            </button>
          }
        >
          {snapshot && (
            <>
              <div className="wo-row mb-3">
                <label>
                  与当前保存内容比较{' '}
                  <select
                    className="wo-field"
                    value={version}
                    onChange={(e) => pick(+e.target.value)}
                  >
                    {saved.versions.map((v, i) => (
                      <option key={i} value={i}>
                        版本 {v.rev} · {savedDate(v.updated)}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  className="wo-btn sm"
                  onClick={() =>
                    c.job.run('另存', () =>
                      c.open({
                        ...snapshot,
                        id: key(),
                        title: '恢复 · ' + snapshot.title.slice(0, 175),
                        updated: new Date().toISOString(),
                      }),
                    )
                  }
                >
                  此版本另存草稿
                </button>
              </div>
              <Table
                columns={['物料', '变更项', '原内容', '当前内容']}
                items={versionDiff(snapshot, saved.draft)}
                render={(x) => [x.material, x.field, x.before, x.after]}
                empty="当前明细与所选版本一致"
              />
            </>
          )}
          <Table
            columns={[
              '物料',
              '供应商',
              '数量',
              '单位',
              '价格',
              '币别',
              '交期',
              '来源',
            ]}
            items={saved.draft.rows}
            render={(v) => [
              v.material,
              v.supplier,
              v.qty,
              v.unit,
              v.price,
              v.currency,
              v.due,
              formatOrigin(v.origin),
            ]}
          />
        </Card>
      )}
    </>
  );
}
function History({ c, exceptions }: { c: Center; exceptions: boolean }) {
  const [query, search] = useState(''),
    [due, date] = useState(shift(businessDay(), 7));
  const batches = c.history.batches.filter((b) =>
    [
      b.filename,
      b.operator,
      batchLabels[b.kind].form,
      ...b.items.flatMap((i) => [
        ...i.bills.map((v) => v.billNo),
        ...i.lines.flatMap((l) => [l.supplier, l.materialNumber]),
      ]),
    ]
      .join(' ')
      .toLowerCase()
      .includes(query.toLowerCase()),
  );
  const known = new Set([
    ...c.w.drafts.map((v) => v.draft.id),
    ...c.history.batches.map((b) => b.center?.draft.id),
  ]);
  const recovery = (b: (typeof batches)[number]) =>
    b.items.find((i) => i.replan && !known.has(i.replan.id))?.replan;
  const move = (b: (typeof batches)[number]) =>
    c.job.run(
      '转回草稿',
      async () => {
        const resumed = recovery(b);
        const reason =
          resumed?.reason ||
          (await c.ask.prompt(
            '仅转回未发送或明确创建失败的分组。已创建的单据不受影响，原组将停止重试。请填写转回依据。',
            '转为新草稿',
          ));
        if (!reason) return false;
        if (c.dirty) await c.save(c.d);
        const next = await returnToDraft(b, reason, resumed?.id);
        await c.open(next, 1, true);
      },
      '明细已转回，请重新核验',
    );
  const issues = batches.filter(
    (b) =>
      !!recovery(b) ||
      b.items.some(
        (i) =>
          pendingVerification(i) ||
          i.status === 'failed' ||
          i.status === 'ready',
      ),
  );
  return (
    <Card
      title={exceptions ? '异常与未完成批次' : '历史复购'}
      sub={
        exceptions
          ? '未知回执须在原批次先核实，不能重新发送。未发送或明确创建失败的分组可转为新草稿，保留分配关系并停止原组重试。'
          : '仅复制成功且回读已核实的分组。交期按新起始日期平移，价格重新核对。可在准备需求中按金蝶采购订单号复购。'
      }
    >
      <div className="wo-filter mb-3">
        <label className="wo-label">
          搜索批次
          <input
            className="wo-field"
            value={query}
            onChange={(e) => search(e.target.value)}
            placeholder="名称、单号、供应商、物料"
          />
        </label>
        <label className="wo-label">
          复购起始交期
          <input
            type="date"
            className="wo-field"
            value={due}
            onChange={(e) => date(e.target.value)}
          />
        </label>
        <Link className="wo-btn" to="/batches">
          原批次记录
        </Link>
      </div>
      <Table
        items={exceptions ? issues : batches}
        columns={['业务日', '批次', '单据类型', '经办人', '回执', '操作']}
        render={(b) => {
          const confirmed = b.items.filter(verifiedItem);
          const failed = b.items.filter(
            (i) => i.stage === 'new' && i.status === 'failed',
          );
          return [
            b.documentDate,
            b.filename,
            batchLabels[b.kind].form,
            b.operator,
            confirmed.length + ' / ' + b.items.length + ' 组已核',
            <div className="wo-row">
              <Link
                className="wo-btn sm"
                to={'/batches/' + encodeURIComponent(b.id)}
              >
                核实批次
              </Link>
              {exceptions && b.center ? (
                <button
                  className="wo-btn sm"
                  disabled={
                    uncertain(b) || (!recovery(b) && !b.items.some(movable))
                  }
                  onClick={() => move(b)}
                >
                  {recovery(b) ? '恢复转回草稿' : '转回未完成组'}
                </button>
              ) : exceptions ? (
                <button
                  className="wo-btn sm"
                  disabled={!failed.length}
                  onClick={() =>
                    c.job.run('复制', () =>
                      c.open(
                        historicalDraft(
                          b,
                          due,
                          new Set(failed.map((i) => i.id)),
                        ),
                      ),
                    )
                  }
                >
                  复制失败行
                </button>
              ) : (
                <button
                  className="wo-btn sm"
                  disabled={!confirmed.length}
                  onClick={() =>
                    c.job.run('准备复购', () => c.open(historicalDraft(b, due)))
                  }
                >
                  按历史复购
                </button>
              )}
            </div>,
          ];
        }}
      />
      {exceptions && !!issues.length && (
        <div className="mt-4">
          <BatchList batches={issues.slice(0, 10)} />
        </div>
      )}
    </Card>
  );
}

function Pool({ c }: { c: Center }) {
  const { w, used, job } = c;
  const [selected, set] = useState<
    Record<string, { qty: string; supplier: string; due: string }>
  >({});
  const [progress, store] = useState<FollowLine[]>();
  const [showClosed, toggle] = useState(false),
    [query, search] = useState('');
  const all = useMemo(() => {
    const get = demandLedger(used, w.drafts);
    return w.demand.map((d) => ({ d, ...get(d) }));
  }, [w.demand, used, w.drafts]);
  const progressFor = useMemo(() => allocationProgress(progress), [progress]);
  const rows = all.filter(
    ({ d }) =>
      (!d.closed || showClosed) &&
      [d.row.material, d.row.ref, d.row.supplier, d.row.assignee, d.row.name]
        .join(' ')
        .includes(query),
  );
  const choices = all.filter((v) => selected[v.d.id]);
  const split = async () => {
    const scene = choices[0].d.scenario;
    if (choices.some((v) => v.d.scenario !== scene))
      throw new Error('请分开处理不同场景的需求');
    const values: Row[] = choices.map((v) => {
      const p = selected[v.d.id];
      return assignDemand(v.d, v.open, p.qty, p.supplier.trim(), p.due);
    });
    const next = draft(scene, values, '需求分配 · ' + businessDay());
    next.grouping.merge = true;
    await c.open(next);
  };
  return (
    <>
      <Card
        title="采购需求池"
        sub="从明细表勾选后加入。按原需求控制分配上限，多次分配请逐次选择剩余数量。不同仓库、交期、价格口径和来源单号的明细不会强行合并。"
        action={
          <div className="wo-row">
            <button className="wo-btn" onClick={() => c.show('prepare')}>
              录入需求
            </button>
            <button
              className="wo-btn"
              disabled={!c.online || !used.length}
              onClick={() =>
                job.start('刷新到货', async (signal, progress, guard) => {
                  progress('核对关联订单');
                  const data = await readProgress(c.history.batches, signal);
                  guard();
                  store(followLines(c.history.batches, w.settings, data));
                })
              }
            >
              刷新到货
            </button>
            <button
              className="wo-btn primary"
              disabled={!choices.length}
              onClick={() => job.run('分配', split)}
            >
              分配 {choices.length} 条到新草稿
            </button>
          </div>
        }
      >
        <div className="wo-row mb-3">
          <input
            className="wo-field"
            aria-label="搜索需求"
            value={query}
            placeholder="物料、来源单号或责任人"
            onChange={(e) => search(e.target.value)}
          />
          <label>
            <input
              type="checkbox"
              checked={showClosed}
              onChange={() => toggle(!showClosed)}
            />{' '}
            含已关闭
          </label>
          <button className="wo-btn sm" onClick={() => set({})}>
            清除选择
          </button>
        </div>
        <Table
          items={rows}
          columns={[
            '分配',
            '物料',
            '场景',
            '来源',
            '单位',
            '原需求',
            '草稿占用',
            '待核',
            '已登记',
            '可分配',
            '已申请',
            '已下单',
            '待转单',
            '已收料',
            '已入库',
            '已退料',
            '责任人',
            '优先级',
            '期限',
            '操作',
          ]}
          render={({ d, submitted, pending, reserved, open, committed }) => {
            const r = d.row,
              part = selected[d.id];
            const totals = progressFor(committed);
            return [
              <input
                type="checkbox"
                aria-label={'分配 ' + r.material}
                disabled={d.closed || open <= 0}
                checked={!!part}
                onChange={(e) => {
                  const next = { ...selected };
                  if (e.target.checked)
                    next[d.id] = {
                      qty: String(open),
                      supplier: r.supplier,
                      due: r.due,
                    };
                  else delete next[d.id];
                  set(next);
                }}
              />,
              r.material,
              scenarios[d.scenario][0],
              formatOrigin(r.origin),
              r.unit,
              r.qty,
              reserved,
              pending,
              submitted,
              open,
              totals.requested,
              totals.ordered,
              totals.pending,
              totals.received,
              totals.stocked,
              totals.returned,
              r.assignee || '待指派',
              r.priority,
              r.deadline || r.due,
              <div className="wo-row">
                <button
                  className="wo-btn sm"
                  disabled={d.closed}
                  onClick={async () => {
                    const actor = await c.ask.prompt(
                      '设置采购需求的本机责任人。',
                      '责任人',
                      r.assignee,
                    );
                    if (actor)
                      await job.run('分派', () =>
                        mutate((w) => {
                          w.demand.find((v) => v.id === d.id)!.row.assignee =
                            actor;
                        }, '需求分派给 ' + actor),
                      );
                  }}
                >
                  指派
                </button>
                <button
                  className="wo-btn sm"
                  disabled={!!part || reserved > 0 || pending > 0}
                  onClick={() =>
                    job.run('更新', async () => {
                      if (
                        !(await c.ask.confirm(
                          '确认' +
                            (d.closed ? '重新开启' : '关闭') +
                            '该需求？已创建的单据不受影响。',
                        ))
                      )
                        return;
                      await mutate((w) => {
                        w.demand.find((v) => v.id === d.id)!.closed = !d.closed;
                      }, '更新需求状态 ' + r.material);
                    })
                  }
                >
                  {d.closed ? '重开' : '关闭'}
                </button>
              </div>,
            ];
          }}
        />
        <Notice tone="info">
          已登记包括申请与订单。刷新后按来源分录显示转单与收货，合并多条来源且无法区分实际到货分配时留空。
        </Notice>
      </Card>
      {!!choices.length && (
        <Card title="本次分配">
          <Table
            items={choices}
            columns={['物料', '剩余', '本次数量', '供应商', '交期']}
            render={(v) => [
              v.d.row.material,
              v.open,
              ...(['qty', 'supplier', 'due'] as const).map((k) => (
                <input
                  className="wo-field"
                  key={k}
                  type={k === 'due' ? 'date' : 'text'}
                  aria-label={k + ' ' + v.d.row.material}
                  value={selected[v.d.id][k]}
                  onChange={(e) =>
                    set({
                      ...selected,
                      [v.d.id]: { ...selected[v.d.id], [k]: e.target.value },
                    })
                  }
                />
              )),
            ]}
          />
        </Card>
      )}
    </>
  );
}
export default function Library({ c }: { c: Center }) {
  switch (c.tab) {
    case 'smart':
      return <Smart c={c} />;
    case 'demand':
      return <Pool c={c} />;
    case 'drafts':
    case 'lists':
      return <LibraryDrafts key={c.tab} c={c} lists={c.tab === 'lists'} />;
    default:
      return <History c={c} exceptions={c.tab === 'exceptions'} />;
  }
}
