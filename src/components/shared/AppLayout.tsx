import { OptionalScene } from './LoadFailure';
import { NavigationGuard } from './NavigationGuard';
import { lazy, Suspense, useLayoutEffect } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { family, operationId } from '@/features/operations/catalog';

import { Header } from '@/components/shared/Header';
import { SideNav } from '@/components/shared/SideNav';
import { appearanceRoute, useAppearance } from '@/theme/appearance';
import { MotionFeedback } from '@/theme/MotionFeedback';
import { OfficeMonitor } from '@/features/office/OfficeMonitor';

const BuzzScene = lazy(() =>
  import('./BuzzScene').then((m) => ({ default: m.BuzzScene })),
);
function ScenePoster() {
  const id = useAppearance((s) => s.scene.id),
    dim = useAppearance((s) => s.opts.dim);
  return (
    <div
      className="wo-world"
      aria-hidden="true"
      style={{
        backgroundImage: 'url("/scenes/' + id + '.webp")',
        backgroundSize: 'cover',
        backgroundPosition: '50% 40%',
        filter: 'brightness(' + dim + '%)',
      }}
    />
  );
}
export function AppLayout() {
  const scene = useAppearance((s) => s.scene.id);
  const animated = useAppearance((s) => s.opts.motion && s.opts.fps > 0);
  const { pathname } = useLocation();
  const op = operationId(pathname.match(/^\/work\/([^/]+)$/)?.[1] ?? '');
  const view =
    pathname === '/'
      ? 'home'
      : pathname === '/work/appearance'
        ? 'appearance'
        : pathname === '/work/screen'
          ? 'screen'
          : 'workspace';
  useLayoutEffect(() => {
    appearanceRoute(pathname);
    const root = document.documentElement;
    root.dataset.surface = view;
    root.dataset.workload =
      !!op ||
      pathname.startsWith('/analysis') ||
      ['/orders', '/work/pivot', '/work/reports'].includes(pathname)
        ? 'busy'
        : 'normal';
    return () => {
      delete root.dataset.surface;
      delete root.dataset.workload;
    };
  }, [pathname, view, op]);
  return (
    <div className="relative flex min-h-screen flex-col">
      <MotionFeedback />
      {scene !== 'paper' ? (
        <OptionalScene>
          {animated ? (
            <Suspense fallback={<ScenePoster />}>
              <BuzzScene />
            </Suspense>
          ) : (
            <ScenePoster />
          )}
        </OptionalScene>
      ) : null}
      <div className="wo-app-main relative z-10 flex min-h-screen flex-col pointer-events-none">
        <div className="wo-app-header contents">
          <Header />
        </div>
        <OfficeMonitor />
        <NavigationGuard />
        <div className="relative z-10 flex flex-1 flex-col lg:flex-row">
          <div className="wo-app-nav contents">
            <SideNav />
          </div>
          <main className="pointer-events-auto min-w-0 flex-1">
            <Suspense
              fallback={
                <div
                  role="status"
                  className="wo-loading p-8 text-center text-muted-foreground"
                >
                  加载中...
                </div>
              }
            >
              <div
                key={op ? 'operations-' + family(op) : pathname}
                className="wo-route"
              >
                <Outlet />
              </div>
            </Suspense>
          </main>
        </div>
      </div>
    </div>
  );
}
