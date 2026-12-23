import { useLayoutEffect, useRef, useState } from 'react';
import type { MenuApi, MenuItem } from './contracts';

type Level = { items: MenuItem[]; left: number; top: number };

const ROW_H = 36;
const SUB_W = 176;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/** 窗内右键菜单：白底圆角，和天气、待办浮层同一套；可展开多层子菜单。 */
export function ContextMenu({
  api,
  open,
  x,
  y,
  items,
}: {
  api: MenuApi;
  open: boolean;
  x: number;
  y: number;
  items: MenuItem[];
}) {
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x, top: y });
  const [levels, setLevels] = useState<Level[]>([]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: items 变化会改变菜单宽高，需要重新 clamp 位置
  useLayoutEffect(() => {
    if (!open) {
      setLevels([]);
      return;
    }
    const width = menuRef.current?.offsetWidth ?? 196;
    const height = menuRef.current?.offsetHeight ?? 0;
    setPos({
      left: clamp(x, 8, window.innerWidth - width - 8),
      top: clamp(y, 8, window.innerHeight - height - 8),
    });
  }, [open, x, y, items]);

  const openLevel = (
    depth: number,
    next: MenuItem[],
    row: HTMLElement,
  ): void => {
    const rowRect = row.getBoundingClientRect();
    // 沿上一级菜单的反方向展开；只有真正超出窗口时才贴边。
    const parent = row.closest('[data-desk-menu]')?.getBoundingClientRect();
    const openedLeft = parent ? parent.left < rowRect.left - 4 : false;
    let left = openedLeft ? rowRect.left - SUB_W - 8 : rowRect.right + 8;
    left = clamp(left, 8, Math.max(8, window.innerWidth - SUB_W - 8));
    const height = next.length * ROW_H + 12;
    // 顶部对齐这一行，只有超出窗口底部时才往上提。
    const top = clamp(
      rowRect.top - 6,
      8,
      Math.max(8, window.innerHeight - height - 8),
    );
    setLevels((prev) => [...prev.slice(0, depth), { items: next, left, top }]);
  };

  const run = (item: MenuItem): void => {
    setLevels([]);
    api.close();
    item.action();
  };

  const renderItems = (list: MenuItem[], depth: number) =>
    list.map((item, index) => {
      const open = Boolean(
        item.children &&
        item.children.length > 0 &&
        levels[depth]?.items === item.children,
      );
      return item.label === '-' ? (
        <div key={`sep-${depth}-${index}`} className="desk-menu-sep" />
      ) : (
        <button
          key={`${depth}-${item.label}-${index}`}
          type="button"
          className={`desk-menu-item${open ? ' is-open' : ''}`}
          onMouseEnter={(event) => {
            if (item.children && item.children.length > 0) {
              openLevel(depth, item.children, event.currentTarget);
            } else {
              setLevels((prev) => prev.slice(0, depth));
            }
          }}
          onClick={(event) => {
            if (item.children && item.children.length > 0) {
              if (levels[depth]?.items === item.children)
                setLevels((prev) => prev.slice(0, depth));
              else openLevel(depth, item.children, event.currentTarget);
              return;
            }
            run(item);
          }}
        >
          <span className="flex-1 truncate">{item.label}</span>
          {item.hint && <span className="desk-menu-hint">{item.hint}</span>}
          {item.children && item.children.length > 0 && (
            <span className="desk-menu-caret">▸</span>
          )}
        </button>
      );
    });

  return (
    <>
      <div
        id="backdrop"
        className="absolute inset-0 z-[5] bg-transparent"
        hidden={!open}
        onClick={() => {
          setLevels([]);
          api.close();
        }}
        onContextMenu={(event) => {
          event.preventDefault();
          setLevels([]);
          api.close();
        }}
      />
      <div
        id="menu"
        data-desk-menu=""
        ref={menuRef}
        className="desk-menu cute-scroll absolute z-[6] max-h-[calc(100vh-16px)] min-w-[196px] overflow-y-auto"
        style={pos}
        hidden={!open}
      >
        {renderItems(items, 0)}
      </div>

      {open &&
        levels.map((level, depth) => (
          <div
            key={`level-${depth}`}
            data-desk-menu=""
            className="desk-menu cute-scroll absolute z-[7] max-h-[calc(100vh-16px)] min-w-[168px] overflow-y-auto"
            style={{ left: level.left, top: level.top }}
          >
            {renderItems(level.items, depth + 1)}
          </div>
        ))}
    </>
  );
}
