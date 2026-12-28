import { useDecision } from './useDecision';
import { pendingWork } from '@/lib/usePendingWork';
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
import { toast } from '@/hooks/use-toast';
import { isTauriRuntime } from '@/apis/kingdee/transport';
import { testAndConnect } from '@/apis/kingdee/client';
import {
  canReuseCredential,
  loadConnection,
  normalizeServerUrl,
  useKingdeeStore,
} from '@/store/useKingdeeStore';

const settingsSchema = z
  .object({
    serverUrl: z
      .string()
      .trim()
      .transform(normalizeServerUrl)
      .refine(Boolean, '请填写完整的 http 或 https 地址，不含账号和查询参数'),
    acctName: z.string().trim().min(1, '请填写账套 ID'),
    username: z.string().trim().min(1, '请填写用户名'),
    password: z.string(),
    remember: z.boolean().optional(),
  })
  .refine((value) => value.password.length > 0 || canReuseCredential(value), {
    path: ['password'],
    message: '请填写密码',
  });

type SettingsFormValues = z.infer<typeof settingsSchema>;

const fieldClass =
  'h-10 rounded-lg border-zinc-200 bg-white shadow-none focus-visible:ring-zinc-400 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100';

interface SettingsDialogProps {
  onLicense?: () => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function SettingsDialog({
  open,
  onOpenChange,
  onLicense,
}: SettingsDialogProps) {
  const decision = useDecision();
  const store = useKingdeeStore();
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);

  const [ready, setReady] = useState(false);

  const {
    register,
    handleSubmit,
    reset,
    setValue,
    watch,
    formState: { errors },
  } = useForm<SettingsFormValues>({
    resolver: zodResolver(settingsSchema),
    defaultValues: { serverUrl: '', acctName: '', username: '', password: '' },
  });

