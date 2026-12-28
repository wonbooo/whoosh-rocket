import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown, ArrowUpRight, Search, X } from 'lucide-react';
import { problems, type Explanation } from './knowledge';
import { goals } from './tasks';
import { termResults, problemResults } from './suggestions';

export function GuideSearch({
  query,
  change,
  label,
}: {
  query: string;
  change: (s: string) => void;
  label: string;
}) {
  return (
    <div className="learn-search">
      <Search size={17} aria-hidden />
      <input
        aria-label={label}
        type="text"
        value={query}
        placeholder={label}
        onChange={(e) => change(e.target.value)}
        autoComplete="off"
        maxLength={90}
      />
      {query && (
        <button
          type="button"
          onClick={(e) => {
            change('');
            e.currentTarget.parentElement?.querySelector('input')?.focus();
          }}
          aria-label="清除搜索"
        >
          <X size={16} />
        </button>
      )}
    </div>
  );
}
export function TermCard({ term }: { term: Explanation }) {
  return (
    <article className="learn-term">
      <h3>{term.name}</h3>
      <p>{term.meaning}</p>
      <small>{term.example}</small>
    </article>
  );
}
export function ProblemCard({
  problem,
  here = '',
  onGo,
  open = false,
}: {
  problem: (typeof problems)[number];
  here?: string;
  onGo?: () => void;
  open?: boolean;
}) {
  const [show, set] = useState(open);
  const [title, first, follow, path] = problem;
  const goal = goals.find((v) => v.path === path);
  const label =
    goal?.label ??
    (
      {
        '/diagnostics': '本机诊断',
        '/work/guide': '新手练习',
        '/work/guide/receipt': '模拟核对回执',
        '/work/guide/tasks': '按任务找功能',
        '/work/accuracy': '数据准确性核对',
      } as Record<string, string>
    )[path];
  return (
    <details
      className="learn-problem"
      open={show}
      onToggle={(e) => set(e.currentTarget.open)}
    >
      <summary>
        {title}
        <ChevronDown size={16} />
      </summary>
      <div>
        <strong>{first}</strong>
        <p>{follow}</p>
        {path.split('?')[0] !== here && (
          <Link
            className="learn-link"
            to={path}
            onClick={onGo}
            state={{ startGuide: !path.startsWith('/work/guide') }}
          >
            去{label || '对应页面'}
            <ArrowUpRight size={14} />
          </Link>
        )}
      </div>
    </details>
  );
}
export function PocketHelp({
  path,
  terms,
  close,
}: {
  path: string;
  terms: boolean;
  close: () => void;
}) {
  const [q, set] = useState('');
  const entries = terms ? termResults(q) : [];
  const issues = terms ? [] : problemResults(q);
  const shortcuts = terms
    ? ['账套', '物料编码', '预检', '回执', '可用量', '含税价']
    : ['下载', '连接', '导入', '权限', '红色', '断网'];
  const list = terms ? entries : issues;
  return (
    <div className="learn-pocket">
      <GuideSearch
        label={terms ? '搜名词，例如「分录」' : '描述问题，例如「下载没反应」'}
        query={q}
        change={set}
      />
      <div className="learn-chips">
        {shortcuts.map((v) => (
          <button
            type="button"
            onClick={() => set(q === v ? '' : v)}
            key={v}
            aria-pressed={v === q}
          >
            {v}
          </button>
        ))}
      </div>
      <div
        className="learn-pocket-results"
        key={q}
        tabIndex={0}
        aria-label={terms ? '名词解释列表' : '常见问题列表'}
      >
        {!list.length && (
          <p className="learn-quiet">
            暂时没找到。试试一个短词，例如「{terms ? '单号' : '导入'}」。
          </p>
        )}
        {terms
          ? entries.map((v) => <TermCard key={v.name} term={v} />)
          : issues.map((v, i) => (
              <ProblemCard
                key={v[0]}
                problem={v}
                here={path}
                onGo={close}
                open={issues.length === 1 || (!!q && i === 0)}
              />
            ))}
      </div>
    </div>
  );
}
