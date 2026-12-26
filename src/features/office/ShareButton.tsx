import { useState } from 'react';
import { Send } from 'lucide-react';
import { useKingdeeStore } from '@/store/useKingdeeStore';
import { isTauriRuntime } from '@/apis/kingdee/transport';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import {
  platforms,
  reviewMessage,
  sendMessage,
  type Destination,
  type Outgoing,
} from './share';
import { useAction } from './useAction';
import { Notice } from './Common';

export function ShareButton({
  text = '',
  title = '发送到群聊',
  context = '',
}: {
  text?: string;
  title?: string;
  context?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className="wo-btn"
        data-no-export=""
        onClick={() => setOpen(true)}
      >
        <Send size={14} />
        {title}
      </button>
      {open && (
        <Composer
          initial={text}
          context={context}
          close={() => setOpen(false)}
        />
      )}
    </>
  );
}
function Composer({
  initial,
  context,
  close,
}: {
  initial: string;
  context: string;
  close: () => void;
}) {
  const [m, set] = useState<Outgoing>({
    platform: 'wecom',
    endpoint: '',
    secret: '',
    text: initial,
    label: '',
  });
  const [review, preview] = useState<ReturnType<typeof reviewMessage>>();
  const { run, busy, error, setError } = useAction();
  const gen = useKingdeeStore((s) => s.generation);
  const available = !!useKingdeeStore((s) => s.sessionId) && isTauriRuntime();
  const change = (p: Partial<Outgoing>) => {
    set({ ...m, ...p });
    setError('');
    preview(undefined);
  };
  const submit = () =>
    run(
      '发送',
      async () => {
        try {
          await sendMessage(m, !!review, gen);
          close();
        } finally {
          preview(undefined);
        }
      },
      '机器人已接受消息',
    );
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v && !busy) close();
      }}
    >
      <DialogContent
        className="max-h-[90dvh] overflow-y-auto sm:max-w-[620px]"
        data-no-export=""
      >
        <DialogHeader>
          <DialogTitle>{review ? '确认发送到群聊' : '准备群消息'}</DialogTitle>
          <DialogDescription>
            {context ? context + ' · ' : ''}
            仅将下方正文发给一个群。群名用于人工核对，实际收件群由 Webhook
            决定。关闭即清除地址和密钥。
          </DialogDescription>
        </DialogHeader>
        {!available && (
          <Notice tone="info">可预览消息。发送需要在桌面端连接账号。</Notice>
        )}
        {review ? (
          <div className="wo-stack">
            <div className="wo-kpi">
              <strong>{review.label}</strong>
              <p>
                {review.address} · {m.secret ? '已启用加签' : '未启用加签'} ·{' '}
                {review.bytes} 字节
              </p>
            </div>
            <div className="wo-card break-words whitespace-pre-wrap">
              {m.text}
            </div>
            <Notice>
              请核实机器人所属群，删除无需外发的单号、金额和个人信息。发送后无法在这里撤回。
            </Notice>
            <div className="wo-row">
              <button
                type="button"
                className="wo-btn"
                disabled={!!busy}
                onClick={() => preview(undefined)}
              >
                返回修改
              </button>
              <button
                type="button"
                className="wo-btn primary"
                disabled={!!busy || !available}
                onClick={submit}
              >
                {busy ? '发送中…' : '确认发送一次'}
              </button>
            </div>
          </div>
        ) : (
          <div className="wo-stack">
            <div className="wo-row">
              <label className="wo-label">
                平台
                <select
                  className="wo-field"
                  value={m.platform}
                  onChange={(e) =>
                    change({
                      platform: e.target.value as Destination,
                      endpoint: '',
                      secret: '',
                      label: '',
                    })
                  }
                >
                  {Object.entries(platforms).map(([id, v]) => (
                    <option value={id} key={id}>
                      {v.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="wo-label grow">
                目标群名称
                <input
                  className="wo-field"
                  value={m.label}
                  maxLength={100}
                  placeholder="例如，采购一组"
                  onChange={(e) => change({ label: e.target.value })}
                />
              </label>
            </div>
            <label className="wo-label">
              机器人 Webhook
              <input
                type="password"
                autoComplete="new-password"
                className="wo-field"
                placeholder={platforms[m.platform].prefix + '…'}
                value={m.endpoint}
                onChange={(e) => change({ endpoint: e.target.value.trim() })}
              />
            </label>
            {m.platform !== 'wecom' && (
              <label className="wo-label">
                签名密钥（可选）
                <input
                  type="password"
                  autoComplete="new-password"
                  className="wo-field"
                  placeholder="若机器人已启用加签，在此粘贴密钥"
                  value={m.secret}
                  onChange={(e) => change({ secret: e.target.value.trim() })}
                />
              </label>
            )}
            <label className="wo-label">
              消息正文 · {new TextEncoder().encode(m.text).length} / 2000 字节
              <textarea
                className="wo-field"
                rows={7}
                maxLength={64000}
                value={m.text}
                onChange={(e) => change({ text: e.target.value })}
              />
            </label>
            <div className="wo-row">
              <button type="button" className="wo-btn" onClick={close}>
                取消
              </button>
              <button
                type="button"
                className="wo-btn primary"
                onClick={() => run('预览', () => preview(reviewMessage(m)))}
              >
                核对目标和正文
              </button>
            </div>
          </div>
        )}
        <Notice>{error}</Notice>
      </DialogContent>
    </Dialog>
  );
}
