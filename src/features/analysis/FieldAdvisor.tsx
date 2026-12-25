import { useEffect, useMemo, useRef, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  completeWithFreelm,
  freelmErrorMessage,
} from '@/features/supplier/freelm';
import { useAiConsent } from '@/features/supplier/useAiConsent';
import type { Dataset } from './types';
import type { FieldCatalog } from './catalog';
import type { Presentation } from './presentation';
import { guideSteps, stepCaption } from './chartGuide';
import { buildFieldRequest, recommendedDataset } from './fieldRecommendations';

export function FieldAdvisor({
  dataset,
  mode,
  catalog,
  onClose,
  onApply,
}: {
  dataset: Dataset;
  mode: Presentation;
  catalog: FieldCatalog;
  onClose: () => void;
  onApply: (next: Dataset) => void;
}) {
  const consent = useAiConsent('analysis-fields');
  const request = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [proposal, setProposal] = useState<Dataset | null>(null);
  const prompt = useMemo(
    () => buildFieldRequest(mode, dataset.chartType, catalog),
    [mode, dataset.chartType, catalog],
  );
  useEffect(() => {
    setBusy(false);
    setError('');
    setProposal(null);
    return () => {
      request.current?.abort();
      request.current = null;
    };
  }, [prompt.user, consent.active, consent.destination]);

  const recommend = async () => {
    if (
      !consent.active ||
      !consent.isEnabled() ||
      request.current ||
      !prompt.keys.length
    )
      return;
    const current = new AbortController();
    request.current = current;
    setBusy(true);
    setError('');
    setProposal(null);
    try {
      const response = await completeWithFreelm(
        {
          system: prompt.system,
          user: prompt.user,
          purpose: 'analysis-fields',
        },
        current.signal,
      );
      if (current.signal.aborted || !consent.isEnabled()) return;
      const checked = recommendedDataset(
        response,
        mode,
        dataset,
        catalog,
        prompt.keys,
      );
      if (!checked) {
        setError(
          '没有得到符合当前表单和图表要求的字段组合。可以重试，或返回手动选择。',
        );
        return;
      }
      setProposal(checked);
    } catch (e) {
      if (!current.signal.aborted && consent.isEnabled())
        setError(freelmErrorMessage(e));
    } finally {
      if (request.current === current) {
        request.current = null;
        setBusy(false);
      }
    }
  };
  const steps = guideSteps(dataset.chartType, mode).filter(
    (s) => s.id !== 'source' && s.id !== 'review',
  );
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="max-h-[90dvh] w-[min(93vw,34rem)] overflow-y-auto rounded-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Sparkles className="size-5 text-primary" />
            FreeLLM 推荐字段
          </DialogTitle>
          <DialogDescription>
            根据当前图表、表单和 {prompt.keys.length}{' '}
            个候选字段给出建议。只在点击推荐时发送，不发送看板名称、筛选值或单据数据。
          </DialogDescription>
        </DialogHeader>
        {!consent.available ? (
          <p className="text-sm">
            请在桌面端连接金蝶后使用推荐。也可以返回手动选择。
          </p>
        ) : (
          <>
            {consent.destination ? (
              <div className="space-y-2 rounded-lg border bg-muted/40 p-3 text-xs leading-5">
                <p className="break-all">模型服务 · {consent.destination}</p>
                <p className="text-muted-foreground">
                  服务可能转发给外部模型。启用仅适用于当前账号的字段推荐，可随时关闭。
                </p>
                <details>
                  <summary className="cursor-pointer text-primary">
                    查看将发送的内容
                  </summary>
                  <pre className="mt-2 max-h-36 overflow-auto whitespace-pre-wrap break-all">
                    {prompt.system}
                    {'\n'}
                    {prompt.user}
                  </pre>
                </details>
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={consent.active}
                    onChange={(e) => void consent.set(e.target.checked)}
                  />
                  允许为当前账号使用此服务推荐字段
                </label>
              </div>
            ) : !consent.error ? (
              <p role="status" className="text-sm">
                正在确认模型服务…
              </p>
            ) : null}
            {consent.active && proposal && (
              <div className="space-y-3" aria-live="polite">
                <p className="text-sm font-medium">推荐结果</p>
                <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
                  {steps.map((s) => (
                    <div key={s.id} className="contents">
                      <dt className="text-muted-foreground">{s.label}</dt>
                      <dd className="break-words">
                        {stepCaption(s.id, proposal, catalog)}
                      </dd>
                    </div>
                  ))}
                </dl>
                <p className="text-xs leading-5 text-muted-foreground">
                  采用后会更新上述字段，已有筛选条件保留。还可以继续调整，确认前不会保存。
                </p>
              </div>
            )}
            {consent.error || error ? (
              <p role="alert" className="break-words text-sm text-destructive">
                {consent.error || error}
              </p>
            ) : null}
          </>
        )}
        <DialogFooter className="gap-2">
          <Button variant="ghost" onClick={onClose}>
            {busy ? '取消请求' : '返回手动选择'}
          </Button>
          {consent.available && (
            <Button
              disabled={!consent.active || busy || !prompt.keys.length}
              onClick={() => void recommend()}
              variant={proposal ? 'outline' : 'default'}
            >
              {busy ? '正在推荐…' : proposal || error ? '重新推荐' : '推荐字段'}
            </Button>
          )}
          {consent.active && proposal && (
            <Button
              onClick={() => {
                if (consent.isEnabled()) onApply(proposal);
              }}
            >
              采用推荐
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
