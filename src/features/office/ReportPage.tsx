import { CaseLink, FindBill } from '../management/Kit';
import BusinessBrief from '../scenarios/BusinessBrief';
import { useEffect, useState, useRef } from 'react';
import { ShareButton } from './ShareButton';
import { Link } from 'react-router-dom';
import { CalendarClock, Copy } from 'lucide-react';
import { useKingdeeStore } from '@/store/useKingdeeStore';
import { useBusinessDay } from '@/lib/useBusinessDay';
import { useAction } from './useAction';
import {
  Card,
  Page,
  Notice,
  Table,
  GridPreview,
  ExportView,
  SearchBox,
} from './Common';
import { useOffice, updateOffice } from './book';
import { copyText, textFile } from './files';
import { AiAction } from './AiAction';
import { summarySystem } from './questions';
import {
  reportNames,
  prepareReport,
  reportRange,
  reportText,
  reportSheets,
  archive,
  cycles,
  contents,
  type ReportName,
  type Report,
} from './reports';
import { useDecision } from '@/components/shared/useDecision';
import { move, addMonths } from '../insights/dates';
import { fmt } from '../insights/lines';
function ReportView({ report: r }: { report: Report }) {
  const area = useRef<HTMLDivElement>(null);
  const { run, error, busy } = useAction();
  const [ai, suggest] = useState(''),
    [open, toggle] = useState<number>();
  const text = reportText(r);
  return (
    <>
      <Card
        title={
          r.demo
            ? '虚构样例 · 不会归档'
            : r.unavailable.length
              ? '本次报告 · 部分来源缺失'
              : '本次报告'
        }
        sub="图片和 PDF 导出当前显示内容，Excel 包含完整指标和可用来源明细。本机归档仅保存核算摘要。"
      >
        <div className="wo-row">
          <ExportView
            title={r.title}
            target={area}
            sheets={() => reportSheets(r, ai)}
          />
          <button
            className="wo-btn"
            onClick={() => run('复制', () => copyText(text), '已复制摘要')}
          >
            <Copy size={14} />
            复制摘要
          </button>
          {!r.demo && (
            <>
              <ShareButton text={text} context={r.title} />
              <button
                className="wo-btn"
                disabled={!!busy}
                onClick={() =>
                  run('归档', () => archive(r), '已保存在本机归档')
                }
              >
                归档摘要
              </button>
              <AiAction
                title="AI 撰写摘要"
                disabled={!!r.unavailable.length}
                request={{ system: summarySystem, user: r.safe }}
                accept={suggest}
              />
            </>
          )}
        </div>
        <Notice>{error}</Notice>
      </Card>
      <div className="wo-stack" ref={area} data-guide="report-view">
        <Card
          title={r.title}
          sub={
            '生成于 ' +
            new Date(r.at).toLocaleString() +
            ' · ' +
            r.blocks.length +
            ' 个统计分组'
          }
        >
          <Notice tone="info">
            {r.warnings.length ? '来源与限制 ' + r.warnings.join(' · ') : ''}
          </Notice>
          {ai && (
            <div className="wo-kpi">
              <b>模型摘要 · 待人工核对</b>
              <p className="whitespace-pre-wrap">{ai}</p>
            </div>
          )}
        </Card>
        {r.blocks.map((b, n) => (
          <Card
            key={n}
            title={b.title}
            sub={b.rule}
            action={
              b.sheet &&
              !b.actions && (
                <button
                  className="wo-btn sm"
                  data-no-export=""
                  onClick={() => toggle(open === n ? undefined : n)}
                >
                  {open === n ? '收起明细' : '查看依据'}
                </button>
              )
            }
          >
            {b.stats && (
              <div className="wo-kpis mb-3">
                {b.stats.metrics.map((m) => (
                  <div key={m.name} className="wo-kpi">
                    <div className="wo-sub">{m.name}</div>
                    <strong>{fmt(m.value, 2)}</strong> {m.unit}
                  </div>
                ))}
              </div>
            )}
            <p className="whitespace-pre-wrap leading-7">
              {b.stats
                ? b.statement.split('\n').slice(1).join('\n')
                : b.statement}
            </p>
            {b.actions && b.actions.length > 0 && (
              <Table
                items={b.actions}
                columns={['风险', '建议岗位', '跟进建议', '原单', '操作']}
                render={(a, i) => [
                  a.risk,
                  a.role,
                  a.step,
                  <FindBill value={a.bill ?? ''} example={r.demo} />,
                  <div className="wo-row" data-no-export="">
                    <Link className="wo-btn sm" to={a.route}>
                      核对
                    </Link>
                    <CaseLink
                      origin={{
                        type: '预警',
                        key: JSON.stringify([r.title, a.risk, i]),
                        title: a.risk,
                        evidence: a.step,
                        day: r.period.to,
                        demo: r.demo,
                        bill: a.bill,
                      }}
                    />
                  </div>,
                ]}
              />
            )}
            {!b.actions && b.sheet && (!b.stats || open === n) && (
              <GridPreview data={b.sheet.rows} limit={12} />
            )}
            {open === n && b.traces && (
              <>
                <h3 className="wo-h2 mt-3">凭证核对</h3>
                <GridPreview data={b.traces.rows} />
              </>
            )}
          </Card>
        ))}
      </div>
    </>
  );
}
export default function ReportPage() {
  const day = useBusinessDay(),
    online = useKingdeeStore((s) => !!s.sessionId),
    book = useOffice((s) => s.book);
  const [name, choose] = useState<ReportName>('月报'),
    [period, change] = useState(reportRange('月报', day));
  const [source, pick] = useState<'receive' | 'instock'>('instock'),
    [grace, set] = useState(2),
    [q, query] = useState('');
  const [progress, step] = useState('');
  const [report, load] = useState<Report>(),
    [selected, view] = useState('');
  const { busy, run, error } = useAction(),
    decision = useDecision();
  const ctl = useRef<AbortController | undefined>(undefined);
  const scores = ['到货及时率', '供应商月度评价'].includes(name);
  useEffect(() => () => ctl.current?.abort(), []);
  const generate = async (demo = false) => {
    step('');
    const c = new AbortController();
    ctl.current = c;
    load(undefined);
    if (!period.from || !period.to) throw new Error('请填写日期');
    if (scores && (!Number.isInteger(grace) || grace < 0 || grace > 30))
      throw new Error('请填写 0 至 30 天的整数宽限期');
    const d = await prepareReport(
      { name, period, demo, today: day, source, grace, progress: step },
      c.signal,
    );
    c.signal.throwIfAborted();
    load(d);
  };
  const month = period.from.slice(0, 7);
  const previous = book.reports.find((s) => s.title === selected);
  return (
    <Page
      title="报表中心"
      sub="按业务周期汇总采购、履约与质量。保留指标口径、未完成项和来源凭证，便于复核后分享。"
      action={
        <Link className="wo-btn" to="/work/ask">
          智能问数
        </Link>
      }
    >
      {decision.dialog}
      <BusinessBrief mode="report" />
      <Card title="选择报告" sub={contents[name]}>
        <fieldset
          className="wo-stack"
          disabled={!!busy}
          data-help-screen={report ? 'report-ready' : 'report-start'}
          data-help-detail={scores ? 'scores' : 'standard'}
        >
          <div className="wo-row">
            {reportNames.map((n) => (
              <button
                className="wo-btn"
                key={n}
                aria-pressed={name === n}
                onClick={() => {
                  choose(n);
                  change(reportRange(n, day));
                  load(undefined);
                }}
              >
                {n}
              </button>
            ))}
          </div>
          <div className="wo-filter">
            {name.endsWith('日报') || name.endsWith('周报') ? (
              <label className="wo-label">
                截至日期
                <input
                  className="wo-field"
                  type="date"
                  max={day}
                  value={period.to}
                  onChange={(e) => {
                    const v = e.target.value;
                    change(v ? reportRange(name, v) : { from: '', to: '' });
                    load(undefined);
                  }}
                />
              </label>
            ) : (
              <label className="wo-label">
                报告月份
                <input
                  type="month"
                  className="wo-field"
                  min={scores ? addMonths(day, -5).slice(0, 7) : '2000-01'}
                  max={day.slice(0, 7)}
                  value={month}
                  onChange={(e) => {
                    const v = e.target.value;
                    if (!v) change({ from: '', to: '' });
                    else {
                      const from = v + '-01';
                      change({
                        from,
                        to:
                          v === day.slice(0, 7)
                            ? day
                            : move(addMonths(from, 1), -1),
                      });
                    }
                    load(undefined);
                  }}
                />
              </label>
            )}
            {scores && (
              <>
                <label className="wo-label">
                  及时率来源
                  <select
                    value={source}
                    className="wo-field"
                    onChange={(e) => {
                      pick(e.target.value as typeof source);
                      load(undefined);
                    }}
                  >
                    <option value="instock">入库单</option>
                    <option value="receive">收料单</option>
                  </select>
                </label>
                <label className="wo-label">
                  宽限天数
                  <input
                    type="number"
                    min={0}
                    max={30}
                    className="wo-field"
                    value={Number.isNaN(grace) ? '' : grace}
                    onChange={(e) => {
                      set(e.target.valueAsNumber);
                      load(undefined);
                    }}
                  />
                </label>
              </>
            )}
            <button
              className="wo-btn primary"
              disabled={!online || !period.from || period.to > day}
              onClick={() => run('生成', () => generate())}
            >
              {busy === '生成' ? progress || '查询核算中…' : '生成报告'}
            </button>
            {!scores && (
              <button
                className="wo-btn"
                disabled={!period.from}
                onClick={() => run('演示', () => generate(true))}
              >
                查看虚构示例
              </button>
            )}
          </div>
        </fieldset>
        {busy === '生成' && (
          <button className="wo-btn" onClick={() => ctl.current?.abort()}>
            停止
          </button>
        )}
        <Notice>{error}</Notice>
      </Card>
      {report && <ReportView report={report} key={report.at} />}
      <Card
        title="自动生成"
        sub="按当前账号保存。启用后在应用运行并已连接时，自动汇总上一自然日、上一整周或上月。经营报告额外读取对照期、库存及当前往来。每期保留一份本机摘要，不调用模型或自动外发。"
        action={<CalendarClock size={19} />}
      >
        <div className="wo-row">
          {cycles.map((v) => (
            <label key={v} className="wo-btn">
              <input
                type="checkbox"
                disabled={!online || !!busy}
                checked={book.schedule.includes(v)}
                onChange={(e) => {
                  const enabled = e.target.checked;
                  void run('保存', () =>
                    updateOffice((b) => {
                      b.schedule = enabled
                        ? [...new Set([...b.schedule, v])]
                        : b.schedule.filter((i) => i !== v);
                    }),
                  );
                }}
              />
              {v}
            </label>
          ))}
        </div>
        {book.schedule.map((v) => (
          <Notice key={v}>
            {book.updated['report-error-' + v] &&
              v + '自动生成失败 · ' + book.updated['report-error-' + v]}
          </Notice>
        ))}
      </Card>
      <Card
        title={'本机归档 · ' + book.reports.length}
        sub="保留最近 120 份摘要。同一报告周期再次归档会更新已有摘要。"
        action={<SearchBox value={q} onChange={query} placeholder="查找报告" />}
      >
        <Table
          items={book.reports.filter((r) => r.title.includes(q))}
          columns={['报告', '生成时间', '操作']}
          render={(r) => [
            r.title,
            new Date(r.at).toLocaleString(),
            <div className="wo-row">
              <button className="wo-btn sm" onClick={() => view(r.title)}>
                阅读
              </button>
              <button
                className="wo-btn sm"
                onClick={() => textFile(r.title + '.txt', r.text)}
              >
                导出文本
              </button>
              <ShareButton text={r.text} context={r.title} />
              <button
                className="wo-btn sm"
                onClick={() =>
                  run('删除', async () => {
                    if (await decision.confirm('删除这份本机归档摘要？'))
                      await updateOffice((b) => {
                        b.reports = b.reports.filter(
                          (v) => v.at !== r.at || v.title !== r.title,
                        );
                      });
                  })
                }
              >
                删除
              </button>
            </div>,
          ]}
        />
        {previous && (
          <div className="wo-kpi mt-4">
            <div className="wo-row spread">
              <h3>{previous.title}</h3>
              <button className="wo-btn" onClick={() => view('')}>
                收起
              </button>
            </div>
            <p className="mt-3 whitespace-pre-wrap leading-7">
              {previous.text}
            </p>
          </div>
        )}
      </Card>
    </Page>
  );
}
