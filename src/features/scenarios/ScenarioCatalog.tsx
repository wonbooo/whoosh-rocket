import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import type { Scenario } from './definition';
import { sources } from './sources';
import { FlowList } from './FlowGuide';
import { workflows } from './flows';
import {
  ArrowRight,
  Route,
  Bookmark,
  ChevronRight,
  ClipboardCheck,
  Grid2X2,
  SearchCheck,
  Square,
} from 'lucide-react';
import { useKingdeeStore } from '@/store/useKingdeeStore';
import { Page, Card, Notice, SearchBox, Table } from '../office/Common';
import {
  editOffice,
  updateOffice,
  type Office,
  toggle,
  useOffice,
  message,
} from '../office/book';
import {
  businessForms,
  checkForm,
  type Coverage,
  type FormSummary,
} from './run';
import { businessSections, scenarios, searchable } from './registry';
import { scenarioPath, sectionPath, sections } from './sections';
import './scenes.css';

type Status = Coverage['state'] | 'idle' | 'issue' | 'all';
const names: Record<Status, string> = {
  all: '全部表单',
  sample: '有记录',
  empty: '未见记录',
  denied: '查询失败',
  unavailable: '结构不可读',
  issue: '字段待核',
  idle: '未检查',
};
function CoverageTable() {
  const online = useKingdeeStore((s) => !!s.sessionId && !!s.orgId);
  const access = useOffice((s) => s.book.availability);
  type Snapshot = Coverage & { when: string };
  const previous = useMemo(() => {
    const result: Record<string, Snapshot> = {};
    for (const item of access ?? []) {
      const spec = businessForms.find((s) => s.form === item.form);
      if (!item.state || !spec) continue;
      const blocked = new Set(item.blocked);
      result[item.form] = {
        state: item.state,
        when: item.when,
        issues: spec.scenes
          .filter((s) => blocked.has(s.id))
          .map((s) => ({ name: s.name, reason: '重新核对可查看字段详情' })),
      };
    }
    return result;
  }, [access]);
  const [recent, setResults] = useState<Record<string, Snapshot>>({}),
    [progress, show] = useState<{
      label: string;
      done: number;
      total: number;
    }>(),
    [filter, choose] = useState<Status>('all'),
    [search, setSearch] = useState(''),
    [error, fail] = useState('');
  const results = { ...previous, ...recent };
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  function stop() {
    controller.current?.abort();
    controller.current = null;
    show(undefined);
  }
  async function check(items: FormSummary[]) {
    if (controller.current) return;
    const c = new AbortController();
    const generation = useKingdeeStore.getState().generation;
    const changes: NonNullable<Office['availability']> = [];
    controller.current = c;
    fail('');
    try {
      for (const [i, spec] of items.entries()) {
        show({
          label:
            '正在核对 ' + (i + 1) + ' / ' + items.length + ' · ' + spec.label,
          done: i,
          total: items.length,
        });
        const value = await checkForm(spec, c.signal);
        if (c.signal.aborted) return;
        const when = new Date().toISOString();
        setResults((prev) => ({ ...prev, [spec.form]: { ...value, when } }));
        changes.push({
          form: spec.form,
          state: value.state,
          when,
          readable: value.state === 'sample' || value.state === 'empty',
          blocked: spec.scenes
            .filter((s) => value.issues.some((x) => x.name === s.name))
            .map((s) => s.id),
        });
      }
      if (changes.length && !c.signal.aborted) {
        show({
          label: '正在保存本批覆盖状态',
          done: items.length,
          total: items.length,
        });
        const touched = new Set(changes.map((c) => c.form));
        await updateOffice((b) => {
          b.availability = [
            ...changes.slice().reverse(),
            ...(b.availability ?? []).filter((s) => !touched.has(s.form)),
          ];
        }, generation);
      }
    } catch (e) {
      if (!c.signal.aborted) fail(message(e));
    } finally {
      if (controller.current === c) stop();
    }
  }
  const match = (k: Status, item: FormSummary) => {
    const data = results[item.form];
    return (
      k === 'all' ||
      (k === 'issue' ? !!data?.issues.length : (data?.state ?? 'idle') === k)
    );
  };
  const needle = search.toLowerCase().trim();
  const visible = businessForms.filter(
    (item) =>
      match(filter, item) &&
      [item.form, item.label, ...item.scenes.map((x) => x.name)]
        .join(' ')
        .toLowerCase()
        .includes(needle),
  );
  return (
    <Card
      title="当前组织的表单覆盖"
      sub="手动核对每张表的字段结构，最多读取一行组织内码。完成本批后更新可读筛选。仅保存覆盖状态，不保存业务记录。"
      action={
        <div className="wo-row">
          {progress ? (
            <button
              className="wo-btn"
              disabled={progress.done === progress.total}
              onClick={() => {
                stop();
                setResults({});
                fail('已停止，本批结果未保存，筛选沿用上次完整检查。');
              }}
            >
              <Square size={13} />
              停止核对
            </button>
          ) : (
            <button
              className="wo-btn primary"
              disabled={!online}
              onClick={() => check(businessForms)}
            >
              <SearchCheck size={15} />
              核对全部表单
            </button>
          )}
        </div>
      }
    >
      <div className="wo-stack">
        {!online && (
          <Notice tone="info">
            连接金蝶并选定组织后可以核对。离线时仍能搜索表单、浏览关联场景和查看示例。
          </Notice>
        )}
        <div className="sc-coverage">
          {(Object.keys(names) as Status[]).map((k) => (
            <button
              className="wo-btn"
              key={k}
              aria-pressed={filter === k}
              onClick={() => choose(k)}
            >
              {names[k]}
              <b>{businessForms.filter((x) => match(k, x)).length}</b>
            </button>
          ))}
        </div>
        {progress && (
          <div role="status">
            {progress.label}
            <progress
              className="sc-progress"
              value={progress.done}
              max={progress.total}
            />
          </div>
        )}
        <Notice>{error}</Notice>
        <div className="wo-row spread">
          <SearchBox
            placeholder="表单名称、编码或场景"
            value={search}
            onChange={setSearch}
          />
          <button
            className="wo-btn sm"
            disabled={!online || !!progress || !visible.length}
            onClick={() => check(visible)}
          >
            核对筛选结果（{visible.length}）
          </button>
        </div>
        <p className="wo-sub">
          有记录表示该组织可见原单。审核、作废、日期和子项条件可能使实际场景为空。未见记录仅代表本次查询范围。字段待核可与其他状态重叠。
        </p>
        <Table
          key={filter + search}
          columns={['表单', '核对结果', '关联场景', '操作']}
          identify={(i) => i.form}
          items={visible}
          size={12}
          render={(item) => {
            const result = results[item.form];
            return [
              <div key="form">
                {item.label}
                <div className="wo-sub">{item.form}</div>
              </div>,
              <div key="state">
                <span className="wo-badge">
                  {names[result?.state ?? 'idle']}
                </span>
                {result && (
                  <div className="wo-sub">
                    {recent[item.form] ? '本次' : '上次'} ·{' '}
                    {new Date(result.when).toLocaleString()}
                  </div>
                )}
                {result?.issues.length ? (
                  <details className="mt-1">
                    <summary>字段待核 · {result.issues.length}</summary>
                    {result.issues.map((x, i) => (
                      <div key={x.name + '-' + i} className="wo-sub">
                        {x.name} · {x.reason}
                      </div>
                    ))}
                  </details>
                ) : null}
              </div>,
              <details key="links">
                <summary>{item.scenes.length} 个场景</summary>
                <div className="flex flex-col gap-1">
                  {item.scenes.map((s) => (
                    <Link className="underline" to={scenarioPath(s)} key={s.id}>
                      {s.name}
                    </Link>
                  ))}
                </div>
              </details>,
              <button
                className="wo-btn sm"
                key="check"
                disabled={!online || !!progress}
                onClick={() => check([item])}
                aria-label={'核对' + item.label}
              >
                核对
              </button>,
            ];
          }}
        />
        <div className="wo-sub">
          目录覆盖已接入的业务表单。其他自定义表单可在数据分析中添加图表，输入表单编码核对字段。
        </div>
      </div>
    </Card>
  );
}
export default function ScenarioCatalog() {
  const [params] = useSearchParams();
  const [query, setQuery] = useState(''),
    [favorites, filter] = useState(false),
    [mode, show] = useState<'browse' | 'coverage' | 'flows'>(
      params.get('tab') === 'coverage'
        ? 'coverage'
        : params.get('tab') === 'flows'
          ? 'flows'
          : 'browse',
    );
  const saved = useOffice((s) => s.book.templates);
  const access = useOffice((s) => s.book.availability),
    available = useOffice((s) =>
      Boolean(s.book.availableOnly && s.book.availability?.length),
    );
  const coverage = useMemo(
    () => new Map(access?.map((item) => [item.form, item])),
    [access],
  );
  const readable = (scene: Scenario) =>
    scene.sources.every((id) => {
      const found = coverage.get(sources[id].form);
      return found?.readable && !found.blocked.includes(scene.id);
    });
  const needle = query.toLowerCase().trim();
  const visible = businessSections
    .map((s) => ({
      ...s,
      scenes: s.scenes.filter(
        (x) =>
          (!available || readable(x)) &&
          (!favorites || saved.includes(x.id)) &&
          (!needle || searchable(x).includes(needle)),
      ),
    }))
    .filter((s) => s.scenes.length);
  return (
    <Page
      title="业务场景总览"
      sub={
        businessSections.length +
        ' 个业务主题 · ' +
        scenarios.length +
        ' 个场景 · ' +
        businessForms.length +
        ' 张来源表单'
      }
      action={
        <Link className="wo-btn" to="/work/templates">
          模板中心
          <ArrowRight size={14} />
        </Link>
      }
    >
      <div className="wo-row spread">
        <div className="wo-row">
          <button
            className="wo-btn"
            aria-pressed={mode === 'browse'}
            onClick={() => show('browse')}
          >
            <Grid2X2 size={15} />
            浏览场景
          </button>
          <button
            className="wo-btn"
            aria-pressed={mode === 'flows'}
            onClick={() => show('flows')}
          >
            <Route size={15} />
            按流程查找 · {workflows.length}
          </button>
          <button
            className="wo-btn"
            aria-pressed={mode === 'coverage'}
            onClick={() => show('coverage')}
          >
            <ClipboardCheck size={15} />
            表单覆盖
          </button>
        </div>
        {mode === 'browse' && (
          <div className="wo-row">
            {!!access?.length && (
              <button
                className="wo-btn"
                aria-pressed={!!available}
                onClick={() =>
                  editOffice((b) => {
                    b.availableOnly = !b.availableOnly;
                  })
                }
              >
                {available ? '显示全部' : '仅已核对可读'} · {coverage.size}/
                {businessForms.length} 表已查
              </button>
            )}
            <SearchBox
              value={query}
              onChange={setQuery}
              placeholder="按业务、岗位或表单搜索"
            />
            <button
              className="wo-btn"
              aria-pressed={favorites}
              onClick={() => filter(!favorites)}
            >
              <Bookmark size={14} />
              已收藏
            </button>
          </div>
        )}
      </div>
      {mode === 'flows' && <FlowList />}
      <div hidden={mode !== 'coverage'}>
        <CoverageTable />
      </div>
      {mode === 'browse' && (
        <>
          <p className="wo-sub">
            {available && access?.length
              ? '仅显示所有来源均通过可读检查的场景。最近检查于 ' +
                new Date(access[0].when).toLocaleString() +
                '，权限或配置变化后请重新检查。'
              : '从具体业务进入，先看示例，再查询当前组织。点选分组可追到来源明细，常用场景可保存为看板。'}
          </p>
          <div className="sc-list">
            {visible.map(({ id, title, scenes }) => (
              <Card key={id} className="sc-catalog">
                <h2>
                  <Link
                    to={
                      needle || favorites || available
                        ? scenarioPath(scenes[0])
                        : sectionPath(id)
                    }
                  >
                    {title}
                  </Link>
                  <span className="wo-badge">{scenes.length} 个</span>
                </h2>
                <p className="wo-sub">{sections[id][1]}</p>
                <div>
                  {scenes.slice(0, 3).map((x) => (
                    <Jump key={x.id} scene={x} marked={saved.includes(x.id)} />
                  ))}
                  {scenes.length > 3 && (
                    <details>
                      <summary className="wo-sub py-2">
                        另有 {scenes.length - 3} 个场景
                      </summary>
                      {scenes.slice(3).map((x) => (
                        <Jump
                          key={x.id}
                          scene={x}
                          marked={saved.includes(x.id)}
                        />
                      ))}
                    </details>
                  )}
                </div>
              </Card>
            ))}
          </div>
          {!visible.length && (
            <p className="wo-empty">
              {favorites
                ? '还没有符合条件的收藏。点击场景右侧的书签即可收藏。'
                : '没有匹配的业务场景，试试单据名或岗位。'}
            </p>
          )}
        </>
      )}
    </Page>
  );
}
function Jump({
  scene,
  marked,
}: {
  scene: (typeof scenarios)[number];
  marked: boolean;
}) {
  return (
    <div className="sc-jump">
      <Link
        to={scenarioPath(scene)}
        title={scene.purpose}
        className="flex items-center gap-2 flex-1"
      >
        {scene.name}
        <ChevronRight size={13} />
      </Link>
      <button
        className="wo-btn sm link"
        aria-label={'收藏 ' + scene.name}
        aria-pressed={marked}
        onClick={() =>
          editOffice((d) => {
            d.templates = toggle(d.templates, scene.id);
          })
        }
      >
        <Bookmark size={13} fill={marked ? 'currentColor' : 'none'} />
      </button>
    </div>
  );
}
