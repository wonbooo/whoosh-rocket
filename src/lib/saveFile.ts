import { invoke } from '@tauri-apps/api/core';
import { isTauriRuntime } from '@/apis/kingdee/transport';
import { toast } from '@/hooks/use-toast';
import { useKingdeeStore } from '@/store/useKingdeeStore';
import { useTeam } from '@/features/team/client';
import { queueExport, type Generate } from './exportQueue';

export function suggestedFile(value: string) {
  const name = Array.from(value)
    .map((c) => (c.charCodeAt(0) < 32 || /[\\/:*?"<>|]/.test(c) ? '_' : c))
    .join('')
    .trim()
    .replace(/^[. ]+/, '');
  const boardSuffix = '.whoosh-board.json';
  const dot = name.toLowerCase().endsWith(boardSuffix)
    ? name.length - boardSuffix.length
    : name.lastIndexOf('.');
  const suffix = dot < 0 ? '' : name.substring(dot).toLowerCase();
  const stem =
    Array.from(dot < 0 ? name : name.slice(0, dot))
      .slice(0, 59)
      .join('')
      .trim() || '导出';
  return stem + suffix;
}

export async function exportPacket(name: string, data: Blob) {
  const filename = new TextEncoder().encode(suggestedFile(name));
  if (!data.size || data.size > 128 * 1024 * 1024 || filename.length > 255)
    throw new Error('导出内容为空、文件名过长或文件超过 128 MB');
  const payload = new Uint8Array(2 + filename.length + data.size);
  new DataView(payload.buffer).setUint16(0, filename.length, true);
  payload.set(filename, 2);
  payload.set(new Uint8Array(await data.arrayBuffer()), 2 + filename.length);
  return payload;
}

// 只有原生保存能确认写盘结果。浏览器下载交给用户的下载管理器。
export function saveFile(
  name: string,
  source: Blob | Generate,
  check?: () => void,
  estimate = 0,
) {
  const weight = typeof source === 'function' ? estimate : source.size;
  return queueExport(
    suggestedFile(name),
    weight,
    async (signal, report, guard) => {
      try {
        guard();
        check?.();
        // 离线且未加入团队时保留本次用户点击，避免浏览器拦截下载。
        if (
          !/\.lic$/i.test(name) &&
          (useKingdeeStore.getState().sessionId || useTeam.getState().data)
        ) {
          const { requireCapability } =
            await import('@/features/team/orderPolicy');
          await requireCapability('export');
          guard();
          check?.();
        }
        const data =
          typeof source === 'function'
            ? await source(signal, (n) =>
                report({ percent: Math.min(94, Math.max(1, Math.floor(n))) }),
              )
            : source;
        guard();
        check?.();
        report({ size: data.size, percent: 95 });
        if (isTauriRuntime()) {
          const packet = await exportPacket(name, data);
          guard();
          check?.();
          report({ state: '等待保存', percent: 98 });
          const path = await invoke<string | null>('save_export', packet);
          guard();
          if (path == null) {
            report({ state: '已取消' });
            toast({ title: '已取消保存', description: name, duration: 3000 });
            return false;
          }
          report({ state: '已保存', percent: 100, path });
          toast({ title: '文件已保存', description: path, duration: 6000 });
          return true;
        }
        check?.();
        const url = URL.createObjectURL(data);
        const a = document.createElement('a');
        try {
          a.href = url;
          a.download = suggestedFile(name);
          a.hidden = true;
          document.body.append(a);
          a.click();
        } finally {
          a.remove();
          window.setTimeout(() => URL.revokeObjectURL(url), 30000);
        }
        report({ state: '已发起下载', percent: 100 });
        toast({
          title: '已发起下载',
          description: a.download + ' · 请在浏览器下载列表中查看',
        });
        return true;
      } catch (e) {
        if (signal.aborted) {
          report({ state: '已取消' });
          return false;
        }
        report({
          state: '失败',
          reason:
            typeof e === 'string'
              ? e
              : e instanceof Error
                ? e.message
                : '请检查目标路径和系统权限',
        });
        toast({
          title: '文件未保存',
          description:
            typeof e === 'string'
              ? e
              : e instanceof Error
                ? e.message
                : '请检查目标路径和系统权限',
          variant: 'destructive',
        });
        return false;
      }
    },
  );
}
