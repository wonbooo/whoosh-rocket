import { useEffect, useRef, useState } from 'react';
import { Sparkles } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { useAiConsent } from '../supplier/useAiConsent';
import { completeWithFreelm, freelmErrorMessage } from '../supplier/freelm';
import { Notice } from './Common';
export function AiAction({
  title,
  request,
  accept,
  disabled,
}: {
  title: string;
  request: { system: string; user: string };
  accept: (result: string) => void;
  disabled?: boolean;
}) {
  const consent = useAiConsent('office'),
    controller = useRef<AbortController | undefined>(undefined);
  const [busy, wait] = useState(false),
    [error, fail] = useState(''),
    [open, show] = useState(false);
  const [agreed, agree] = useState(false);
  useEffect(() => {
    agree(false);
    fail('');
    return () => controller.current?.abort();
  }, [request.user, request.system, consent.destination, consent.active, open]);
  async function send() {
    if (!agreed || !consent.isEnabled() || !consent.active || busy) return;
    const ctl = new AbortController();
    controller.current = ctl;
    wait(true);
    fail('');
    try {
      const raw = (
        await completeWithFreelm({ ...request, purpose: 'office' }, ctl.signal)
      ).trim();
      if (!raw) throw new Error('模型未返回内容');
      if (!ctl.signal.aborted && consent.isEnabled()) {
        accept(raw.slice(0, 10000));
        show(false);
      }
    } catch (e) {
      if (!ctl.signal.aborted) fail(freelmErrorMessage(e));
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <button
        type="button"
        className="wo-btn"
        disabled={disabled || !request.user.trim()}
        onClick={() => show(true)}
      >
        <Sparkles size={15} />
        {title}
      </button>
      <Dialog open={open} onOpenChange={show}>
        <DialogContent className="max-h-[90vh] overflow-auto sm:max-w-2xl">
          <DialogTitle>{title} · 发送预览</DialogTitle>
          <DialogDescription>
            仅当你确认后，应用才会把以下文本交给
            FreeLLMAPI。服务可能转发给外部模型。请先核对接收地址和内容，去除不适合发送的信息。
          </DialogDescription>
          {!consent.available ? (
            <Notice tone="info">
              请在桌面端连接金蝶后使用模型。当前可以直接在本机分析和生成报表。
            </Notice>
          ) : (
            <>
              <p className="wo-sub break-all">
                目标 {consent.destination || '正在核实服务地址…'}
              </p>
              <label className="wo-row text-sm">
                <input
                  type="checkbox"
                  disabled={!consent.destination || busy}
                  checked={consent.active}
                  onChange={(e) => void consent.set(e.target.checked)}
                />
                为当前账号启用问数和报表模型服务
              </label>
            </>
          )}
          <Notice>{consent.error || error}</Notice>
          <div className="rounded-lg border p-3 text-sm">
            <p className="wo-sub">指令</p>
            <p className="whitespace-pre-wrap break-words">{request.system}</p>
            <p className="wo-sub mt-2">本次内容</p>
            <p className="whitespace-pre-wrap break-words">{request.user}</p>
          </div>
          <label className="wo-row text-sm">
            <input
              type="checkbox"
              disabled={!consent.active || busy}
              checked={agreed}
              onChange={(e) => agree(e.target.checked)}
            />
            已核对以上内容，允许本次发送
          </label>
          <div className="wo-row">
            <button className="wo-btn" onClick={() => show(false)}>
              {busy ? '停止请求' : '取消'}
            </button>
            <button
              className="wo-btn primary"
              disabled={!consent.active || !agreed || busy}
              onClick={send}
            >
              {busy ? '正在等待模型…' : '确认发送'}
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
