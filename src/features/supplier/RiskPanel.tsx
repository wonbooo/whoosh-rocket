import { useEffect, useMemo, useRef, useState } from 'react';
import {
  completeWithFreelm,
  freelmErrorMessage,
} from '@/features/supplier/freelm';
import { useAiConsent } from './useAiConsent';
import type { SupplierPortrait } from '@/features/supplier/portrait';
import {
  buildRiskSignals,
  FREELM_SYSTEM,
  mergeRiskNarratives,
  parseRiskNarratives,
  riskPrompt,
  type DisplayRisk,
  type RiskKind,
} from '@/features/supplier/riskSignals';

const TONE: Record<RiskKind, string> = {
  overdue:
    'border-rose-200 bg-rose-50 dark:border-rose-900 dark:bg-rose-950/40',
  delay:
    'border-amber-200 bg-amber-50 dark:border-amber-900 dark:bg-amber-950/40',
  quality:
    'border-pink-200 bg-pink-50 dark:border-pink-900 dark:bg-pink-950/40',
  price:
    'border-orange-200 bg-orange-50 dark:border-orange-900 dark:bg-orange-950/40',
};

const STRIPE: Record<RiskKind, string> = {
  overdue: 'bg-rose-500',
  delay: 'bg-amber-400',
  quality: 'bg-pink-400',
  price: 'bg-orange-500',
};

type AiState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ready' }
  | { status: 'unavailable'; message: string };

function messageOf(error: unknown): string {
  return freelmErrorMessage(error);
}

export function RiskPanel({
  portraits,
  ready,
  loading,
}: {
  portraits: SupplierPortrait[];
  ready: boolean;
  loading: boolean;
}) {
  const consent = useAiConsent();
  const request = useRef<AbortController | null>(null);
  const signals = useMemo(() => buildRiskSignals(portraits), [portraits]);
  const signature = signals
    .map((signal) => `${signal.id}:${signal.facts}`)
    .join('\n');
  const [response, setResponse] = useState<{
    signature: string;
    state: AiState;
    cards?: DisplayRisk[];
  }>();
  const allowed = consent.active && ready && !loading && !!signals.length;
  const visible =
    allowed && response?.signature === signature ? response : undefined;
  const aiState: AiState = visible?.state ?? { status: 'idle' };
  const cards: DisplayRisk[] =
    visible?.cards ?? signals.map((s) => ({ ...s, source: 'rule' }));

  useEffect(() => {
    setResponse(undefined);
    return () => request.current?.abort();
  }, [signature, allowed, consent.destination]);

  // 仅响应人工点击。重新渲染、切换筛选、停用再启用均不重放上一次的请求。
  async function suggest() {
    if (!allowed || !consent.isEnabled() || aiState.status === 'loading')
      return;
    request.current?.abort();
    const current = new AbortController();
    request.current = current;
    setResponse({ signature, state: { status: 'loading' } });
    try {
      const text = await completeWithFreelm(
        {
          system: FREELM_SYSTEM,
          user: riskPrompt(signals),
        },
        current.signal,
      );
      if (current.signal.aborted || !consent.isEnabled()) return;
      const next = mergeRiskNarratives(signals, parseRiskNarratives(text));
      if (!next.some((card) => card.source === 'ai'))
        throw new Error('未返回有效的候选标题，可重试。');
      setResponse({ signature, state: { status: 'ready' }, cards: next });
    } catch (error) {
      if (!current.signal.aborted)
        setResponse({
          signature,
          state: { status: 'unavailable', message: messageOf(error) },
        });
    }
  }
  function cancel() {
    request.current?.abort();
    setResponse(undefined);
  }
  const aiCount = cards.filter((card) => card.source === 'ai').length;

  return (
    <section id="supplier-risk" className="mt-8 scroll-mt-24">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-medium">供应商风险预警</h2>
        <p className="text-xs text-zinc-500">
          规则计算事实和建议 · AI 仅选择标题
        </p>
      </div>
      {loading ? (
        <p className="text-sm text-zinc-500">正在汇总供应商指标…</p>
      ) : !ready ? (
        <p className="text-sm text-zinc-500">
          连接金蝶后，这里根据逾期、及时率、合格率和价格变动生成预警。
        </p>
      ) : signals.length === 0 ? (
        <p className="text-sm text-zinc-500">当前没有风险信号。</p>
      ) : (
        <div className="space-y-3">
          {consent.active && (
            <details className="text-xs">
              <summary className="cursor-pointer">
                查看将发送到 {consent.destination} 的内容
              </summary>
              <p className="break-all">{riskPrompt(signals)}</p>
              <button
                type="button"
                className="underline"
                disabled={aiState.status === 'loading'}
                onClick={() => void suggest()}
              >
                {aiState.status === 'unavailable'
                  ? '重试选择标题'
                  : '让 AI 选择标题'}
              </button>
              {aiState.status === 'loading' && (
                <button
                  className="ml-3 underline"
                  type="button"
                  onClick={cancel}
                >
                  取消请求
                </button>
              )}
            </details>
          )}
          <p className="text-xs text-zinc-500">
            {aiState.status === 'loading'
              ? '正在请 AI 生成预警文案…'
              : aiState.status === 'unavailable'
                ? `AI 不可用：${aiState.message} 以下数字和文案都来自规则计算。`
                : aiCount > 0
                  ? 'AI 仅选择候选标题。供应商、数字和建议取自原始规则。'
                  : !consent.available
                    ? '当前不是桌面端或未连接，按规则计算。'
                    : consent.active
                      ? '可在上方预览候选标题。'
                      : '按规则计算。可在售后月表启用此账号的 AI 辅助。'}
          </p>
          {cards.map((card) => (
            <article
              key={card.id}
              className={`overflow-hidden rounded-xl border ${TONE[card.kind]}`}
            >
              <div className="flex">
                <div className={`w-1.5 shrink-0 ${STRIPE[card.kind]}`} />
                <div className="min-w-0 flex-1 px-4 py-3">
                  <div className="mb-1 flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-medium">{card.title}</h3>
                    <span className="rounded-full bg-white/80 px-2 py-0.5 text-[11px] text-zinc-600 dark:bg-zinc-900/70 dark:text-zinc-300">
                      {card.source === 'ai' ? 'AI 选题' : '规则计算'}
                    </span>
                  </div>
                  <p className="text-sm leading-6 text-zinc-700 dark:text-zinc-200">
                    {card.detail}
                  </p>
                  {card.source === 'ai' ? (
                    <p className="mt-1 text-xs text-zinc-500">
                      规则数据：{card.facts}
                    </p>
                  ) : null}
                  <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-300">
                    {card.action}
                  </p>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
