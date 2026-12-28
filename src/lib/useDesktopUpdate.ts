import { useEffect, useRef, useState } from 'react';
import type { DownloadEvent, Update } from '@tauri-apps/plugin-updater';
import { isTauriRuntime } from '@/apis/kingdee/transport';
import { toast } from '@/hooks/use-toast';
import { pendingWork, registerPendingWork } from '@/lib/usePendingWork';
import { noteIssue, noteUpdate, useDiagnostics } from '@/store/useDiagnostics';

export const updateHelp = {
  nsis: 'Windows 安装程序会在更新后重新打开应用。',
  app: '请先将应用拖入“应用程序”并从那里打开。更新时可能需要系统授权。',
  deb: '将使用 DEB 安装包。请按系统提示授权，完成后应用会重新打开。',
  rpm: '将使用 RPM 安装包。请按系统提示授权，完成后应用会重新打开。',
  appimage: '将替换当前 AppImage 文件并重新打开。请确保文件所在目录可写。',
};
export type UpdateBundle = keyof typeof updateHelp;
export type UpdateStep = 'download' | 'install' | 'restart';
type Offer = { update: Update; bundle: UpdateBundle };

const close = (update: Update) => void update.close().catch(() => undefined);

function progress(report: (message: string) => void) {
  let total = 0;
  let received = 0;
  let last = -1;
  return (event: DownloadEvent) => {
    if (event.event === 'Started') total = event.data.contentLength ?? 0;
    if (event.event === 'Finished') report('正在校验更新包签名…');
    if (event.event !== 'Progress') return;
    received += event.data.chunkLength;
    const value = total
      ? Math.min(100, Math.floor((100 * received) / total))
      : Math.floor(received / 1024 / 1024);
    if (value !== last && value > 0) {
      report(`正在下载 ${value}${total ? '%' : ' MB'}`);
      last = value;
    }
  };
}

export function useDesktopUpdate() {
  const desktop = isTauriRuntime();
  const state = useDiagnostics((s) => s.check.state);
  const [attempt, retry] = useState(0);
  const [offer, setOffer] = useState<Offer | null>(null);
  const [step, setStep] = useState<UpdateStep>('download');
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const current = useRef<Update | null>(null);
  const running = useRef<Update | null>(null);

  useEffect(() => {
    if (!desktop) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const schedule = (minutes: number) => {
      timer = setTimeout(() => retry((n) => n + 1), minutes * 60_000);
    };
    noteUpdate('检查中');
    void (async () => {
      try {
        const { invoke } = await import('@tauri-apps/api/core');
        if (!active) return;
        const bundle = await invoke<UpdateBundle | null>(
          'desktop_update_bundle',
        );
        if (!active) return;
        if (!bundle || !Object.hasOwn(updateHelp, bundle)) {
          noteUpdate('需手动更新');
          return;
        }
        // Leave target selection to Tauri's native OS, CPU and bundle detection.
        const { check } = await import('@tauri-apps/plugin-updater');
        if (!active) return;
        const update = await check({ timeout: 15_000 });
        if (!active) {
          if (update) close(update);
          return;
        }
        if (!update) {
          noteUpdate('已是最新版');
          schedule(6 * 60);
          return;
        }
        current.current = update;
        setOffer({ update, bundle });
        noteUpdate('有可用更新');
        toast({
          title: '发现新版本 ' + update.version,
          description: '保存工作后，点击顶部向上箭头查看并安装更新。',
        });
      } catch {
        if (!active) return;
        noteUpdate('检查失败');
        noteIssue('应用更新', '检查', '请检查网络和连接配置');
        schedule(30);
      }
    })();
    return () => {
      active = false;
      clearTimeout(timer);
      const update = current.current;
      current.current = null;
      // Download may still be allocating a bytes resource. Close both together.
      if (update && running.current !== update) close(update);
    };
  }, [attempt, desktop]);

  const confirm = async () => {
    if (running.current || !offer || current.current !== offer.update) return;
    const { update, bundle } = offer;
    let next = step;
    const blocked = () => {
      if (current.current !== update) return true;
      const pending = pendingWork();
      if (!pending) return false;
      const action = next === 'restart' ? '重启' : '安装';
      setError(`${pending}。请先处理未完成的工作，暂不能${action}。`);
      return true;
    };
    if (blocked()) return;
    running.current = update;
    setError('');
    try {
      if (next === 'download') {
        setStatus('正在下载…');
        // The IPC progress channel can outlive its download promise.
        let receiving = true;
        const onProgress = progress((message) => {
          if (receiving && current.current === update) setStatus(message);
        });
        try {
          await update.download(onProgress, { timeout: 10 * 60_000 });
        } finally {
          receiving = false;
        }
        if (current.current !== update) return;
        // Only a resolved download has passed signature and version checks.
        next = 'install';
        setStep(next);
        noteUpdate('已下载，待安装');
        if (blocked()) return;
      }
      if (next === 'install') {
        setStatus('正在安装，请按系统提示操作…');
        noteUpdate('正在安装');
        const done = registerPendingWork('正在安装应用更新');
        try {
          await update.install();
        } finally {
          done();
        }
        // NSIS exits and restarts the app itself. Unix must relaunch explicitly.
        if (bundle === 'nsis') {
          noteUpdate('安装程序已启动');
          return;
        }
        next = 'restart';
        setStep(next);
        noteUpdate('已安装，待重启');
      }
      setStatus('正在重新打开应用…');
      const { relaunch } = await import('@tauri-apps/plugin-process');
      if (!blocked()) await relaunch();
    } catch {
      if (next === 'download' && current.current !== update) return;
      if (next === 'restart') {
        setError(
          '新版已安装。请再次点击“立即重启”，或点击电源按钮彻底退出后重新打开应用。',
        );
        noteIssue('应用更新', '重启', '请重试或联系管理员');
      } else if (next === 'install') {
        setError('安装未完成，请检查磁盘空间和安装权限后重试。');
        noteUpdate('安装失败');
        noteIssue('应用更新', '安装', '请检查存储空间和权限');
      } else {
        setError('下载或签名校验未通过，未安装更新。请检查网络后重试。');
        noteUpdate('下载或校验失败');
        noteIssue('应用更新', '下载或校验', '请重试或联系管理员');
      }
    } finally {
      running.current = null;
      if (current.current !== update) close(update);
      else setStatus('');
    }
  };

  return {
    desktop,
    state,
    offer,
    status,
    error,
    step,
    confirm,
    resetError: () => setError(''),
    recheck: () => retry((n) => n + 1),
  };
}
