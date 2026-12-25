import { useDecision } from './useDecision';
import { pendingWork } from '@/lib/usePendingWork';
import { useBusinessDay } from '@/lib/useBusinessDay';
import { useEffect, useState } from 'react';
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
import { useKingdeeStore, loadConnection } from '@/store/useKingdeeStore';

export function Header() {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [changeLicenseOpen, setChangeLicenseOpen] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const sessionId = useKingdeeStore((state) => state.sessionId);
  const clearSession = useKingdeeStore((state) => state.clearSession);
  const license = useLicense();
  const decision = useDecision();
  const day = useBusinessDay();
  const expiry = license?.status.expiresAt;
  const expiring =
    !!expiry && Date.parse(expiry) - Date.parse(day) <= 30 * 86400000;
  const canConnect = useKingdeeStore((state) => state.hasSettings());
  const { orgId, orgName, acctName, userName, username, serverUrl } =
    useKingdeeStore();
  const { toast } = useToast();

  useEffect(() => {
    void loadConnection().catch(() =>
      toast({
        title: '读取登录配置失败',
        description: '请打开设置重试',
        variant: 'destructive',
      }),
    );
  }, [toast]);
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

    if (
      pendingWork() &&
      !(await decision.confirm(
        '连接后将切换到账号专属数据。当前页已读取的离线下单文件可恢复，需重新勾选。其他临时内容会清空。' +
          pendingWork() +
          '。继续连接？',
      ))
    )
      return;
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

  const handleDisconnect = async () => {
    if (
      pendingWork() &&
      !(await decision.confirm(
        pendingWork() +
          '。断开将清除当前身份的未保存内容，已发出的操作请在重新连接后核实。确认断开？',
        '断开金蝶连接',
      ))
    )
      return;
    clearSession();
    toast({ title: '已退出登录' });
  };

  return (
    <header className="buzz-chrome pointer-events-auto sticky top-0 z-30">
      {decision.dialog}
      <div className="flex h-16 items-center justify-between gap-2 px-3 xl:px-6">
        <Link
          to="/"
          className="flex items-center gap-2 text-[15px] font-semibold tracking-tight"
        >
          <LogoMark />
          咻咻小火箭
        </Link>
        {connected && (
          <div
            className="min-w-0 flex-1 truncate px-2 text-xs"
            title={
              serverUrl +
              ' · ' +
              acctName +
              ' · ' +
              (orgName || orgId || '组织未知') +
              ' · ' +
              (userName || username)
            }
          >
            <span className="hidden xl:inline">{serverUrl} · </span>
            {acctName} / {orgName || orgId || '组织待核实'} /{' '}
            {userName || username}
          </div>
        )}
        <div className="flex shrink-0 items-center gap-1 xl:gap-3">
          {expiring ? (
            <div className="hidden items-center gap-1 xl:flex">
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
          ) : null}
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
      <SettingsDialog
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        onLicense={() => {
          setSettingsOpen(false);
          setChangeLicenseOpen(true);
        }}
      />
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
