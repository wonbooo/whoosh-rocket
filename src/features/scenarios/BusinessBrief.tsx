import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CalendarPlus,
  ChevronDown,
  FileSpreadsheet,
  Play,
  Square,
} from 'lucide-react';
import { useBusinessDay } from '@/lib/useBusinessDay';
import { useKingdeeStore, connectionKey } from '@/store/useKingdeeStore';
import { addMonths, move } from '../insights/dates';
import { Card, Table, Notice } from '../office/Common';
import { saveSheets } from '../office/files';
import { message } from '../office/book';
import { useAction } from '../office/useAction';
import { demoRun } from './demo';
import { checkRange } from './plan';
import { readScenario } from './run';
import { originStatus } from './output';
import { classifyError } from '../management/accuracy';
import { scenarioPath } from './sections';
import {
  packsFor,
  briefItem,
  briefSheets,
  summarizeBrief,
  calendarEntries,
  type BriefMode,
  type BriefItem,
} from './briefs';

const labels = {
  report: '多场景业务报表',
  alerts: '业务异常核对',
  calendar: '业务日程',
};
export default function BusinessBrief({
  mode,
  month,
}: {
  mode: BriefMode;
  month?: string;
}) {
  const title = labels[mode];
  const online = useKingdeeStore((s) => !!s.sessionId && !!s.orgId);
  const scope = useKingdeeStore(connectionKey);
  const day = useBusinessDay();
  const packs = useMemo(() => packsFor(mode), [mode]);
  const [index, setIndex] = useState(0),
    [report, show] = useState<BriefItem[]>([]),
    [error, setError] = useState(''),
    [progress, set] = useState('');
  const [window, dates] = useState(() =>
    month
      ? { from: month, to: move(addMonths(month, 1), -1) }
      : { from: move(day, -29), to: day },
  );
  const [onDate, pickDate] = useState('');
  const controller = useRef<AbortController | null>(null);
  const save = useAction();
  const pack = packs[index];
  const entries = useMemo(
    () => (mode === 'calendar' ? calendarEntries(report) : []),
    [mode, report],
  );
  useEffect(() => () => controller.current?.abort(), []);
  function reset() {
    controller.current?.abort();
    controller.current = null;
    set('');
    show([]);
    setError('');
    pickDate('');
    save.setError('');
  }
  async function load(demo: boolean) {
    reset();
    const c = new AbortController();
    controller.current = c;
    try {
      checkRange(window);
      const rows: BriefItem[] = [];
      const org = String(useKingdeeStore.getState().orgId);
      let count = 0;
      for (const scene of pack.scenes) {
        c.signal.throwIfAborted();
        const options = {
          id: scene.id,
          period: 'custom' as const,
          start: window.from,
          end: window.to,
        };
        const verify = () => {
          c.signal.throwIfAborted();
          if (scope !== connectionKey(useKingdeeStore.getState()))
            throw new Error('当前连接已变化，请重新查询');
        };
        verify();
        let data;
        try {
          data = demo
            ? demoRun(options, day)
            : await readScenario(
                options,
                c.signal,
                (info) => set(scene.name + ' · ' + info),
                undefined,
                false,
                true,
              );
        } catch (e) {
          verify();
          if (demo) throw e;
          rows.push({
            scene,
            run: {
              rows: [],
              day,
              omitted: 0,
              org,
              demo,
              options,
              perSource: [],
            },
            failure: classifyError(e) + ' · ' + message(e),
          });
          continue;
        }
        verify();
        c.signal.throwIfAborted();
        count += data.rows.length;
        if (count > 80000)
          throw new Error('合并报告超过 8 万行，请缩短日期范围或分场景查看');
        rows.push(briefItem(scene, data, mode, window));
      }
      show(rows);
    } catch (e) {
      if (!c.signal.aborted) setError(message(e));
    } finally {
      if (controller.current === c) {
        controller.current = null;
        set('');
      }
    }
  }
  const demo = report[0]?.run.demo;
  const header = (demo ? '虚构示例 · ' : '') + pack.name + ' · ' + title;
  return (
    <Card>
      <details className="group">
        <summary className="wo-row spread">
          <span className="wo-row">
            {title}
            <span className="wo-badge">{packs.length} 组</span>
          </span>
          <span className="wo-row wo-sub">
            手动查询 · 可看示例
            <ChevronDown size={15} />
          </span>
        </summary>
        <div className="wo-stack mt-4">
          <div className="wo-row">
            {packs.map((p, i) => (
              <button
                className="wo-btn sm"
                key={p.name}
                aria-pressed={i === index}
                onClick={() => {
                  reset();
                  setIndex(i);
                }}
              >
                {p.name}
              </button>
            ))}
          </div>
          <div className="wo-row wo-sub">
            {pack.scenes.map((scene) => (
              <Link
                key={scene.id}
                to={scenarioPath(scene)}
                className="underline"
              >
                {scene.name}
              </Link>
            ))}
          </div>
          <div className="wo-actions">
            {mode === 'calendar' ? (
              <span className="wo-sub">
                跟随日历月份 · {window.from.slice(0, 7)}
              </span>
            ) : (
              <div className="wo-row">
                <label className="wo-label">
                  开始日期
                  <input
                    type="date"
                    className="wo-field"
                    value={window.from}
                    onChange={(e) => {
                      reset();
                      dates({ ...window, from: e.target.value });
                    }}
                  />
                </label>
                <label className="wo-label">
                  结束日期
                  <input
                    type="date"
                    className="wo-field"
                    value={window.to}
                    onChange={(e) => {
                      reset();
                      dates({ ...window, to: e.target.value });
                    }}
                  />
                </label>
              </div>
            )}
            {progress ? (
              <div className="wo-row">
                <span role="status">{progress}</span>
                <button className="wo-btn" onClick={reset}>
                  <Square size={13} />
                  取消
                </button>
              </div>
            ) : (
              <div className="wo-row">
                <button className="wo-btn" onClick={() => load(true)}>
                  查看组合示例
                </button>
                <button
                  className="wo-btn primary"
                  disabled={!online}
                  onClick={() => load(false)}
                >
                  <Play size={14} />
                  查询本组
                </button>
              </div>
            )}
          </div>
          <p className="wo-sub">
            {mode === 'calendar'
              ? '按计划日期或档案截止日列出该月的记录，切换月份后请重新查询。'
              : mode === 'alerts'
                ? '仅显示各场景中的关注行，来源日期按各自口径筛选。未自动加入系统预警。'
                : '报表按各自单据日期取数，档案按当前快照。单位和币别分开，多个业务环节不重复相加。'}
            来源失败或缺行的场景不计算合并结果，其余场景单独列出。
          </p>
          <Notice>{error || save.error}</Notice>
          {!!report.length && (
            <>
              {report.map(({ scene, run, failure }) => {
                const notice = failure || originStatus(scene, run).note;
                return notice ? (
                  <Notice key={scene.id} tone={failure ? 'error' : 'info'}>
                    {scene.name} · {notice}
                  </Notice>
                ) : null;
              })}
              <div className="wo-row spread sc-divider">
                <span className="wo-badge">
                  {demo ? '虚构示例' : '当前组织 ' + report[0].run.org} ·{' '}
                  {pack.name}
                </span>
                <button
                  disabled={!!save.busy}
                  className="wo-btn"
                  onClick={() =>
                    save.run('导出', () =>
                      saveSheets(
                        header,
                        briefSheets(report, header, mode, window),
                      ),
                    )
                  }
                >
                  <FileSpreadsheet size={14} />
                  导出本组 Excel
                </button>
              </div>
              {mode === 'calendar' ? (
                <>
                  <select
                    aria-label="筛选业务日程日期"
                    value={onDate}
                    className="wo-field"
                    onChange={(e) => pickDate(e.target.value)}
                  >
                    <option value="">全月 · {entries.length} 项</option>
                    {[...new Set(entries.map((x) => x.day))].map((d) => (
                      <option key={d}>{d}</option>
                    ))}
                  </select>
                  <Table
                    items={entries.filter((x) => !onDate || x.day === onDate)}
                    columns={[
                      '日期',
                      '依据',
                      '场景',
                      '单号 / 编码',
                      '业务对象',
                      ...(!demo ? ['本机待办'] : []),
                    ]}
                    render={(e) => [
                      e.day,
                      e.field,
                      e.scene.name,
                      e.bill,
                      e.title,
                      ...(!demo
                        ? [
                            <Link
                              className="wo-btn sm"
                              key="task"
                              to="/work/todos"
                              state={{
                                scope,
                                task: e.scene.name + ' · ' + e.bill,
                                due: e.day,
                              }}
                            >
                              <CalendarPlus size={13} />
                              跟进
                            </Link>,
                          ]
                        : []),
                    ]}
                  />
                </>
              ) : (
                <Table
                  items={report.flatMap(summarizeBrief)}
                  columns={[
                    '场景',
                    '日期口径',
                    '指标',
                    '计量口径',
                    '结果',
                    '记录',
                    '关注',
                    '未计入指标',
                    '来源情况',
                  ]}
                  render={(x) => [
                    x.name,
                    x.scope,
                    x.metric,
                    x.unit || '—',
                    x.formatted,
                    x.rows,
                    x.attention,
                    x.skipped,
                    x.status,
                  ]}
                />
              )}
              <p className="wo-sub">
                完整明细在本组 Excel
                中逐表列出。点击上方场景名可单独查询和跟进。
              </p>
            </>
          )}
        </div>
      </details>
    </Card>
  );
}
