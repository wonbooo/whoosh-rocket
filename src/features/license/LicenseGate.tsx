import { useEffect, useState } from 'react';
import { fetchLicenseStatus, isLicenseEnforced } from '@/features/license/api';
import { LicenseProvider } from '@/features/license/LicenseContext';
import { LicenseImportPage } from '@/features/license/LicenseImportPage';
import type { LicenseStatus } from '@/features/license/types';

const idleStatus: LicenseStatus = {
  valid: true,
  machineId: '',
  expiresAt: null,
  reason: '',
};

export function LicenseGate({ children }: { children: React.ReactNode }) {
  const enforced = isLicenseEnforced();
  const [status, setStatus] = useState<LicenseStatus | null>(
    enforced ? null : idleStatus,
  );

  const refresh = async () => {
    const next = await fetchLicenseStatus();
    setStatus(next);
  };

  useEffect(() => {
    if (!enforced) {
      return;
    }
    let cancelled = false;
    const load = async (attempt: number) => {
      try {
        const next = await fetchLicenseStatus();
        if (!cancelled) {
          setStatus(next);
        }
      } catch (error) {
        const reason = error instanceof Error ? error.message : '无法读取授权';
        if (!cancelled && reason.includes('还没准备好') && attempt < 20) {
          window.setTimeout(() => {
            void load(attempt + 1);
          }, 100);
          return;
        }
        if (!cancelled) {
          setStatus({
            valid: false,
            machineId: '',
            expiresAt: null,
            reason,
          });
        }
      }
    };
    void load(0);
    return () => {
      cancelled = true;
    };
  }, [enforced]);

  if (!enforced) {
    return <>{children}</>;
  }

  if (!status) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background text-foreground">
        正在检查授权...
      </div>
    );
  }

  if (status.valid) {
    return (
      <LicenseProvider value={{ status, refresh }}>{children}</LicenseProvider>
    );
  }

  return (
    <LicenseImportPage
      title="需要授权"
      description={status.reason || '请先导入授权'}
      onImported={(next) => {
        setStatus(next);
      }}
    />
  );
}
