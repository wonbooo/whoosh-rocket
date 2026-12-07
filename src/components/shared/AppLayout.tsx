import { Suspense } from 'react';
import { Outlet } from 'react-router-dom';
import { BuzzScene } from '@/components/shared/BuzzScene';
import { Header } from '@/components/shared/Header';
import { SideNav } from '@/components/shared/SideNav';

export function AppLayout() {
  return (
    <div className="dark relative flex min-h-screen flex-col">
      <BuzzScene />
      <div className="relative z-10 flex min-h-screen flex-col pointer-events-none">
        <Header />
        <div className="relative z-10 flex flex-1 flex-col md:flex-row">
          <SideNav />
          <main className="pointer-events-auto min-w-0 flex-1">
            <Suspense
              fallback={
                <div className="p-8 text-center text-muted-foreground">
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
