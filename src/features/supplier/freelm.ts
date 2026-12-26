import { identityKey, useKingdeeStore } from '@/store/useKingdeeStore';
import { invoke } from '@tauri-apps/api/core';
import { isTauriRuntime } from '@/apis/kingdee/transport';

export function freelmErrorMessage(error: unknown): string {
  if (typeof error === 'string' && error.trim()) {
    return error.trim();
  }
  if (error instanceof Error && error.message.trim()) {
    return error.message.trim();
  }
  if (error && typeof error === 'object' && 'message' in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === 'string' && message.trim()) {
      return message.trim();
    }
  }
  return 'FreeLLMAPI 没有响应。';
}

export async function completeWithFreelm(
  input: {
    system: string;
    user: string;
    purpose?: 'analysis-fields' | 'office';
  },
  signal?: AbortSignal,
): Promise<string> {
  if (!isTauriRuntime()) {
    throw new Error('当前不是桌面端，无法启动应用附带的 FreeLLMAPI。');
  }
  const scope = identityKey(useKingdeeStore.getState());
  if (!scope) throw new Error('请先确认金蝶身份');
  signal?.throwIfAborted();
  const rid = crypto.randomUUID();
  const cancel = () => {
    void invoke('freelm_cancel', { rid }).catch(() => undefined);
  };
  signal?.addEventListener('abort', cancel, { once: true });
  try {
    const text = await invoke<string>('freelm_complete', {
      system: input.system,
      user: input.user,
      ...(input.purpose ? { purpose: input.purpose } : {}),
      scope,
      rid,
    });
    signal?.throwIfAborted();
    if (identityKey(useKingdeeStore.getState()) !== scope)
      throw new Error('账号已变化，已忽略模型返回。');
    return text;
  } finally {
    signal?.removeEventListener('abort', cancel);
  }
}
