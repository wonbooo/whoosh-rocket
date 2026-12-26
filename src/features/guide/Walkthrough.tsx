import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  ArrowLeftRight,
  Compass,
  X,
} from 'lucide-react';
import { pageGuide } from './topics';

function target(name: string) {
  const visible = (el: HTMLElement) => el.getClientRects().length > 0;
  if (name === '@fields' || name === '@result') {
    const sel =
      name === '@fields'
        ? 'main input:not([type=hidden]),main select,main textarea,main [role=combobox]'
        : 'main [data-guide="result"],main .wo-table,main [data-chart-state],main .wo-card:last-child,main table';
    return [...document.querySelectorAll<HTMLElement>(sel)].find(visible);
  }
  if (name.startsWith('@'))
    return document.querySelector<HTMLElement>(
      '[data-guide="' + name.slice(1) + '"]',
    );
  const elements = document.querySelectorAll<HTMLElement>(
    'main button,main label,main a,[aria-label="全局搜索"]',
  );
  return [...elements].find(
    (n) =>
      visible(n) &&
      [n.getAttribute('aria-label'), n.textContent?.trim()].some(
        (text) => text === name || text?.startsWith(name + ' ·'),
      ),
  );
}
export default function Walkthrough({
  path,
  close,
}: {
  path: string;
  close: () => void;
}) {
  const { title, steps } = pageGuide(path);
  const [i, move] = useState(0),
    [left, place] = useState(false);
  const closeLatest = useRef(close);
  useEffect(() => {
    closeLatest.current = close;
  }, [close]);
  const [heading, body, anchor] = steps[i];
  const last = i === steps.length - 1;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.isComposing ||
        event.ctrlKey ||
        event.altKey ||
        event.metaKey ||
        event.shiftKey ||
        document.querySelector('[role="dialog"], [role="alertdialog"]')
      )
        return;
      if (event.key === 'Escape') {
        closeLatest.current();
        return;
      }
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      // Let text fields, charts, sliders and keyboard-controlled widgets keep their keys.
      const node = event.target;
      if (
        node instanceof Element &&
        node !== document.body &&
        !node.closest('[aria-label="分步引导"],[aria-label="本页引导"]')
      )
        return;
      event.preventDefault();
      move((current) =>
        Math.max(
          0,
          Math.min(
            steps.length - 1,
            current + (event.key === 'ArrowRight' ? 1 : -1),
          ),
        ),
      );
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [steps.length]);
  useEffect(() => {
    if (!anchor) return;
    let element: HTMLElement | null | undefined, timer: number | undefined;
    let tries = 0;
    const highlight = () => {
      element = target(anchor);
      if (!element || !element.getClientRects().length) {
        if (++tries < 18) timer = window.setTimeout(highlight, 140);
        return;
      }
      element.classList.add('wo-guide-focus');
      const bounds = element.getBoundingClientRect();
      if (bounds.top < 76 || bounds.bottom > innerHeight - 90)
        element.scrollIntoView?.({ block: 'center', inline: 'nearest' });
      place(
        bounds.right > innerWidth - 388 &&
          bounds.left > 350 &&
          bounds.bottom > innerHeight - 278,
      );
    };
    highlight();
    return () => {
      element?.classList.remove('wo-guide-focus');
      window.clearTimeout(timer);
    };
  }, [i, anchor]);
  return createPortal(
    <aside
      className={
        'pointer-events-auto fixed bottom-4 z-[48] max-h-[80dvh] w-[min(23rem,calc(100vw-2rem))] overflow-y-auto rounded-2xl border border-primary/30 bg-background p-4 text-foreground shadow-xl ' +
        (left ? 'left-4' : 'right-4')
      }
      aria-label="分步引导"
      aria-keyshortcuts="ArrowLeft ArrowRight Escape"
      data-no-export=""
    >
      <div className="flex items-center gap-2 text-xs font-medium text-primary">
        <Compass size={16} />
        <span className="mr-auto">
          {title} · 第 {i + 1} / {steps.length} 步
        </span>
        <button
          type="button"
          className="rounded p-1.5 hover:bg-muted"
          aria-label="移动引导位置"
          title="移动到另一边"
          onClick={() => place(!left)}
        >
          <ArrowLeftRight size={15} />
        </button>
        <button
          type="button"
          aria-label="关闭引导"
          className="rounded p-1.5 hover:bg-muted"
          onClick={close}
        >
          <X size={16} />
        </button>
      </div>
      <div className="my-2 flex gap-1" aria-hidden>
        {steps.map((_, n) => (
          <i
            className={
              'h-1 flex-1 rounded-full ' + (n <= i ? 'bg-primary' : 'bg-muted')
            }
            key={n}
          />
        ))}
      </div>
      <div aria-live="polite" aria-atomic="true">
        <h2 className="mb-1 mt-3 text-base font-semibold">{heading}</h2>
        <p className="min-h-16 text-sm leading-6 text-muted-foreground">
          {body}
        </p>
      </div>
      <div className="mt-3 flex items-center gap-2 text-xs">
        <Link
          to="/work/guide"
          onClick={close}
          className="mr-auto font-medium text-primary hover:underline"
        >
          全部指南
        </Link>
        <button
          type="button"
          className="wo-btn sm"
          disabled={!i}
          onClick={() => move(i - 1)}
        >
          <ArrowLeft size={13} />
          上一步
        </button>
        <button
          type="button"
          className="wo-btn primary sm"
          onClick={() => (last ? close() : move(i + 1))}
        >
          {last ? '完成引导' : '下一步'}
          <ArrowRight size={13} />
        </button>
      </div>
    </aside>,
    document.body,
  );
}
