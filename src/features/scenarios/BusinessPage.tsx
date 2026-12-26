import { Link, useSearchParams, useNavigate } from 'react-router-dom';
import { ArrowLeft, Layers } from 'lucide-react';
import { Page } from '../office/Common';
import { sectionOf, sections, scenarioPath } from './sections';
import { inSection } from './registry';
import { FlowGuide } from './FlowGuide';
import { workflowsFor } from './flows';
import ScenarioPanel from './ScenarioPanel';
import './scenes.css';

export default function BusinessPage({ id }: { id?: string }) {
  const [params] = useSearchParams(),
    navigate = useNavigate();
  const section = sectionOf(id);
  if (!section)
    return (
      <Page title="未找到业务主题">
        <Link to="/work/scenes" className="wo-btn">
          查看全部场景
        </Link>
      </Page>
    );
  const list = inSection(section);
  const scene = list.find((x) => x.id === params.get('scene')) ?? list[0];
  const [title, sub] = sections[section];
  const flow = workflowsFor(scene).find((f) => f.id === params.get('flow'));
  return (
    <Page
      title={title}
      sub={sub}
      action={
        <div className="wo-row">
          <Link className="wo-btn" to="/work/scenes">
            <ArrowLeft size={14} />
            场景总览
          </Link>
          <Link className="wo-btn" to="/work/templates">
            <Layers size={14} />
            模板中心
          </Link>
        </div>
      }
    >
      {flow ? (
        <FlowGuide scene={scene} id={flow.id} />
      ) : (
        <nav
          className="sc-nav"
          aria-label={title + '场景'}
          data-guide="scenarios"
        >
          <label className="sc-mobile-picker wo-label">
            切换业务场景 · {list.length} 个
            <select
              className="wo-field"
              value={scene.id}
              onChange={(e) => {
                const target = list.find((x) => x.id === e.target.value);
                if (target) navigate(scenarioPath(target));
              }}
            >
              {list.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
          </label>
          {list.map((x) => (
            <Link
              className="wo-btn"
              aria-current={scene.id === x.id ? 'page' : undefined}
              key={x.id}
              to={scenarioPath(x)}
              title={x.purpose}
            >
              {x.name}
            </Link>
          ))}
        </nav>
      )}
      <ScenarioPanel initial={{ id: scene.id }} />
      {!flow && <FlowGuide scene={scene} id={null} />}
    </Page>
  );
}
