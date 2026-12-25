import { OptionalScene } from './LoadFailure';
import { NavigationGuard } from './NavigationGuard';
import { lazy, Suspense } from 'react';
import { Outlet } from 'react-router-dom';

import { Header } from '@/components/shared/Header';
import { SideNav } from '@/components/shared/SideNav';
import { useColorMode } from '@/theme/mode';

const BuzzScene = lazy(() =>
  import('./BuzzScene').then((m) => ({ default: m.BuzzScene })),
);
export function AppLayout() {
  const mode = useColorMode();
  return (
    <div className="relative flex min-h-screen flex-col">
      {mode === 'dark' ? (
        <OptionalScene>
          <Suspense fallback={null}>
            <BuzzScene />
          </Suspense>
        </OptionalScene>
      ) : null}
      <div className="relative z-10 flex min-h-screen flex-col pointer-events-none">
        <Header />
        <NavigationGuard />
        <div className="relative z-10 flex flex-1 flex-col lg:flex-row">
          <SideNav />
          <main className="pointer-events-auto min-w-0 flex-1">
            <Suspense
              fallback={
                <div
                  role="status"
                  className="p-8 text-center text-muted-foreground"
                >
                  加载中...
                </div>
              }
            >
              <Outlet />
            </Suspense>
          </main>
        </div>
      </div>
    </div>
  );
}
