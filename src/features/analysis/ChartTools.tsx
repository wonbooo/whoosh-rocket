import { numericDistribution } from './moreCharts';
import { useContext, useEffect, useState, useRef } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { businessDay } from '@/lib/businessDate';
import { useAction } from '../office/useAction';
import { ExportView, Notice, Table } from '../office/Common';
import { saveSheets, type Sheet } from '../office/files';
import { fmt } from '../insights/lines';
import {
  chartSheet,
  drillDown,
  LinkCharts,
  priorDataset,
  type Drill,
} from './drill';
import type { QueryChartResult } from './query';
import { runQuery } from './query';
import type { Dataset } from './types';
import { compileFilters } from './model';
import { message } from '../office/book';
type Source = Awaited<ReturnType<typeof drillDown>>;
type Compare = { before: number; now: number; rule: string; unit: string };
type Props = {
  sources: Dataset[];
  result: QueryChartResult;
  select: Drill;
  close: () => void;
  choose: (v: Drill) => void;
};
function detailSheet(s: Source, name: string): Sheet {
  return { name, rows: [s.headers, ...s.data] };
}
export function ChartTools({ sources, result, select, close, choose }: Props) {
  const link = useContext(LinkCharts),
    area = useRef<HTMLDivElement>(null);
  const [rows, show] = useState<Source[]>([]),
    [error, fail] = useState('');
  const [cmp, compare] = useState<Compare>(),
    { run, busy, error: cmpError } = useAction();
  const controller = useRef<AbortController | undefined>(undefined);
  const [only, set] = useState('');
  const main = sources[0],
    detail = !!main.columns.length;
  useEffect(() => {
    const ctl = new AbortController();
    controller.current = ctl;
    show([]);
    fail('');
    compare(undefined);
    void (async () => {
      const out: Source[] = [];
      for (const d of sources) {
        const filter =
          sources.length === 1 ? select : { dimension: select.dimension };
        if (sources.length > 1 && select.series && select.series !== d.name)
          continue;
        out.push(await drillDown(d, filter, ctl.signal));
      }
      if (!ctl.signal.aborted) show(out);
    })().catch((e) => {
      if (!ctl.signal.aborted) fail(message(e));
    });
    return () => ctl.abort();
  }, [select, sources]);
  const series = Array.from(
    new Set(result.rows.flatMap((p) => Object.keys(p.series).filter(Boolean))),
  );
  const visible = rows.filter((s) => !only || s.name === only);
  const sheets = () => {
    const blocks: Sheet[] = [];
    if (!detail) blocks.push(chartSheet('原图汇总', result));
    for (const [i, s] of visible.entries())
      blocks.push(detailSheet(s, i + 1 + '-' + s.name));
    if (cmp)
      blocks.push({
        name: '期间比较',
        rows: [
          ['当前', '比较期', '单位', '比较期条件'],
          [cmp.now, cmp.before, cmp.unit, cmp.rule],
        ],
      });
    blocks.push({
      name: '口径',
      rows: [
        ['图表', '表单', '所选维度', '所选系列', '条件'],
        ...sources.map((d) => [
          d.name,
          d.formId,
          select.dimension,
          select.series,
          compileFilters(d.filters, new Date(businessDay() + 'T12:00:00')),
        ]),
      ],
    });
    return blocks;
  };
  async function prior(year: boolean) {
    compare(undefined);
    const p = priorDataset(main, year, new Date(businessDay() + 'T12:00:00'));
    const r = await runQuery(p, { signal: controller.current?.signal });
    if (
      !r.rows.length ||
      r.queryTruncated ||
      r.problem ||
      r.unit !== result.unit
    )
      throw new Error(r.problem ?? '比较期无完整的同口径数据');
    const total = (r: QueryChartResult) =>
      r.billTotal ?? r.rows.reduce((n, v) => n + v.value, 0);
    compare({
      now: total(result),
      before: total(r),
      unit: r.unit ?? (r.billTotal == null ? '' : '张'),
      rule: compileFilters(p.filters),
    });
  }
  const total = visible.reduce((n, v) => n + v.data.length, 0);
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v) close();
      }}
    >
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-[min(95vw,1180px)]">
        <DialogTitle>
          {main.name} · {detail ? '全量明细' : '图表下钻'}
        </DialogTitle>
        <DialogDescription>
          按当前筛选重新读取来源。上方原图快照与实时明细可能因业务变化而有差异。不同单位、币别和表单分别核对。
        </DialogDescription>
        <div className="wo-row" onMouseDown={(e) => e.stopPropagation()}>
          {!detail && (
            <select
              aria-label="下钻维度"
              className="wo-field"
              value={select.dimension}
              onChange={(e) => {
                choose({ dimension: e.target.value });
                set('');
              }}
            >
              <option value="">所有分组</option>
              {result.rows.map((r) => (
                <option key={r.dimension} value={r.dimension}>
                  {r.dimension}
                  {result.comparisonOnly ? '' : ' · ' + fmt(r.value)}
                </option>
              ))}
            </select>
          )}
          {!!series.length && (
            <select
              className="wo-field"
              aria-label="下钻系列"
              value={select.series ?? ''}
              onChange={(e) => {
                choose({ ...select, series: e.target.value });
                set('');
              }}
            >
              <option value="">全部系列</option>
              {series.map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          )}
          {rows.length > 1 && (
            <select
              className="wo-field"
              aria-label="查看来源"
              value={only}
              onChange={(e) => set(e.target.value)}
            >
              <option value="">全部来源</option>
              {rows.map((v) => (
                <option key={v.name}>{v.name}</option>
              ))}
            </select>
          )}
          {!!rows.length && (
            <ExportView title={main.name} target={area} sheets={sheets} />
          )}
        </div>
        <Notice>{error}</Notice>
        <Notice>{cmpError}</Notice>
        {!error && !rows.length && (
          <p className="wo-empty">正在核对全部分页…</p>
        )}
        <div className="wo-stack min-w-0" ref={area}>
          {!detail &&
            sources.length === 1 &&
            !select.dimension &&
            !select.series &&
            !numericDistribution(main.chartType) && (
              <div className="wo-row">
                <button
                  className="wo-btn"
                  disabled={!!busy}
                  onClick={() => run('上期', () => prior(false))}
                >
                  比较上期
                </button>
                <button
                  className="wo-btn"
                  disabled={!!busy}
                  onClick={() => run('去年', () => prior(true))}
                >
                  去年同期
                </button>
                <span className="wo-sub">
                  按日期筛选整体比较。相对日期按对应周期平移，固定日期上期按月平移。
                </span>
              </div>
            )}
          {cmp && (
            <div className="wo-kpi">
              <p className="wo-sub">{cmp.rule}</p>本期 {fmt(cmp.now)} {cmp.unit}{' '}
              比较期 {fmt(cmp.before)} {cmp.unit} 变化{' '}
              <strong>{fmt(cmp.now - cmp.before)}</strong>{' '}
              {cmp.before !== 0
                ? fmt(
                    ((cmp.now - cmp.before) / Math.abs(cmp.before)) * 100,
                    2,
                  ) + '%'
                : '基数为零'}
            </div>
          )}
          {!!rows.length && (
            <p className="wo-sub">
              {select.dimension || '全部分组'} {select.series} {total}{' '}
              条来源记录。单据计数按单据内码去重。
            </p>
          )}
          {visible.map((s) => (
            <div key={s.name} className="wo-stack">
              <div className="wo-row spread">
                <b>
                  {s.name} · {s.form}
                </b>
                {s.linked && link.set && (
                  <button
                    className="wo-btn primary"
                    onClick={() => {
                      close();
                      link.set?.(s.linked);
                    }}
                  >
                    {s.linked.supplier
                      ? '按编码和采购组织联动'
                      : '联动同表图表'}
                  </button>
                )}
              </div>
              <Table
                columns={s.headers}
                items={s.data}
                render={(v) => v}
                onPage={(items) => (
                  <button
                    className="wo-btn"
                    onClick={() =>
                      run('导出', () =>
                        saveSheets(s.name + '本页', [
                          { name: '明细', rows: [s.headers, ...items] },
                        ]),
                      )
                    }
                  >
                    本页 Excel
                  </button>
                )}
              />
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
