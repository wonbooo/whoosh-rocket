import { shortcuts } from '@/lib/platform';
import { useEffect, useState } from 'react';
import {
  ChevronDown,
  Search,
  Sun,
  Moon,
  SlidersHorizontal,
  Star,
} from 'lucide-react';
import { NavLink } from 'react-router-dom';
import { useColorMode, setColorMode } from '@/theme/mode';
import { editOffice, toggle, useOffice } from '@/features/office/book';
import { groups, navigation, type RouteItem } from '@/features/office/routes';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { Spotlight } from './Spotlight';
function Entry({
  item,
  mobile = false,
}: {
  item: RouteItem;
  mobile?: boolean;
}) {
  const Icon = item.icon;
  return (
    <NavLink
      to={item.to}
      end={item.to !== '/batches'}
      className={({ isActive }) =>
        cn('wo-nav-link', mobile && 'shrink-0', isActive && 'active')
      }
    >
      <Icon size={16} strokeWidth={1.75} />
      <span>{item.label}</span>
    </NavLink>
  );
}
function Mode({ className }: { className: string }) {
  const mode = useColorMode();
  return (
    <div className={className} role="group" aria-label="配色">
      {(['light', 'dark'] as const).map((k) => (
        <button
          key={k}
          className="wo-btn sm flex-1"
          aria-pressed={k === mode}
          onClick={() => setColorMode(k)}
        >
          {k === 'light' ? <Sun size={13} /> : <Moon size={13} />}
          {k === 'light' ? '浅色' : '深色'}
        </button>
      ))}
    </div>
  );
}
export function SideNav() {
  const { pinned, hidden, simple } = useOffice((s) => s.book);
  const [active, open] = useState(false),
    [settings, manage] = useState(false);
  const [folded, fold] = useState<string[]>(() => {
    try {
      const raw = JSON.parse(localStorage.getItem('wo-folded') || '[]');
      return Array.isArray(raw) ? raw : [];
    } catch {
      return [];
    }
  });
  useEffect(() => {
    const hotkey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        open(true);
      }
    };
    window.addEventListener('keydown', hotkey);
    return () => window.removeEventListener('keydown', hotkey);
  }, []);
  const simpleLinks = [
    '/',
    '/orders',
    '/batches',
    '/work/supply',
    '/work/insight/stock',
    '/work/price',
    '/work/todos',
    '/work/follow',
    '/work/reports',
    '/work/settings',
    '/work/guide',
  ];
  const visible = (item: RouteItem) =>
    item.to === '/' ||
    item.to === '/work/settings' ||
    (!hidden.includes(item.to) &&
      (!simple || simpleLinks.includes(item.to) || pinned.includes(item.to)));
  const toggleMode = (
    <button
      className="wo-btn sm"
      aria-pressed={!!simple}
      onClick={() =>
        editOffice((b) => {
          b.simple = !b.simple;
        })
      }
    >
      {simple ? '切到专业模式' : '切到简洁模式'}
    </button>
  );
  const pins = navigation.filter((i) => pinned.includes(i.to) && visible(i));
  return (
    <>
      <nav
        data-guide="nav"
        aria-label="主导航"
        className="buzz-chrome pointer-events-auto sticky top-16 hidden h-[calc(100vh-4rem)] w-[204px] shrink-0 flex-col gap-2 border-r px-3 py-3 lg:flex"
      >
        <button
          type="button"
          aria-label="全局搜索"
          className="wo-btn !justify-start"
          onClick={() => open(true)}
        >
          <Search size={14} />
          搜索
          <kbd className="ml-auto text-[11px] opacity-70">
            {shortcuts.search}
          </kbd>
        </button>
        {toggleMode}
        <div className="flex-1 overflow-y-auto pr-1 wo-scroll">
          {pins.length > 0 && (
            <div className="mb-2 border-b pb-2">
              <span className="wo-nav-head">
                <Star size={12} />
                常用入口
              </span>
              {pins.map((item) => (
                <Entry key={item.to} item={item} />
              ))}
            </div>
          )}
          {groups.map((g) => {
            const links = g.links.filter(
              (i) => visible(i) && (!pinned.includes(i.to) || !g.name),
            );
            if (!links.length) return null;
            const closed = g.name && folded.includes(g.name);
            return (
              <div key={g.name}>
                {g.name && (
                  <button
                    type="button"
                    className="wo-nav-head"
                    aria-expanded={!closed}
                    onClick={() => {
                      const next = toggle(folded, g.name);
                      fold(next);
                      try {
                        localStorage.setItem('wo-folded', JSON.stringify(next));
                      } catch {
                        /* ephemeral */
                      }
                    }}
                  >
                    {g.name}
                    <ChevronDown
                      size={12}
                      className={cn('ml-auto', closed && '-rotate-90')}
                    />
                  </button>
                )}
                {!closed &&
                  links.map((item) => <Entry key={item.to} item={item} />)}
              </div>
            );
          })}
        </div>
        <div className="flex gap-1 border-t pt-2">
          <Mode className="flex flex-1 gap-1" />
          <button
            className="wo-btn sm"
            aria-label="自定义导航"
            onClick={() => manage(true)}
          >
            <SlidersHorizontal size={14} />
          </button>
        </div>
      </nav>
      <nav
        data-guide="nav"
        aria-label="移动端主导航"
        className="buzz-chrome pointer-events-auto flex gap-2 overflow-x-auto px-4 py-2 lg:hidden"
      >
        <button
          className="wo-btn sm"
          aria-label="打开搜索"
          onClick={() => open(true)}
        >
          <Search size={15} />
        </button>
        {[
          ...pins,
          ...navigation.filter((i) => visible(i) && !pinned.includes(i.to)),
        ].map((i) => (
          <Entry item={i} mobile key={i.to} />
        ))}
        {toggleMode}
        <Mode className="ml-auto flex shrink-0 gap-1" />
        <button className="wo-btn sm" onClick={() => manage(true)}>
          自定义导航
        </button>
      </nav>
      {active && <Spotlight close={() => open(false)} />}
      <Dialog open={settings} onOpenChange={manage}>
        <DialogContent className="max-h-[84vh] overflow-auto">
          <DialogHeader>
            <DialogTitle>自定义导航</DialogTitle>
            <DialogDescription>
              将常用入口放在最上方。隐藏入口后，仍可在全局搜索找到。
            </DialogDescription>
          </DialogHeader>
          {navigation
            .filter((i) => i.to !== '/')
            .map((i) => (
              <div key={i.to} className="wo-row">
                <span className="mr-auto text-sm">{i.label}</span>
                <button
                  className="wo-btn sm"
                  aria-pressed={pinned.includes(i.to)}
                  onClick={() =>
                    editOffice((b) => {
                      b.pinned = toggle(b.pinned, i.to);
                      b.hidden = b.hidden.filter((h) => h !== i.to);
                    })
                  }
                >
                  置顶
                </button>
                <button
                  className="wo-btn sm"
                  disabled={i.to === '/work/settings'}
                  aria-pressed={!visible(i)}
                  onClick={() =>
                    editOffice((b) => {
                      b.hidden = toggle(b.hidden, i.to);
                    })
                  }
                >
                  隐藏
                </button>
              </div>
            ))}
        </DialogContent>
      </Dialog>
    </>
  );
}
