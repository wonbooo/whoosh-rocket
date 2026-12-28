import { useState, lazy, Suspense, useEffect } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  BookOpenCheck,
  ChartColumn,
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  Clock3,
  FileSpreadsheet,
  GraduationCap,
  LayoutGrid,
  LifeBuoy,
  Map,
  ReceiptText,
  RotateCcw,
  ShieldCheck,
  Truck,
} from 'lucide-react';
import { groups } from '../office/routes';
import { pageGuide } from './topics';
import {
  lessons,
  coursePath,
  finished,
  findLesson,
  hideWelcome,
  resetProgress,
  useCourse,
} from './course';
import { goals } from './tasks';
import { glossary } from './knowledge';
import { matchHelp } from './matchHelp';
import { helpTopics } from './helpLinks';
import { suggestions } from './suggestions';
import { GuideSearch, TermCard, ProblemCard } from './Support';
import './guide.css';
const LessonPage = lazy(() => import('./LessonPage'));
const icons = [
  ClipboardList,
  FileSpreadsheet,
  Truck,
  ReceiptText,
  ChartColumn,
  ShieldCheck,
];
const tabs = [
  ['', '新手练习', GraduationCap],
  ['tasks', '按任务找功能', Map],
  ['terms', '名词解释', BookOpen],
  ['problems', '遇到问题', LifeBuoy],
  ['pages', '全部功能', LayoutGrid],
] as const;
const pages = groups.flatMap((g) =>
  g.links
    .filter((t) => t.to !== '/work/guide')
    .map((t) => {
      const topic = pageGuide(t.to);
      return {
        ...t,
        group: g.name || '工作台',
        intro: topic.intro,
        search: [
          g.name,
          t.label,
          topic.intro,
          ...topic.steps.flatMap((s) => s.slice(0, 2) as string[]),
        ],
      };
    }),
);
const subjects = [...new Set(pages.map((t) => t.group))];
const practiceTopics = [...new Set(glossary.map((t) => t.category))];
const stages = [...new Set(goals.map((t) => t.needs))];
function Chips({
  items,
  value,
  set,
  label,
}: {
  items: string[];
  value: string;
  set: (s: string) => void;
  label: string;
}) {
  return (
    <div className="learn-chips" role="group" aria-label={label}>
      {['', ...items].map((v) => (
        <button
          key={v}
          type="button"
          aria-pressed={value === v}
          onClick={() => set(v)}
        >
          {v || '全部'}
        </button>
      ))}
    </div>
  );
}
function Track() {
  const { progress, hidden, current, count, temporary } = useCourse();
  const [confirm, ask] = useState(false);
  const next = current ?? lessons[0],
    step = progress.steps[next.id] ?? 0;
  return (
    <>
      <div className="learn-hero">
        <div className="learn-hero-main">
          <div className="learn-kicker">
            <ShieldCheck size={16} />
            使用虚构资料，无需登录
          </div>
          <h2>
            {!current
              ? '六个入门任务已完成'
              : step
                ? '继续上次的练习'
                : count
                  ? '下一课 · ' + next.name
                  : next.id === 'order'
                    ? '从一笔采购开始'
                    : '入门练习 · ' + next.name}
          </h2>
          <p>
            {!current
              ? '需要时重新练习，或按任务查找实际功能。'
              : step
                ? next.name + ' · 下一步是「' + next.steps[step] + '」。'
                : next.task}
          </p>
          <div className="wo-row">
            {current ? (
              <Link className="wo-btn primary" to={coursePath(current)}>
                {step ? '继续练习' : '开始练习'}
                <ArrowRight size={16} />
              </Link>
            ) : (
              <Link className="wo-btn primary" to="/work/guide/tasks">
                按任务找功能
                <ArrowRight size={16} />
              </Link>
            )}
            <span className="learn-kicker">
              <BookOpenCheck size={15} />
              已完成 {count} / {lessons.length} 课
            </span>
          </div>
        </div>
        {current && (
          <ol aria-label="本课学习顺序">
            {current.steps.map((text, i) => (
              <li
                key={text}
                data-state={
                  i < step ? 'done' : i === step ? 'current' : 'later'
                }
              >
                <span>{i < step ? <CheckCircle2 size={16} /> : i + 1}</span>
                {text}
              </li>
            ))}
          </ol>
        )}
      </div>
      <div className="wo-row spread">
        <h2 className="learn-title">选择想练的任务</h2>
        <span className="wo-sub">可以跳着学，做错了有提示。</span>
      </div>
      <div className="learn-cards">
        {lessons.map((l, i) => {
          const n = progress.steps[l.id] || 0,
            complete = finished(progress, l),
            Icon = icons[i];
          return (
            <Link
              key={l.id}
              to={coursePath(l)}
              className="learn-card learn-course"
            >
              <div className="wo-row spread">
                <Icon className="learn-accent" size={21} />
                <small>
                  {complete ? (
                    <>
                      <CheckCircle2 size={14} />
                      已完成
                    </>
                  ) : n ? (
                    '已通过 ' + n + ' / ' + l.steps.length + ' 步'
                  ) : (
                    <>
                      <Clock3 size={13} />约 {l.minutes} 分钟
                    </>
                  )}
                </small>
              </div>
              <strong>{l.name}</strong>
              <p>{l.task}</p>
              <div className="learn-segments" aria-hidden>
                {l.steps.map((k, j) => (
                  <i key={k} data-done={j < n} />
                ))}
              </div>
              <span className="learn-link">
                {complete ? '查看小结' : n ? '继续这课' : '开始练习'}
                <ChevronRight size={14} />
              </span>
            </Link>
          );
        })}
      </div>
      <div className="learn-foot">
        <p>
          进度{temporary ? '只能在本次打开时保留' : '保存在这台设备上'}
          ，只记录课程和通过的步数。按 F1 可以随时查看当前页的说明。
        </p>
        <div className="wo-row">
          <button
            type="button"
            className="wo-btn sm"
            onClick={() => hideWelcome(!hidden)}
          >
            {hidden ? '恢复首页新手提示' : '收起首页新手提示'}
          </button>
          {(progress.recent || count > 0) && !confirm && (
            <button
              className="wo-btn sm"
              type="button"
              onClick={() => ask(true)}
            >
              <RotateCcw size={14} />
              重置学习进度
            </button>
          )}
          {confirm && (
            <div
              className="wo-row"
              role="group"
              aria-label="确认清除本机练习进度"
            >
              <span>清空这台设备上的练习进度？业务资料不受影响。</span>
              <button
                type="button"
                className="wo-btn sm"
                onClick={() => ask(false)}
              >
                取消
              </button>
              <button
                type="button"
                className="wo-btn sm danger"
                onClick={() => {
                  resetProgress();
                  ask(false);
                }}
              >
                确认清空练习进度
              </button>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
function GoalCard({ item }: { item: (typeof goals)[number] }) {
  const lesson = findLesson(item.practice);
  return (
    <article className="learn-card">
      <small>
        {item.needs} · {item.label}
      </small>
      <strong>{item.name}</strong>
      <p>{item.start}</p>
      <div className="learn-bottom-actions">
        <Link
          className="learn-link"
          state={{
            startGuide: true,
            orderEntry: item.practice === 'excel' ? 'excel' : undefined,
          }}
          to={item.path}
        >
          打开并看引导
          <ArrowUpRight size={14} />
        </Link>
        {lesson && (
          <Link className="wo-btn sm" to={coursePath(lesson)}>
            先模拟练习
          </Link>
        )}
      </div>
    </article>
  );
}
function Section({ title, count }: { title: string; count: number }) {
  return (
    <h2 className="learn-title">
      {title} <span className="wo-sub">{count} 项</span>
    </h2>
  );
}
export default function GuidePage() {
  const { id } = useParams();
  const lesson = findLesson(id);
  if (lesson)
    return (
      <Suspense
        fallback={
          <div className="wo-wrap" role="status">
            正在准备模拟练习…
          </div>
        }
      >
        <LessonPage key={lesson.id} lesson={lesson} />
      </Suspense>
    );
  const tab = tabs.find((v) => v[0] === id)?.[0] || '';
  return <Hub key={tab} tab={tab} />;
}
function Hub({ tab }: { tab: string }) {
  const [params] = useSearchParams();
  const specific = params.get('help') ?? '';
  const [query, search] = useState(() =>
    Object.hasOwn(helpTopics, specific) ? helpTopics[specific] : '',
  );
  const [filter, choose] = useState('');
  const q = query.trim();
  const { first, actions, issues, terms, courses } = suggestions(
    q,
    tab,
    filter,
    specific,
  );
  const includeText =
    !actions.length && !issues.length && !courses.length && !terms.length;
  const entries =
    q || tab === 'pages'
      ? pages.filter(
          (v) =>
            (q || !filter || filter === v.group) &&
            matchHelp(q, includeText ? v.search : [v.label, v.intro]),
        )
      : [];
  const resultCount =
    actions.length +
    issues.length +
    terms.length +
    entries.length +
    courses.length;
  const title = tabs.find((t) => t[0] === tab)![1];
  const clear = () => {
    search('');
    choose('');
  };
  const termSection = !!terms.length && (
    <>
      <Section title="名词解释" count={terms.length} />
      <div className="learn-cards">
        {terms.map((v) => (
          <TermCard key={v.name} term={v} />
        ))}
      </div>
    </>
  );
  const issueSection = !!issues.length && (
    <>
      <Section title="遇到问题" count={issues.length} />
      <div key={q} className="learn-faq">
        {issues.map((v, i) => (
          <ProblemCard
            key={v[0]}
            problem={v}
            open={
              (first === 'problems' && i === 0) ||
              (issues.length === 1 &&
                !actions.length &&
                !courses.length &&
                !terms.length)
            }
          />
        ))}
      </div>
    </>
  );

  useEffect(() => {
    const heading = document.querySelector<HTMLElement>(
      '[data-guide="hub-title"]',
    );
    if (heading && heading.getBoundingClientRect().top < 60)
      heading.scrollIntoView?.({ block: 'start' });
  }, [tab]);
  return (
    <div className="wo-wrap learn-shell">
      <header className="learn-head">
        <div>
          <h1 data-guide="hub-title" className="wo-title">
            使用指南
          </h1>
          <p>想先试一遍，还是直接找工作中要用的功能？</p>
        </div>
        <div data-guide="hub-search">
          <GuideSearch
            label="搜任务、名词或问题，例如「怎么下单」"
            query={query}
            change={search}
          />
        </div>
      </header>
      <nav className="learn-tabs" aria-label="学习与帮助">
        {tabs.map(([v, label, Icon]) => (
          <Link
            key={v}
            aria-current={!q && tab === v ? 'page' : undefined}
            to={'/work/guide' + (v ? '/' + v : '')}
            onClick={clear}
          >
            <Icon size={16} />
            {label}
          </Link>
        ))}
      </nav>
      <div data-guide="hub-results" className="wo-stack">
        {!q && !tab && <Track />}
        {!!q && (
          <div className="wo-row spread">
            <p role="status">找到 {resultCount} 项相关帮助</p>
            <button type="button" className="wo-btn sm" onClick={clear}>
              清除搜索
            </button>
          </div>
        )}
        {!q && tab === 'tasks' && (
          <>
            <p className="learn-muted">
              点「打开并看引导」会进入实际页面。想先练手，可以选「先模拟练习」。
            </p>
            <Chips
              label="按使用条件筛选"
              items={stages}
              set={choose}
              value={filter}
            />
          </>
        )}
        {!q && tab === 'terms' && (
          <Chips
            label="名词分类"
            items={practiceTopics}
            set={choose}
            value={filter}
          />
        )}
        {!q && tab === 'pages' && (
          <Chips
            label="指南分类"
            items={subjects}
            set={choose}
            value={filter}
          />
        )}
        {q && resultCount === 0 && (
          <section className="wo-card learn-miss">
            <h2>没找到对应的内容</h2>
            <p>
              换成一个短词试试，例如「导入」「库存」「回执」。搜索里不用填账号、密码或真实单号。
            </p>
            <div className="learn-chips">
              {['下单', '导入', '库存', '回执', '下载'].map((word) => (
                <button type="button" key={word} onClick={() => search(word)}>
                  {word}
                </button>
              ))}
            </div>
          </section>
        )}
        {first === 'terms' && termSection}
        {first === 'problems' && issueSection}
        {!!courses.length && (
          <>
            <Section title="模拟练习" count={courses.length} />
            <div className="learn-cards">
              {courses.map((c) => (
                <Link className="learn-page" key={c.id} to={coursePath(c)}>
                  <GraduationCap size={19} />
                  <span>
                    {c.name}
                    <small>约 {c.minutes} 分钟 · 不用账号</small>
                  </span>
                  <ArrowRight size={15} />
                </Link>
              ))}
            </div>
          </>
        )}
        {!!actions.length && (
          <>
            <Section title="按任务找功能" count={actions.length} />
            <div className="learn-cards">
              {actions.map((v) => (
                <GoalCard key={v.name} item={v} />
              ))}
            </div>
          </>
        )}
        {first !== 'problems' && issueSection}
        {first !== 'terms' && termSection}
        {!!entries.length && (
          <>
            <Section title={q ? '相关页面' : title} count={entries.length} />
            {subjects.map((s) => {
              const links = entries.filter((v) => v.group === s);
              return (
                !!links.length && (
                  <section key={s}>
                    <h3 className="learn-subject">{s}</h3>
                    <div className="learn-cards">
                      {links.map(({ to, label, icon: Icon, intro }) => (
                        <Link
                          to={to}
                          state={{ startGuide: true }}
                          key={to}
                          className="learn-page"
                        >
                          <Icon size={18} />
                          <span>
                            {label}
                            <small>{intro}</small>
                          </span>
                          <ArrowUpRight size={15} />
                        </Link>
                      ))}
                    </div>
                  </section>
                )
              );
            })}
          </>
        )}
      </div>
    </div>
  );
}
