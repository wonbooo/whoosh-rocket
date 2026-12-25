import { ClipboardCheck, LineChart } from 'lucide-react';
import { Link } from 'react-router-dom';
import { cn } from '@/lib/utils';

const panels = [
  {
    to: '/analysis/board',
    title: '自定义数据分析',
    description: '打开我的看板，自选表单和字段创建图表，或使用内置采购模板',
    icon: LineChart,
    iconClass: 'bg-violet-50 text-violet-600',
  },
  {
    to: '/analysis/supplier',
    title: '供应商评价',
    description: '已检数量合格率、已到期履约率、售后质量与综合评分',
    icon: ClipboardCheck,
    iconClass: 'bg-amber-50 text-amber-600',
  },
] as const;

export default function AnalysisHub() {
  return (
    <div className="mx-auto max-w-5xl px-6 py-10">
      <div className="grid gap-4 md:grid-cols-2">
        {panels.map((panel) => {
          const Icon = panel.icon;
          return (
            <Link
              key={panel.to}
              to={panel.to}
              className="buzz-glass rounded-xl p-5 transition-transform duration-300 hover:scale-[1.03]"
            >
              <div
                className={cn(
                  'mb-4 flex h-10 w-10 items-center justify-center rounded-lg',
                  panel.iconClass,
                )}
              >
                <Icon className="h-5 w-5" />
              </div>
              <div className="text-base font-semibold">{panel.title}</div>
              <p className="mt-1 text-sm text-zinc-500">{panel.description}</p>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
