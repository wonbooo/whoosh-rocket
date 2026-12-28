import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { CircleHelp } from 'lucide-react';
import { useLocation } from 'react-router-dom';

const Walkthrough = lazy(() => import('./Walkthrough'));
export function GuideEntry() {
  const { pathname, key, state } = useLocation();
  const [active, show] = useState(!!state?.startGuide);
  const previous = useRef(pathname);
  useEffect(() => {
    // A board or order can change stages via the query string. Keep the
    // walkthrough open until the user closes it or visits a different page.
    if (previous.current !== pathname || state?.startGuide)
      show(!!state?.startGuide);
    previous.current = pathname;
  }, [key, pathname, state]);
  useEffect(() => {
    const open = () => show(true);
    const toggle = () => show((current) => !current);
    function handle(e: KeyboardEvent) {
      if (e.defaultPrevented || e.repeat || e.ctrlKey || e.altKey || e.metaKey)
        return;
      if (e.key === 'F1') {
        e.preventDefault();
        if (!document.querySelector('[role="dialog"],[role="alertdialog"]'))
          toggle();
      }
    }
    window.addEventListener('keydown', handle);
    window.addEventListener('whoosh-guide', toggle);
    window.addEventListener('whoosh-guide-open', open);
    return () => {
      window.removeEventListener('keydown', handle);
      window.removeEventListener('whoosh-guide', toggle);
      window.removeEventListener('whoosh-guide-open', open);
    };
  }, []);
  return (
    <>
      <button
        className="inline-flex h-9 items-center gap-1.5 rounded-lg px-2 text-sm text-muted-foreground hover:bg-muted hover:text-foreground"
        type="button"
        title="本页引导 (F1)"
        aria-label="本页引导"
        aria-keyshortcuts="F1"
        aria-expanded={active}
        onClick={() => show(!active)}
      >
        <CircleHelp size={18} />
        <span className="hidden md:inline">帮助</span>
      </button>
      {active && (
        <Suspense
          fallback={
            <span
              role="status"
              className="fixed bottom-5 right-5 rounded bg-background p-3 text-sm shadow-md"
            >
              正在打开帮助…
            </span>
          }
        >
          <Walkthrough
            key={pathname}
            path={pathname}
            close={() => show(false)}
          />
        </Suspense>
      )}
    </>
  );
}
