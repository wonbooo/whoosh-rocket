import { ExitGuard } from '@/components/shared/ExitGuard';
import { RouterProvider } from 'react-router-dom';
import { isTauriRuntime } from '@/apis/kingdee/transport';
import { Toaster } from '@/components/ui/toaster';
import { LicenseGate } from '@/features/license/LicenseGate';
import { IssueLicenseHotkey } from '@/features/license/IssueLicenseHotkey';
import { BlockInspect } from '@/features/security/BlockInspect';
import { router } from '@/router';

export default function App() {
  const inTauri = isTauriRuntime();

  return (
    <>
      {inTauri || import.meta.env.PROD ? <BlockInspect /> : null}
      <ExitGuard />
      <LicenseGate>
        <RouterProvider router={router} />
      </LicenseGate>
      <IssueLicenseHotkey />
      <Toaster />
    </>
  );
}
