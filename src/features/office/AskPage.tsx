import { findScenes } from '../scenarios/find';
import { scenarioPath } from '../scenarios/sections';
import { useState, useRef, useEffect, useMemo } from 'react';
import { questionRange } from '../scenarios/flowContext';
import { Link, useLocation } from 'react-router-dom';
import { Sparkles, ArrowRight } from 'lucide-react';
import { useBusinessDay } from '@/lib/useBusinessDay';
import { useKingdeeStore, connectionKey } from '@/store/useKingdeeStore';
import { useAction } from './useAction';
import { Card, Page, Notice } from './Common';
import { useOffice, updateOffice } from './book';
import { saveBoard } from './saveBoard';
import { copyText } from './files';
import { SettingsFields, Results } from '../insights/InsightBoard';
import {
  catalog,
  insightTitle,
  defaultSettings,
  subjects,
  type InsightSettings,
  type Subject,
} from '../insights/registry';
import { rangeFor } from '../insights/dates';
import { readData } from '../insights/read';
import { sampleData } from '../insights/sample';
import type { DataSet } from '../insights/lines';
import { AiAction } from './AiAction';
import {
  examples,
  insightsText,
  questionPrompt,
  parseSuggestion,
  planQuestion,
  summarySystem,
  validatePlan,
} from './questions';
function Description({ o, day }: { o: InsightSettings; day: string }) {
  try {
    const range = rangeFor(o, day);
    return (
      <span>
        {catalog[o.id].source} {range.from} 至 {range.to}{' '}
        {o.scope === 'all' ? '权限内全部组织' : '当前组织'}
      </span>
    );
  } catch {
    return <span>请核对日期范围</span>;
  }
}
export default function AskPage() {
  const { state } = useLocation();
  const scope = useKingdeeStore(connectionKey);
  const day = useBusinessDay();
  const [q, type] = useState<string>(() =>
      state?.scope === scope && typeof state?.question === 'string'
        ? state.question.slice(0, 100)
        : '',
    ),
    [o, set] = useState<InsightSettings | undefined>(() => {
      if (q)
        try {
          return planQuestion(q, day);
        } catch {
          return;
        }
    }),
    [ai, advice] = useState(''),
    [name, rename] = useState('');
  const [answer, give] = useState<{
    data: DataSet;
    options: InsightSettings;
    text: string;
    safe: string;
  }>();
  const [saved, save] = useState(''),
    [kind, from] = useState('本地识别');
  const { run, busy, error, setError } = useAction();
  const online = useKingdeeStore((s) => !!s.sessionId),
    requested = questionRange(q, day, o),
    plans = useOffice((s) => s.book.plans);
  const suggestions = useMemo(() => findScenes(q), [q]);
  const controller = useRef<AbortController | undefined>(undefined);
  useEffect(() => () => controller.current?.abort(), []);
  function reset() {
    controller.current?.abort();
    give(undefined);
    advice('');
    save('');
    setError('');
  }
  function plan(next: InsightSettings, source: string) {
    reset();
    set(next);
    from(source);
    rename(insightTitle(next) + ' · ' + day);
  }
  function local(query: string) {
    type(query);
    reset();
    set(undefined);
    void run('识别', () => {
      const matches = findScenes(query);
      if (
        matches[0] &&
        query.includes(matches[0].name) &&
        !questionRange(query, day).error
      )
        return;
      try {
        plan(planQuestion(query, day), '本地识别');
      } catch (e) {
        if (
          !matches.length ||
          questionRange(query, day).error ||
          !String(e).includes('暂时无法判断')
        )
          throw e;
      }
    });
  }
  async function execute(demo = false) {
    if (!o) return;
    reset();
    const ctl = new AbortController();
    controller.current = ctl;
    const options = validatePlan(demo ? defaultSettings(o.id) : o, day);
    const data = demo
      ? sampleData(options.id, day)
      : await readData(options, ctl.signal, { today: day });
    ctl.signal.throwIfAborted();
    give({ data, options, ...insightsText(data, options, day) });
  }
  return (
    <Page
      title="AI 智能问数"
      sub="先确认问题对应的查询范围，再读取明细。模型只建议条件和撰写摘要，所有指标都在本机核算。"
      action={
        <Link className="wo-btn" to="/work/reports">
          报表中心
          <ArrowRight size={15} />
        </Link>
      }
    >
      <Card
        title="想了解哪些数据？"
        sub="名称和编码可放在双引号中，例如“云杉”本月采购额。未识别的条件请在查询计划中补充。"
      >
        <form
          className="wo-stack"
          onSubmit={(e) => {
            e.preventDefault();
            local(q);
          }}
        >
          <textarea
            rows={2}
            className="wo-field w-full"
            placeholder={examples[0]}
            maxLength={320}
            disabled={!!busy}
            value={q}
            onChange={(e) => {
              type(e.target.value);
              reset();
              set(undefined);
            }}
          />
          <div className="wo-row">
            <button className="wo-btn primary" disabled={!q.trim() || !!busy}>
              <Sparkles size={14} />
              本地识别
            </button>
            <AiAction
              title="AI 理解问题"
              disabled={!q.trim() || !!busy}
              request={questionPrompt(q, day)}
              accept={(s) => plan(parseSuggestion(s, q, day), 'AI 建议')}
            />
            <select
              aria-label="手动选择主题"
              className="wo-field"
              disabled={!!busy}
              value={o?.id ?? ''}
              onChange={(e) => {
                type('');
                plan(defaultSettings(e.target.value as Subject), '手动选择');
              }}
            >
              <option value="" disabled>
                手动选择主题
              </option>
              {subjects.map((id) => (
                <option key={id} value={id}>
                  {catalog[id].name}
                </option>
              ))}
            </select>
          </div>
          <div className="wo-row">
            {examples.slice(0, 5).map((s) => (
              <button
                className="wo-btn sm"
                key={s}
                type="button"
                disabled={!!busy}
                onClick={() => local(s)}
              >
                {s}
              </button>
            ))}
          </div>
          <details>
            <summary className="wo-sub cursor-pointer">
              更多例句与常用问题
            </summary>
            <div className="wo-row mt-3">
              {examples.slice(5).map((s) => (
                <button
                  key={s}
                  type="button"
                  className="wo-btn sm"
                  disabled={!!busy}
                  onClick={() => local(s)}
                >
                  {s}
                </button>
              ))}
            </div>
          </details>
        </form>
        {!!suggestions.length && (
          <div className="wo-stack mt-3 sc-divider">
            <div className="wo-sub">
              本机匹配的业务场景 ·{' '}
              {requested.error ||
                (requested.range
                  ? '带入日期 ' +
                    requested.range.from +
                    ' 至 ' +
                    requested.range.to +
                    '，请核对日期字段。'
                  : '点击后确认查询范围，问题内容不会随链接传递。')}
            </div>
            <div className="wo-row">
              {!requested.error &&
                suggestions.map((s) => (
                  <Link
                    key={s.id}
                    className="wo-btn sm"
                    to={scenarioPath(s)}
                    state={{ questionRange: requested.range }}
                    title={s.purpose}
                  >
                    {s.name}
                    <ArrowRight size={13} />
                  </Link>
                ))}
            </div>
          </div>
        )}
      </Card>
      <Notice>{error}</Notice>
      {o && (
        <Card
          title={kind + ' · ' + insightTitle(o)}
          sub={<Description o={o} day={day} />}
        >
          <div className="wo-stack">
            <p className="wo-sub">{catalog[o.id].rule}</p>
            <fieldset disabled={!!busy}>
              <SettingsFields
                value={o}
                change={(v) => {
                  reset();
                  set(v);
                }}
              />
            </fieldset>
            <div className="wo-filter">
              <label className="wo-label">
                排行显示条数
                <input
                  className="wo-field w-24"
                  type="number"
                  min={1}
                  max={100}
                  value={o.limit ?? 12}
                  onChange={(e) => {
                    reset();
                    set({ ...o, limit: e.target.valueAsNumber || undefined });
                  }}
                />
              </label>
              <button
                className="wo-btn primary"
                disabled={!online || !!busy}
                onClick={() => run('查询', () => execute())}
              >
                {busy === '查询' ? '核算中…' : '确认并查询'}
              </button>
              <button
                className="wo-btn"
                disabled={!!busy}
                onClick={() => run('示例', () => execute(true))}
              >
                查看此主题默认示例
              </button>
              <button
                className="wo-btn"
                disabled={!online || !!busy}
                onClick={() =>
                  run(
                    '收藏',
                    async () => {
                      const options = validatePlan(o, day),
                        title = q.trim() || catalog[o.id].name;
                      await updateOffice((d) => {
                        d.plans = [
                          { title, options },
                          ...d.plans.filter((v) => v.title !== title),
                        ].slice(0, 150);
                      });
                    },
                    '已保存常用问题',
                  )
                }
              >
                保存常用问题
              </button>
              {busy === '查询' && (
                <button className="wo-btn" onClick={reset}>
                  停止
                </button>
              )}
            </div>
          </div>
        </Card>
      )}
      {answer && (
        <>
          <Card
            title={
              answer.data.demo
                ? '虚构示例 · 使用模板默认条件'
                : '核算摘要与关注项'
            }
            sub="仅呈现所选范围。排行和明细可在下方逐项核对。"
          >
            <p className="whitespace-pre-wrap text-sm leading-7">
              {answer.text}
            </p>
            {!answer.data.demo && (
              <>
                <div className="wo-row pt-3">
                  <button
                    className="wo-btn"
                    onClick={() =>
                      run('复制', () => copyText(answer.text), '已复制核算摘要')
                    }
                  >
                    复制摘要
                  </button>
                  {answer.data.rows.length > 0 && (
                    <AiAction
                      title="AI 解读聚合指标"
                      request={{ system: summarySystem, user: answer.safe }}
                      accept={advice}
                    />
                  )}
                  <input
                    aria-label="新看板名称"
                    className="wo-field"
                    maxLength={80}
                    value={name}
                    onChange={(e) => rename(e.target.value)}
                  />
                  <button
                    className="wo-btn primary"
                    disabled={!!busy}
                    onClick={() =>
                      run(
                        '保存',
                        async () =>
                          save(
                            await saveBoard(name, { insight: answer.options }),
                          ),
                        '已保存查询条件',
                      )
                    }
                  >
                    保存为看板
                  </button>
                  {saved && (
                    <Link
                      to={'/analysis/board?board=' + encodeURIComponent(saved)}
                      className="wo-btn"
                    >
                      打开看板
                    </Link>
                  )}
                </div>
                {ai && (
                  <div className="wo-kpi mt-3">
                    <b>模型建议 · 请与下方明细核对</b>
                    <p className="whitespace-pre-wrap mt-2">{ai}</p>
                  </div>
                )}
              </>
            )}
          </Card>
          <Results
            key={answer.data.at}
            data={answer.data}
            options={answer.options}
          />
        </>
      )}
      {!!plans.length && (
        <Card title="已保存的常用问题">
          {plans.map((p, n) => (
            <div className="wo-row spread" key={n}>
              <button
                className="wo-btn link"
                disabled={!!busy}
                onClick={() => {
                  type(p.title);
                  plan(p.options, '常用问题');
                }}
              >
                {p.title}
              </button>
              <button
                className="wo-btn sm"
                onClick={() =>
                  run('移除', () =>
                    updateOffice((d) => {
                      d.plans = d.plans.filter((v) => v.title !== p.title);
                    }),
                  )
                }
              >
                移除
              </button>
            </div>
          ))}
        </Card>
      )}
    </Page>
  );
}
