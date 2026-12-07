import { useState } from 'react';
import { Cloud, LogOut, Settings } from 'lucide-react';
import { Link } from 'react-router-dom';
import {
  formatKingdeeError,
  formatLoginSuccessToast,
  loginByPassword,
} from '@/apis/kingdee/client';
import { LogoMark } from '@/components/shared/LogoMark';
import { SettingsDialog } from '@/components/shared/SettingsDialog';
import { UpdateButton } from '@/components/shared/UpdateOffer';
import { Button } from '@/components/ui/button';
import { LicenseImportPage } from '@/features/license/LicenseImportPage';
import { useLicense } from '@/features/license/LicenseContext';
import { useToast } from '@/hooks/use-toast';
import { useKingdeeStore } from '@/store/useKingdeeStore';

export function Header() {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [changeLicenseOpen, setChangeLicenseOpen] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const sessionId = useKingdeeStore((state) => state.sessionId);
  const clearSession = useKingdeeStore((state) => state.clearSession);
  const license = useLicense();
  const canConnect = useKingdeeStore((state) =>
    Boolean(
      state.serverUrl && state.acctName && state.username && state.password,
    ),
  );
  const { toast } = useToast();

  const connected = Boolean(sessionId);

  const handleConnect = async () => {
    if (!canConnect) {
      setSettingsOpen(true);
      toast({
        title: '请先填写连接信息',
        description: '在设置中保存金蝶 URL、账套 ID、用户名和密码',
      });
      return;
    }

    setConnecting(true);
    try {
      const result = await loginByPassword();
      toast(
        formatLoginSuccessToast(result, useKingdeeStore.getState().username),
      );
    } catch (error) {
      toast({
        title: '连接失败',
        description: formatKingdeeError(error),
        variant: 'destructive',
      });
    } finally {
      setConnecting(false);
    }
  };

  const handleDisconnect = () => {
    clearSession();
    toast({ title: '已退出登录' });
  };

  return (
    <header className="buzz-chrome pointer-events-auto sticky top-0 z-30">
      <div className="flex h-24 items-center justify-between px-6">
        <Link
          to="/"
          className="flex items-center gap-2 text-[15px] font-semibold tracking-tight"
        >
          <LogoMark />
          咻咻小火箭
        </Link>
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1">
            {license?.status.expiresAt ? (
              <span className="text-sm text-zinc-500">
                授权至 {license.status.expiresAt}
              </span>
            ) : null}
            <Button
              type="button"
              variant="ghost"
              className="h-8 rounded-lg px-2.5 font-normal text-zinc-500 hover:bg-zinc-100 hover:text-zinc-800 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
              onClick={() => setChangeLicenseOpen(true)}
            >
              变更授权
            </Button>
          </div>
          <span
            className={
              connected ? 'text-sm text-emerald-600' : 'text-sm text-red-500'
            }
          >
            {connected ? '已连接金蝶' : '未连接金蝶'}
          </span>
          {connected ? (
            <Button
              type="button"
              variant="outline"
              className="h-9 rounded-lg px-4 shadow-none"
              onClick={handleDisconnect}
            >
              <LogOut className="h-4 w-4" />
              断开连接
            </Button>
          ) : (
            <Button
              type="button"
              className="h-9 rounded-lg bg-[var(--buzz-green)] px-4 text-[var(--buzz-void)] shadow-none hover:bg-[var(--buzz-green)]/80"
              disabled={connecting}
              onClick={() => {
                void handleConnect();
              }}
            >
              <Cloud className="h-4 w-4" />
              {connecting ? '连接中...' : '连接金蝶'}
            </Button>
          )}
          <UpdateButton />
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="设置"
            className="h-9 w-9 text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
            onClick={() => setSettingsOpen(true)}
          >
            <Settings className="h-5 w-5" />
          </Button>
        </div>
      </div>
      <SettingsDialog open={settingsOpen} onOpenChange={setSettingsOpen} />
      {changeLicenseOpen ? (
        <div className="fixed inset-0 z-50">
          <LicenseImportPage
            title="变更授权"
            description="导入新的 license 后立即生效"
            onClose={() => setChangeLicenseOpen(false)}
            onImported={async (status) => {
              if (status.valid) {
                await license?.refresh();
                setChangeLicenseOpen(false);
              }
            }}
          />
        </div>
      ) : null}
    </header>
  );
}
