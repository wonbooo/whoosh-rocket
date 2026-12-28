import { ExitButton } from '@/components/shared/ExitGuard';
import { useEffect, useRef, useState } from 'react';
import {
  fetchLicenseStatus,
  fetchMachineId,
  importLicense,
} from '@/features/license/api';
import type { LicenseStatus } from '@/features/license/types';
import { Button } from '@/components/ui/button';
import { toast } from '@/hooks/use-toast';

export function LicenseImportPage({
  title,
  description,
  onClose,
  onImported,
}: {
  title: string;
  description?: string;
  onClose?: () => void;
  onImported?: (status: LicenseStatus) => void;
}) {
  const [machineId, setMachineId] = useState('');
  const [paste, setPaste] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let cancelled = false;
    const loadMachineId = async (attempt: number) => {
      try {
        const id = await fetchMachineId();
        if (!cancelled && id) {
          setMachineId(id);
        }
      } catch {
        if (!cancelled && attempt < 20) {
          window.setTimeout(() => {
            void loadMachineId(attempt + 1);
          }, 100);
          return;
        }
        if (!cancelled) {
          setMachineId('读取失败');
        }
      }
    };
    void loadMachineId(0);
    return () => {
      cancelled = true;
    };
  }, []);

  const retry = async () => {
    setBusy(true);
    try {
      setProblem('');
      const next = await fetchLicenseStatus();
      if (next.machineId) setMachineId(next.machineId);
      if (next.valid) onImported?.(next);
      else toast({ title: next.reason || '仍未授权', variant: 'destructive' });
    } catch (error) {
      toast({
        title: '检查失败',
        description: error instanceof Error ? error.message : String(error),
        variant: 'destructive',
      });
    } finally {
      setBusy(false);
    }
  };
  const handleCopy = async () => {
    if (!machineId) {
      return;
    }
    try {
      await navigator.clipboard.writeText(machineId);
      setProblem('');
      toast({ title: '已复制机器码' });
    } catch {
      setProblem('无法使用剪贴板，请选中上方机器码手动复制。');
    }
  };

  const handleImport = async (content: string) => {
    setBusy(true);
    setProblem('');
    try {
      const next = await importLicense(content);
      setMachineId(next.machineId || machineId);
      if (next.valid) {
        toast({
          title: '授权成功',
          description: next.expiresAt
            ? `有效期至 ${next.expiresAt}`
            : undefined,
        });
        onImported?.(next);
      } else {
        toast({
          title: '导入失败',
          description: next.reason,
          variant: 'destructive',
        });
      }
    } catch (error) {
      toast({
        title: '导入失败',
        description: error instanceof Error ? error.message : '授权文件无效',
        variant: 'destructive',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleFile = async (file: File | undefined) => {
    if (!file) {
      return;
    }
    setBusy(true);
    try {
      const text = await file.text();
      if (!text.trim()) {
        setProblem('所选授权文件为空，请重新选择。');
        return;
      }
      await handleImport(text);
    } catch {
      setProblem('无法读取所选文件。请确认文件可用，或直接粘贴授权文本。');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-6 text-foreground dark:bg-zinc-950">
      <div className="w-full max-w-lg rounded-xl border bg-card p-6 text-card-foreground shadow-none dark:border-zinc-800 dark:bg-zinc-900 dark:shadow-sm">
        <h1 className="text-lg font-semibold">{title}</h1>
        {description ? (
          <p className="mt-1 text-sm text-zinc-500">{description}</p>
        ) : null}
        <details
          open={!onClose}
          className="mt-3 rounded-lg bg-muted px-3 py-2 text-sm leading-6"
        >
          <summary className="cursor-pointer font-medium">
            第一次用，授权文件从哪里来？
          </summary>
          <ol className="mt-2 list-decimal space-y-1 pl-5 text-muted-foreground">
            <li>
              点「复制」，把本机机器码交给负责软件授权的管理员。这里不需要金蝶账号或密码。
            </li>
            <li>
              拿到 .lic
              文件，点「选择文件」，选中后会自动导入。收到授权文本时，完整粘贴到下方再点「导入」。
            </li>
            <li>
              提示失败时，确认文件对应这台电脑且仍在有效期。授权成功后，在工作台点「认识界面」或「开始练习」。
            </li>
          </ol>
        </details>
        <div className="mt-4 space-y-3">
          <div>
            <div className="text-sm font-medium">本机机器码</div>
            <div className="mt-1 flex gap-2">
              <code className="flex-1 select-text break-all rounded-md border bg-zinc-50 px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-800">
                {machineId || '读取中...'}
              </code>
              <Button
                type="button"
                variant="outline"
                disabled={!machineId || machineId === '读取失败'}
                onClick={() => {
                  void handleCopy();
                }}
              >
                复制
              </Button>
            </div>
          </div>
          <div>
            {problem && (
              <p role="alert" className="mb-3 text-sm text-destructive">
                {problem}
              </p>
            )}
            <label htmlFor="license-text" className="text-sm font-medium">
              导入授权
            </label>
            <textarea
              id="license-text"
              className="mt-1 h-28 w-full rounded-md border border-input bg-transparent p-2 font-mono text-xs dark:border-zinc-700"
              placeholder="粘贴授权文本，或选择 .lic 文件"
              value={paste}
              onChange={(event) => setPaste(event.target.value)}
            />
            <div className="mt-2 flex flex-wrap gap-2">
              <input
                ref={fileRef}
                aria-label="选择授权文件"
                disabled={busy}
                type="file"
                accept=".lic,.json,text/plain"
                className="hidden"
                onChange={(event) => {
                  void handleFile(event.target.files?.[0]);
                  event.target.value = '';
                }}
              />
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => fileRef.current?.click()}
              >
                选择文件
              </Button>
              <Button
                type="button"
                disabled={busy || !paste.trim()}
                onClick={() => {
                  void handleImport(paste);
                }}
              >
                {busy ? '导入中...' : '导入'}
              </Button>
              <Button
                type="button"
                disabled={busy}
                variant="outline"
                onClick={() => void retry()}
              >
                重新检查授权
              </Button>
              {onClose ? (
                <Button
                  type="button"
                  variant="ghost"
                  disabled={busy}
                  onClick={onClose}
                >
                  返回
                </Button>
              ) : (
                <ExitButton />
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
