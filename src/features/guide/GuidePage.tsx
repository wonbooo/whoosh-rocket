import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, BookOpen, Compass } from 'lucide-react';
import { groups } from '../office/routes';
import { Page, SearchBox } from '../office/Common';
import { pageGuide } from './topics';

const groupList = groups.map((g) => ({
  name: g.name || '工作台',
  links: g.links
    .filter((l) => l.to !== '/work/guide')
    .map((link) => {
      const { intro, steps } = pageGuide(link.to);
      return {
        ...link,
        intro,
        search: [link.label, intro, ...steps.flat()].join(' ').toLowerCase(),
      };
    }),
}));
const lessons = [
  ['/work/charts', '制作第一张图', '用示例切换图形、配色和纹理'],
  ['/work/pivot', '看懂交叉汇总', '体验 S2 透视与明细回查'],
  ['/orders', '预检下单表格', '下载正确的 Excel，先离线预检'],
  ['/work/availability', '核对库存差异', '从可用量开始，检查锁定和限制'],
];
export default function GuidePage() {
  const [input, search] = useState(''),
    [group, filter] = useState('');
  const query = input.trim().toLowerCase();
  const result = groupList
    .filter((g) => !group || group === g.name)
    .map((g) => ({
      ...g,
      links: g.links.filter(
        (l) => !query || l.search.includes(query) || g.name.includes(query),
      ),
    }))
    .filter((g) => g.links.length);
  return (
    <Page
      title="使用指南"
      offlineHint={false}
      sub="选一个任务，打开对应页面跟着做。引导只说明步骤，不会替你执行查询、提交或发送。"
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {lessons.map(([to, name, description], i) => (
          <Link
            key={to}
            state={{ startGuide: true }}
            to={to}
            className="wo-card group block transition-colors hover:border-primary"
          >
            <div className="flex items-center justify-between text-xs font-semibold text-primary">
              <span className="inline-flex items-center gap-2">
                <Compass size={15} />
                入门练习 0{i + 1}
              </span>
              <ArrowRight size={16} />
            </div>
            <h2 className="mb-1 mt-3 font-semibold">{name}</h2>
            <p className="wo-sub">{description}</p>
          </Link>
        ))}
      </div>
      <div className="wo-row spread">
        <h2 className="inline-flex items-center gap-2 font-semibold">
          <BookOpen size={18} />
          按功能查找
        </h2>
        <SearchBox
          value={input}
          onChange={search}
          placeholder="搜索功能或用途"
        />
      </div>
      <div role="group" aria-label="指南分类" className="wo-row">
        {['', ...groupList.map((g) => g.name)].map((label) => (
          <button
            type="button"
            className="wo-btn sm"
            key={label}
            aria-pressed={group === label}
            onClick={() => filter(label)}
          >
            {label || '全部'}
          </button>
        ))}
      </div>
      {!result.length && (
        <p className="wo-empty">
          没有匹配的指南。
          <button
            className="underline"
            onClick={() => {
              search('');
              filter('');
            }}
          >
            清除筛选
          </button>
        </p>
      )}
      {result.map((g) => (
        <section key={g.name}>
          <h3 className="mb-2 text-sm font-medium text-muted-foreground">
            {g.name}
          </h3>
          <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
            {g.links.map(({ to, label, intro, icon: Icon }) => (
              <Link
                key={to}
                to={to}
                state={{ startGuide: true }}
                className="flex items-center gap-3 rounded-xl border p-3 hover:border-primary hover:bg-primary/5"
              >
                <Icon className="shrink-0 text-primary" size={18} />
                <span className="mr-auto">
                  <strong className="text-sm font-medium">{label}</strong>
                  <span className="wo-sub mt-0.5 block">{intro}</span>
                </span>
                <ArrowRight className="shrink-0 opacity-60" size={14} />
              </Link>
            ))}
          </div>
        </section>
      ))}
    </Page>
  );
}
