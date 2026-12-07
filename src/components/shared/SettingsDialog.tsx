import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useToast } from '@/hooks/use-toast';
import { whenHydrated } from '@/lib/persistedRecord';
import { useKingdeeStore } from '@/store/useKingdeeStore';

const settingsSchema = z.object({
  serverUrl: z.string().min(1, '请填写金蝶 URL'),
  acctName: z.string().min(1, '请填写账套 ID'),
  username: z.string().min(1, '请填写用户名'),
  password: z.string().min(1, '请填写密码'),
});

type SettingsFormValues = z.infer<typeof settingsSchema>;

const fieldClass =
  'h-10 rounded-lg border-zinc-200 bg-white shadow-none focus-visible:ring-zinc-400 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100';

interface SettingsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function SettingsDialog({ open, onOpenChange }: SettingsDialogProps) {
  const { toast } = useToast();
  const setSettings = useKingdeeStore((state) => state.setSettings);

  const [ready, setReady] = useState(false);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<SettingsFormValues>({
    resolver: zodResolver(settingsSchema),
    defaultValues: { serverUrl: '', acctName: '', username: '', password: '' },
  });

  useEffect(() => {
    if (!open) {
      setReady(false);
      return;
    }
    let active = true;
    void whenHydrated('kingdee')
      .then(() => useKingdeeStore.persist.rehydrate())
      .then(() => {
        if (!active) {
          return;
        }
        const stored = useKingdeeStore.getState();
        reset({
          serverUrl: stored.serverUrl,
          acctName: stored.acctName,
          username: stored.username,
          password: stored.password,
        });
        setReady(true);
      })
      .catch(() => {
        if (!active) {
          return;
        }
        setReady(true);
        toast({
          title: '未能读取已保存的配置',
          description: '请重新填写并保存',
          variant: 'destructive',
        });
      });
    return () => {
      active = false;
    };
  }, [open, reset, toast]);

  const onSubmit = async (values: SettingsFormValues) => {
    try {
      await setSettings(values);
    } catch (error) {
      toast({
        title: '保存失败',
        description: persistError(error),
        variant: 'destructive',
      });
      return;
    }
    toast({ title: '已保存', description: '请点击「连接金蝶」登录' });
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[calc(100vh-2rem)] max-w-[520px] flex-col gap-4 overflow-hidden p-6">
        <DialogHeader className="shrink-0">
          <DialogTitle className="text-[22px]">设置</DialogTitle>
          <DialogDescription>配置金蝶连接。</DialogDescription>
        </DialogHeader>
        <form
          className="flex min-h-0 flex-col overflow-hidden"
          onSubmit={handleSubmit(onSubmit)}
        >
          <div className="space-y-4 overflow-y-auto pr-1">
            <Field
              id="serverUrl"
              label="金蝶URL"
              error={errors.serverUrl?.message}
            >
              <Input
                id="serverUrl"
                autoFocus={ready}
                disabled={!ready}
                className={fieldClass}
                {...register('serverUrl')}
              />
            </Field>
            <Field
              id="acctName"
              label="账套ID"
              error={errors.acctName?.message}
            >
              <Input
                id="acctName"
                disabled={!ready}
                className={fieldClass}
                {...register('acctName')}
              />
            </Field>
            <Field
              id="username"
              label="用户名"
              error={errors.username?.message}
            >
              <Input
                id="username"
                autoComplete="username"
                disabled={!ready}
                className={fieldClass}
                {...register('username')}
              />
            </Field>
            <Field id="password" label="密码" error={errors.password?.message}>
              <Input
                id="password"
                type="password"
                autoComplete="current-password"
                disabled={!ready}
                className={fieldClass}
                {...register('password')}
              />
            </Field>
          </div>
          <DialogFooter className="shrink-0 pt-4">
            <Button
              type="button"
              variant="outline"
              className="rounded-lg"
              onClick={() => onOpenChange(false)}
            >
              取消
            </Button>
            <Button
              type="submit"
              className="rounded-lg bg-[var(--metric)] text-white hover:bg-[var(--metric)]/90 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
              disabled={!ready}
            >
              保存
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function persistError(error: unknown): string {
  if (typeof error === 'string' && error.trim()) {
    return error;
  }
  if (error instanceof Error && error.message.trim()) {
    return error.message;
  }
  return '配置没有写入本机';
}

function Field({
  id,
  label,
  error,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div className="space-y-2">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
        <span className="ml-0.5 text-red-500">*</span>
      </label>
      {children}
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
    </div>
  );
}
