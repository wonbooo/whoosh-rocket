import { lazy, Suspense, useEffect, useState } from 'react';
import { CircleHelp } from 'lucide-react';
import { useLocation } from 'react-router-dom';

const Walkthrough = lazy(() => import('./Walkthrough'));
export function GuideEntry() {
  const { pathname, key, state } = useLocation();
  const [active, show] = useState(!!state?.startGuide);
  useEffect(() => {
    show(!!state?.startGuide);
  }, [key, state]);
  useEffect(() => {
    const toggle = () => show((current) => !current);
    function handle(e: KeyboardEvent) {
      if (e.defaultPrevented || e.repeat || e.ctrlKey || e.altKey || e.metaKey)
        return;
      if (e.key === 'F1') {
        e.preventDefault();
        if (!document.querySelector('[role="dialog"][data-state="open"]'))
          toggle();
      }
    }
    window.addEventListener('keydown', handle);
    window.addEventListener('whoosh-guide', toggle);
    return () => {
      window.removeEventListener('keydown', handle);
      window.removeEventListener('whoosh-guide', toggle);
    };
  }, []);
  return (
    <>
      <button
        className="inline-flex h-9 items-center gap-1.5 rounded-lg px-2 text-sm text-muted-foreground hover:bg-muted hover:text-foreground"
        type="button"
        title="本页引导 (F1)"
        aria-label="本页引导"
        aria-expanded={active}
        onClick={() => show(!active)}
      >
        <CircleHelp size={18} />
        <span className="hidden xl:inline">帮助</span>
      </button>
      {active && (
        <Suspense fallback={null}>
          <Walkthrough key={key} path={pathname} close={() => show(false)} />
        </Suspense>
      )}
    </>
  );
}
