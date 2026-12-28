import { useEffect, useState, type RefObject } from 'react';

// Observe only navigation markers while the help panel is open. Never read form
// values, record identifiers, or text from the user's business data for help.
function stage() {
  const main = document.querySelector('main');
  return {
    screen:
      main?.querySelector<HTMLElement>('[data-help-screen]')?.dataset
        .helpScreen ?? '',
    detail:
      main?.querySelector<HTMLElement>('[data-help-detail]')?.dataset
        .helpDetail ?? '',
    welcome: !!main?.querySelector('[data-guide="welcome"]'),
  };
}
export function useStage() {
  const [current, set] = useState(stage);
  useEffect(() => {
    const refresh = () => {
      const next = stage();
      set((last) =>
        last.screen === next.screen &&
        last.detail === next.detail &&
        last.welcome === next.welcome
          ? last
          : next,
      );
    };
    const main = document.querySelector('main');
    if (!main) return;
    refresh();
    const observer = new MutationObserver(refresh);
    observer.observe(main, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['data-help-screen', 'data-help-detail'],
    });
    return () => observer.disconnect();
  }, []);
  return current;
}

function target(name: string) {
  const visible = (el: HTMLElement) => el.getClientRects().length > 0;
  const first = (selector: string) =>
    [...document.querySelectorAll<HTMLElement>(selector)].find(visible);
  if (name === '@fields')
    return (
      first(
        'main input:not([type=hidden],[type=file],[type=checkbox],[type=radio]),main select,main textarea,main [role=combobox]',
      ) ?? first('main input[type=checkbox]')
    );
  if (name === '@result')
    return (
      first('main [data-guide="result"]') ??
      first('main .wo-table,main [data-chart-state],main table') ??
      first('main .wo-card:last-child')
    );
  if (name === '全局搜索')
    return first('[aria-label="全局搜索"],[aria-label="打开搜索"]');
  if (name.startsWith('@')) {
    // The studio keeps inactive drafts mounted. Only locate visible controls.
    const exact = first('[data-guide="' + name.slice(1) + '"]');
    if (exact || !['@look', '@exports'].includes(name)) return exact;
    return first('main [data-guide="studio-preview"]');
  }
  return [
    ...document.querySelectorAll<HTMLElement>(
      'main button,main label,main a,main input[aria-label],main select[aria-label],main textarea[aria-label],main [role=switch]',
    ),
  ].find(
    (el) =>
      visible(el) &&
      [
        el.getAttribute('aria-label'),
        el instanceof HTMLLabelElement
          ? el.firstChild?.textContent?.trim()
          : null,
        el.textContent?.trim(),
      ].some((text) => text === name || text?.startsWith(name + ' ·')),
  );
}

export type Corner = 'bottom-right' | 'bottom-left' | 'top-right' | 'top-left';
export function bestCorner(
  box: DOMRect,
  width: number,
  height: number,
): Corner {
  const fitsRight = box.right <= innerWidth - width - 25;
  const fitsLeft = box.left >= width + 25;
  const bottom =
    box.bottom <= innerHeight - height - (innerWidth <= 760 ? 82 : 25);
  if (fitsRight || bottom) return 'bottom-right';
  if (fitsLeft) return 'bottom-left';
  return box.top > 84 + height || box.top + box.bottom > innerHeight + 64
    ? 'top-right'
    : 'bottom-right';
}

export function useHighlight(
  anchor: string | undefined,
  panel: RefObject<HTMLElement | null>,
  pageStep: string,
) {
  const [status, update] = useState<
    'found' | 'disabled' | 'missing' | 'waiting'
  >('waiting');
  const [retry, again] = useState(0);
  const [corner, place] = useState<Corner>('bottom-right');
  useEffect(() => {
    update('waiting');
    if (!anchor) return;
    let active: HTMLElement | undefined, frame: number | undefined;
    const observer = new MutationObserver(() => {
      if (active && active.isConnected && active.getClientRects().length) {
        update(
          active.matches(':disabled,[aria-disabled=true]')
            ? 'disabled'
            : 'found',
        );
        return;
      }
      if (frame === undefined) frame = window.requestAnimationFrame(highlight);
    });
    function position() {
      if (!active || !panel.current) return;
      let box = active.getBoundingClientRect();
      const { offsetHeight: height, offsetWidth: width } = panel.current;
      const bottom = innerHeight - (innerWidth <= 760 ? 82 : 25) - height;
      // On narrow screens neither side may fit. Bring the control above the
      // panel when that is possible without moving focus or editing the field.
      if (
        active.closest('main') &&
        box.height < bottom - 105 &&
        box.left < width + 25 &&
        box.right > innerWidth - width - 25 &&
        box.bottom > bottom &&
        box.top < height + 85
      ) {
        active.scrollIntoView?.({
          block: 'start',
          inline: 'nearest',
          behavior: 'instant',
        });
        box = active.getBoundingClientRect();
      }
      place(bestCorner(box, width, height));
    }
    function highlight() {
      frame = undefined;
      const replaced = !!active;
      active?.classList.remove('wo-guide-focus');
      active = target(anchor!);
      if (!active) {
        if (replaced) update('missing');
        return;
      }
      window.clearTimeout(timeout);
      active.classList.add('wo-guide-focus');
      const bounds = active.getBoundingClientRect();
      if (
        bounds.top < 74 ||
        bounds.bottom > innerHeight - 75 ||
        bounds.right < 0 ||
        bounds.left > innerWidth
      )
        active.scrollIntoView?.({
          block: bounds.height > innerHeight - 150 ? 'start' : 'center',
          inline: 'nearest',
          behavior: 'instant',
        });
      update(
        active.matches(':disabled,[aria-disabled=true]') ? 'disabled' : 'found',
      );
      position();
    }
    const main = document.querySelector('main');
    if (main)
      observer.observe(main, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: ['hidden', 'disabled', 'aria-disabled'],
      });
    const timeout = window.setTimeout(() => {
      if (!active) update('missing');
    }, 850);
    highlight();
    window.addEventListener('resize', position);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', position);
      active?.classList.remove('wo-guide-focus');
      if (frame !== undefined) cancelAnimationFrame(frame);
      window.clearTimeout(timeout);
    };
  }, [anchor, pageStep, panel, retry]);
  return {
    corner,
    status,
    locate: () => again((n) => n + 1),
    swap: () =>
      place((old) => {
        if (innerWidth < 800)
          return old.startsWith('top') ? 'bottom-right' : 'top-right';
        return old.endsWith('right') ? 'bottom-left' : 'bottom-right';
      }),
  };
}
