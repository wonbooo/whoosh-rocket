import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Route, X } from 'lucide-react';
import { Card, SearchBox } from '../office/Common';
import {
  findWorkflows,
  workflowTeams,
  workflowLink,
  workflowsFor,
  type Workflow,
} from './flows';
import type { Scenario } from './definition';
import { scenarioPath, sections } from './sections';

export function FlowList() {
  const [query, search] = useState(''),
    [team, choose] = useState('');
  const visible = findWorkflows(team, query);
  return (
    <>
      <div className="wo-row spread">
        <div className="wo-row">
          <SearchBox
            value={query}
            onChange={search}
            placeholder="搜索流程、单据或场景"
          />
          <select
            aria-label="流程分类"
            className="wo-field"
            value={team}
            onChange={(e) => choose(e.target.value)}
          >
            <option value="">全部业务</option>
            {workflowTeams.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
          <span className="wo-sub">{visible.length} 条流程</span>
        </div>
        <span className="wo-sub">
          可以从任一步进入。各步单独查询，跨单据请先核对日期和单位。
        </span>
      </div>
      <div className="sc-list sc-flows">
        {visible.map((f) => (
          <Card key={f.id} className="sc-flow">
            <div className="wo-row spread">
              <span className="wo-badge">{f.team}</span>
              <span className="wo-sub">{f.steps.length} 步</span>
            </div>
            <h2>
              <Link to={workflowLink(f)}>
                {f.title}
                <ArrowRight size={15} />
              </Link>
            </h2>
            <p className="wo-sub">{f.note}</p>
            <ol>
              {f.steps.map((s, i) => (
                <li key={s.id}>
                  <Link to={workflowLink(f, i)} title={s.purpose}>
                    <b>{i + 1}</b>
                    {s.name}
                  </Link>
                </li>
              ))}
            </ol>
          </Card>
        ))}
      </div>
      {!visible.length && (
        <p className="wo-empty">
          没有匹配的流程，试试其他单据名称或切换到全部业务。
        </p>
      )}
    </>
  );
}

function Step({ flow, at }: { flow: Workflow; at: number }) {
  const step = flow.steps[at];
  return (
    <section className="sc-controls sc-step" aria-label="流程指引">
      <div className="wo-row spread">
        <div className="wo-row">
          <Link to="/work/scenes?tab=flows" className="wo-btn sm link">
            <Route size={14} />
            全部流程
          </Link>
          <strong>{flow.title}</strong>
          <span className="wo-badge">
            {at + 1} / {flow.steps.length}
          </span>
        </div>
        <div className="wo-row">
          {at > 0 && (
            <Link
              className="wo-btn sm"
              to={workflowLink(flow, at - 1)}
              aria-label={'上一步 ' + flow.steps[at - 1].name}
            >
              <ArrowLeft size={13} />
              上一步
            </Link>
          )}
          {at < flow.steps.length - 1 ? (
            <Link className="wo-btn sm primary" to={workflowLink(flow, at + 1)}>
              下一步 · {flow.steps[at + 1].name}
              <ArrowRight size={13} />
            </Link>
          ) : (
            <Link className="wo-btn sm" to="/work/scenes?tab=flows">
              返回流程列表
            </Link>
          )}
          <Link
            to={scenarioPath(step)}
            className="wo-btn sm link"
            aria-label="退出流程"
            title="退出流程"
          >
            <X size={15} />
          </Link>
        </div>
      </div>
      <p className="wo-sub">{flow.note}</p>
      <nav className="wo-row" aria-label="流程步骤">
        {flow.steps.map((s, i) => (
          <Link
            className="wo-btn sm"
            key={s.id}
            aria-current={at === i ? 'step' : undefined}
            to={workflowLink(flow, i)}
            title={sections[s.section][0] + ' · ' + s.purpose}
          >
            <span>{i + 1}</span>
            {s.name}
          </Link>
        ))}
      </nav>
      <p className="wo-sub">本步 · {step.purpose} 切换步骤后需单独查询。</p>
    </section>
  );
}

export function FlowGuide({
  scene,
  id,
}: {
  scene: Scenario;
  id: string | null;
}) {
  const list = workflowsFor(scene);
  const flow = list.find((f) => f.id === id);
  if (flow) return <Step flow={flow} at={flow.steps.indexOf(scene)} />;
  return (
    <div className="wo-row sc-related">
      <span className="wo-sub">
        <Route size={14} />
        相关流程
      </span>
      {list.map((f) => (
        <Link
          className="wo-btn sm link"
          key={f.id}
          to={workflowLink(f, f.steps.indexOf(scene))}
        >
          {f.title}
          <ArrowRight size={13} />
        </Link>
      ))}
    </div>
  );
}
