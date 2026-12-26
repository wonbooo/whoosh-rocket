import { useEffect, useMemo, useRef, useState } from 'react';
import { FileSpreadsheet, ScanSearch, Square } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { Notice, Table } from '../office/Common';
import { saveSheets } from '../office/files';
import { message } from '../office/book';
import { useAction } from '../office/useAction';
import { gridOf, notesFor } from './output';
import { grainOf, scopeText } from './settings';
import { display } from './aggregate';
import { summarizeBrief, type BriefItem } from './briefs';
import type { Scenario } from './definition';
import { sources } from './sources';
import { readRelated } from './run';
import { demoRelated } from './demo';
import type { Selection } from './related';

function ReviewData({ item }: { item: BriefItem }) {
  const { scene, run } = item;
  const summary = useMemo(() => summarizeBrief(item), [item]);
  const grid = useMemo(() => gridOf(scene, run.rows), [scene, run]);
  const save = useAction();
  const scope = run.demo ? '虚构示例' : '当前组织 ' + run.org;
  async function exportAll() {
    const source = sources[scene.sources[0]];
    const title = source.mode === 'master' ? '同档核对' : '同单核对';
    return saveSheets(
      (run.demo ? '虚构示例 · ' : '') + title + ' · ' + scene.name,
      [
        {
          name: '核对说明',
          headerRow: 9,
          rows: [
            ['场景', scene.name],
            ['来源', scope],
            ['单号或编码', run.exact ?? ''],
            ['表单', source.label],
            ['核对基准日', run.day],
            [
              '读取范围',
              '同一来源记录 · 不限日期 · ' +
                grainOf(scene) +
                ' · ' +
                scopeText(scene),
            ],
            ['计算方式', notesFor(scene)],
            ['业务说明', scene.purpose],
            ['指标', '计量口径', '结果', '记录', '关注', '未计入指标'],
            ...summary.map((s) => [
              s.metric,
              s.unit,
              s.value,
              s.rows,
              s.attention,
              s.skipped,
            ]),
          ],
        },
        { name: '来源明细', rows: [grid.headers, ...grid.rows] },
      ],
    );
  }
  if (!run.rows.length)
    return (
      <Notice tone="info">
        当前记录没有符合此口径的有效行。请核对单据状态或相关子项是否已填写。
      </Notice>
    );
  return (
    <>
      <div className="wo-row spread">
        <strong>
          {scene.name} · {run.rows.length} 行
        </strong>
        <button
          className="wo-btn sm"
          disabled={!!save.busy}
          onClick={() => save.run('导出', exportAll)}
        >
          <FileSpreadsheet size={14} />
          导出核对 Excel
        </button>
      </div>
      <Table
        columns={['指标', '计量口径', '结果', '记录', '关注', '未计入指标']}
        items={summary}
        render={(r) => [
          r.metric,
          r.unit || '—',
          r.formatted,
          r.rows,
          r.attention,
          r.skipped,
        ]}
      />
      <div className="wo-sub">{notesFor(scene)}</div>
      <Table
        size={8}
        columns={grid.headers}
        items={grid.rows}
        render={(r) =>
          r.map((v, i) =>
            typeof v === 'number' ? (
              <span key={i} title={String(v)}>
                {display(v)}
              </span>
            ) : (
              v
            ),
          )
        }
      />
      <Notice>{save.error}</Notice>
    </>
  );
}

export default function DocumentReview({
  selection,
  targets,
  close,
}: {
  selection: Selection;
  targets: Scenario[];
  close: () => void;
}) {
  const { run, row } = selection;
  const [active, setActive] = useState(targets[0]);
  const [data, show] = useState<BriefItem>(),
    [progress, set] = useState(''),
    [error, fail] = useState('');
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  function reset() {
    pending.current?.abort();
    pending.current = null;
    show(undefined);
    set('');
    fail('');
  }
  async function load() {
    reset();
    const c = new AbortController();
    pending.current = c;
    try {
      const detail = run.demo
        ? demoRelated(selection, active)
        : await readRelated(selection, active, c.signal, set);
      if (!c.signal.aborted) show({ scene: active, run: detail });
    } catch (e) {
      if (!c.signal.aborted) fail(message(e));
    } finally {
      if (pending.current === c) {
        pending.current = null;
        set('');
      }
    }
  }
  const master = sources[row.source].mode === 'master';
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent className="max-h-[90dvh] w-[96vw] max-w-5xl grid-cols-1 overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="break-all pr-5">
            {master ? '同档核对' : '同单核对'} · {row.values.bill}
          </DialogTitle>
          <DialogDescription>
            {run.demo
              ? '虚构示例 · 仅演示同号的不同口径'
              : '当前组织 ' + run.org}{' '}
            · {sources[row.source].label}。限定同一
            {master ? '档案编码' : '来源内码'}
            ，读取该记录的全部有效行，日期不限。原页面的筛选保持不变。
          </DialogDescription>
        </DialogHeader>
        <div className="wo-stack min-w-0">
          <div className="wo-row spread">
            <label className="wo-label">
              核对场景
              <select
                aria-label="核对场景"
                value={active.id}
                className="wo-field max-w-full"
                disabled={!!progress}
                onChange={(e) => {
                  reset();
                  setActive(targets.find((s) => s.id === e.target.value)!);
                }}
              >
                {targets.map((s) => (
                  <option value={s.id} key={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
            {progress ? (
              <div className="wo-row">
                <span role="status">{progress}</span>
                <button className="wo-btn" onClick={reset}>
                  <Square size={13} />
                  取消
                </button>
              </div>
            ) : (
              <button className="wo-btn primary" onClick={load}>
                <ScanSearch size={15} />
                {run.demo
                  ? '查看核对示例'
                  : master
                    ? '查询当前档案'
                    : '查询当前单据'}
              </button>
            )}
          </div>
          <div className="wo-sub">
            {active.purpose} {grainOf(active)} · {scopeText(active)}
          </div>
          <Notice>{error}</Notice>
          {data && <ReviewData item={data} />}
        </div>
      </DialogContent>
    </Dialog>
  );
}
