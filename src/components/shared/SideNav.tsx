import { BarChart3, Rocket } from 'lucide-react';
import { NavLink } from 'react-router-dom';
import { cn } from '@/lib/utils';

const items = [
  { to: '/', label: '快速下单小帮手', icon: Rocket, end: true },
  { to: '/analysis', label: '数据分析', icon: BarChart3, end: false },
] as const;

function Links({ mobile = false }: { mobile?: boolean }) {
  return (
    <>
      {items.map((item) => {
        const Icon = item.icon;
        return (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            className={({ isActive }) =>
              cn(
                'flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm transition-colors',
                mobile && 'shrink-0',
                isActive
                  ? 'bg-[var(--buzz-green)]/15 font-medium text-[var(--buzz-green)] shadow-[inset_0_0_0_1px_var(--buzz-green)]'
                  : 'text-[var(--buzz-silver)] hover:bg-white/5 hover:text-[var(--buzz-white)]',
              )
            }
          >
            <Icon className="h-4 w-4 shrink-0" />
            {item.label}
          </NavLink>
        );
      })}
    </>
  );
}

export function SideNav() {
  return (
    <>
      <nav
        aria-label="主导航"
        className="buzz-chrome pointer-events-auto sticky top-24 hidden h-[calc(100vh-6rem)] w-56 shrink-0 flex-col gap-1 px-3 py-4 md:flex"
      >
        <Links />
      </nav>
      <nav
        aria-label="移动端主导航"
        className="buzz-chrome pointer-events-auto flex gap-2 overflow-x-auto px-4 py-3 md:hidden"
      >
        <Links mobile />
      </nav>
    </>
  );
}