  useEffect(() => {
    if (!open) {
      reset({
        serverUrl: '',
        acctName: '',
        username: '',
        password: '',
        remember: false,
      });
      setReady(false);
      return;
    }
    let active = true;
    setProblem('');
    void loadConnection()
      .then(() => {
        if (!active) {
          return;
        }
        const stored = useKingdeeStore.getState();
        reset({
          serverUrl:
            stored.serverUrl ||
            normalizeServerUrl(import.meta.env.VITE_KD_SERVER_URL || ''),
          acctName: stored.acctName,
          username: stored.username,
          password: stored.remember ? '' : stored.password,
          remember: !!stored.remember,
        });
        setReady(true);
      })
      .catch(() => {
        if (!active) {
          return;
        }
        reset({
          serverUrl: '',
          acctName: '',
          username: '',
          password: '',
          remember: false,
        });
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
  }, [open, reset]);

  useEffect(() => {
    const subscription = watch((_values, { name, type }) => {
      if (
        type === 'change' &&
        ['serverUrl', 'acctName', 'username'].includes(name || '')
      ) {
        setValue('password', '');
        setValue('remember', false);
      }
    });
    return () => subscription.unsubscribe();
  }, [watch, setValue]);
  const save = async (values: SettingsFormValues, connect: boolean) => {
    if (
      connect &&
      pendingWork() &&
      !(await decision.confirm(
        '切换连接将清空当前账号的临时内容。当前页面已读取的离线下单文件可在首次连接后恢复。' +
          pendingWork() +
          '。确认继续？',
        '切换金蝶连接',
      ))
    )
      return;
    setBusy(true);
    setProblem('');
    try {
      if (connect) await testAndConnect(values);
      else await store.setSettings(values);
      toast({
        title: connect ? '已连接金蝶' : '连接配置已保存',
        description: values.remember
          ? '已存入系统凭据库'
          : '密码仅在本次使用期间保留',
      });
      onOpenChange(false);
    } catch (error) {
      setProblem(persistError(error));
    } finally {
      setBusy(false);
    }
  };
  const forget = async () => {
    if (
      !(await decision.confirm(
        '将断开连接，移除本机登录配置和已记住的密码。保留各账套的业务记录。' +
          (pendingWork()
            ? '当前尚有' +
              pendingWork() +
              '。临时内容将丢失，已发送的单据需在原账号下核实。'
            : ''),
      ))
    )
      return;
    setBusy(true);
    try {
      await store.forget();
      reset({
        serverUrl: '',
        acctName: '',
        username: '',
        password: '',
        remember: false,
      });
      setProblem('');
    } catch (error) {
      setProblem(persistError(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (!busy) onOpenChange(value);
      }}
    >
      <DialogContent className="flex max-h-[calc(100vh-2rem)] max-w-[520px] flex-col gap-4 overflow-hidden p-6">
        {decision.dialog}
        <DialogHeader className="shrink-0">
          <DialogTitle className="text-[22px]">设置</DialogTitle>
          <DialogDescription>
            连接成功后再切换账套。断开后清除当前会话。
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex min-h-0 flex-col overflow-hidden"
          onSubmit={handleSubmit((values) => save(values, true))}
        >
          <div className="space-y-4 overflow-y-auto pr-1">
            <details className="rounded-xl bg-muted px-3 py-2 text-sm leading-6">
              <summary className="cursor-pointer font-medium">
                第一次连接？这几项去哪找
              </summary>
              <ol className="mt-2 list-decimal space-y-1 pl-5 text-muted-foreground">
                <li>
                  向管理员要金蝶登录地址和账套
                  ID。按原样填写，核对正式或测试环境。
                </li>
                <li>
                  用分配给你本人的用户名和密码。请勿把密码发给别人，共用电脑请勿勾选记住密码。
                </li>
                <li>
                  {store.sessionId
                    ? '切换前请先保存工作。'
                    : '「保存」只保留配置。'}
                  点「测试并连接」会登录，成功后先看顶部的账套和组织。
                </li>
              </ol>
              <p className="mt-1 text-muted-foreground">
                只想练习？取消后到工作台点「开始练习」，无需账号。
              </p>
            </details>
            <Field
              id="serverUrl"
              label="金蝶URL"
              error={errors.serverUrl?.message}
            >
              <Input
                id="serverUrl"
                autoFocus={ready}
                disabled={!ready || busy}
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
                disabled={!ready || busy}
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
                disabled={!ready || busy}
                className={fieldClass}
                {...register('username')}
              />
            </Field>
            <Field id="password" label="密码" error={errors.password?.message}>
              <Input
                id="password"
                type="password"
                placeholder={
                  canReuseCredential(watch())
                    ? '留空使用该账号已保存的密码'
                    : undefined
                }
                autoComplete="current-password"
                disabled={!ready || busy}
                className={fieldClass}
                {...register('password')}
              />
            </Field>
            {isTauriRuntime() && (
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  disabled={!ready || busy}
                  {...register('remember')}
                />{' '}
                在系统凭据库记住密码
              </label>
            )}
            {watch('serverUrl')?.startsWith('http:') && (
              <p className="text-sm text-amber-700">
                当前地址未加密，请优先使用 HTTPS。
              </p>
            )}
            {store.notice && <p className="text-sm">{store.notice}</p>}
            {problem && (
              <p role="alert" className="text-sm text-destructive">
                {problem}
              </p>
            )}
            {onLicense && (
              <Button
                type="button"
                variant="ghost"
                disabled={busy}
                onClick={onLicense}
              >
                变更授权
              </Button>
            )}
            {store.username && (
              <Button
                type="button"
                variant="ghost"
                disabled={busy}
                onClick={() => void forget()}
              >
                忘记账号
              </Button>
            )}
          </div>
          <DialogFooter className="shrink-0 pt-4">
            <Button
              type="button"
              variant="outline"
              className="rounded-lg"
              disabled={busy}
              onClick={() => onOpenChange(false)}
            >
              取消
            </Button>
            {!store.sessionId && (
              <Button
                type="button"
                variant="outline"
                disabled={!ready || busy}
                onClick={handleSubmit((values) => save(values, false))}
              >
                保存
              </Button>
            )}
            <Button
              type="submit"
              className="rounded-lg bg-[var(--metric)] text-white hover:bg-[var(--metric)]/90 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
              disabled={!ready || busy}
            >
              {busy ? '处理中…' : '测试并连接'}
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
