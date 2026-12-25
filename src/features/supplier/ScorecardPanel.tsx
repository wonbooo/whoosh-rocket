import { useMemo, useState } from 'react';
import { ReceiptTrace } from './ReceiptTrace';
import { formatRate } from '@/features/supplier/aggregate';
import type { SupplierPortrait } from '@/features/supplier/portrait';
import {
  formatDays,
  formatRatioChange,
  formatScore,
  formatWan,
  ratingLabel,
  scoreSuppliers,
} from '@/features/supplier/scorecard';
import {
  scorePolicy,
  type ScoreWeights,
} from '@/features/supplier/supplierTargets';

const stickyHead = 'data-head sticky top-0 px-2 py-1.5 text-left font-medium';

function toPercent(weights: ScoreWeights): ScoreWeights {
  return {
    timeliness: weights.timeliness * 100,
    quality: weights.quality * 100,
    scale: weights.scale * 100,
    agility: weights.agility * 100,
  };
}

const WEIGHT_FIELDS: Array<{ key: keyof ScoreWeights; label: string }> = [
  { key: 'timeliness', label: '及时率权重' },
  { key: 'quality', label: '合格率权重' },
  { key: 'scale', label: '规模权重' },
  { key: 'agility', label: '敏捷权重' },
];

function ratingClass(rating: string | null): string {
  if (rating === 'A') {
    return 'bg-emerald-500 text-white';
  }
  if (rating === 'B') {
    return 'bg-sky-500 text-white';
  }
  if (rating === 'C') {
    return 'bg-amber-500 text-white';
  }
  return 'bg-zinc-200 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300';
}

export function ScorecardPanel({
  portraits,
  ready,
  loading,
  visible,
  periodEnd = '',
  failure,
}: {
  visible?: Set<string>;
  periodEnd?: string;
  failure?: boolean;
  portraits: SupplierPortrait[];
  ready: boolean;
  loading: boolean;
}) {
  const [custom, setCustom] = useState<ScoreWeights>();
  const [trace, setTrace] = useState<string | null>(null);
  const policy = scorePolicy(periodEnd);
  const defaults = useMemo(() => toPercent(policy.weights), [policy]);
  const percent = custom ?? defaults;
  const total =
    percent.timeliness + percent.quality + percent.scale + percent.agility;
  const valid =
    total > 0 &&
    Object.values(percent).every(
      (v) => Number.isFinite(v) && v >= 0 && v <= 100,
    );
  const trial = WEIGHT_FIELDS.some(({ key }) => percent[key] !== defaults[key]);
  const rows = useMemo(
    () =>
      valid
        ? scoreSuppliers(
            portraits,
            percent,
            policy,
            trial ? 'trial' : 'reference',
          ).filter((row) => !visible || visible.has(row.supplier))
        : [],
    [portraits, percent, valid, visible, policy, trial],
  );
  const groups = [
    {
      label: '参考评级 · 按综合评分排序',
      entries: rows.filter((row) => row.rating != null),
    },
    {
      label: '未评级 · 按供应商名称排列，试算分不参与排名',
      entries: rows.filter((row) => row.rating == null),
    },
  ];
  const selected = rows.find((r) => r.supplier === trace);
  return (
    <section id="supplier-scorecard" className="mt-8 scroll-mt-24">
      <h2 className="mb-2 text-lg font-medium">供应商综合评分卡</h2>
      <p className="mb-3 text-sm leading-6 text-zinc-500 dark:text-zinc-400">
        综合评分 = 已到期履约率 × 及时率权重 + 已检数量合格率 × 合格率权重 +
        供货规模分 × 规模权重 + 交付敏捷分 × 敏捷权重。A 优秀 ≥ {policy.a}，B
        良好 ≥ {policy.b} 且低于 {policy.a}，C 待改进低于 {policy.b}。
      </p>
      <p className="mb-3 text-xs text-muted-foreground">
        参考规则 {policy.version} · 同期全部 {portraits.length}{' '}
        家供应商为比较范围。入库额缺失时按采购额单独试算。至少{' '}
        {policy.minOrders} 条已到期订单分录、{policy.minInspections}{' '}
        条有效检验分录且指标完整才显示参考等级。试算按可用权重折算。平均交付按收料通知单加权。入库按入库单日，采购按交期。同比对照去年相同自然月，当月数据截至今天。点击履约率查看原单。
      </p>
      <div className="mb-4 flex flex-wrap items-end gap-3">
        {WEIGHT_FIELDS.map((field) => (
          <label key={field.key} className="text-xs text-zinc-500">
            {field.label}
            <input
              aria-label={field.label}
              type="number"
              min={0}
              max={100}
              step={1}
              className="mt-1 block h-9 w-24 rounded-md border border-zinc-200 bg-white px-2 text-sm text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
              value={
                Number.isFinite(percent[field.key]) ? percent[field.key] : ''
              }
              onChange={(event) => {
                const next = event.target.valueAsNumber;
                setCustom((current) => ({
                  ...(current ?? defaults),
                  [field.key]: next,
                }));
              }}
            />
          </label>
        ))}
        <p className="pb-2 text-xs text-zinc-500">
          合计 {Number.isFinite(total) ? total : 0}%
          {valid && Math.abs(total - 100) > 0.01 ? '，评分时按比例归一' : ''}
        </p>
        <button
          type="button"
          className="mb-2 text-sm underline"
          onClick={() => setCustom(undefined)}
        >
          恢复默认
        </button>
        {trial ? (
          <span className="pb-2 text-xs text-amber-600">
            个人试算 · 不出等级，离开页面后恢复默认
          </span>
        ) : null}
      </div>
      {!valid ? (
        <p role="alert">权重须在 0 至 100 之间，合计须大于零。请调整后再试。</p>
      ) : failure ? (
        <p>数据源未就绪，已暂停综合评分。</p>
      ) : loading ? (
        <p className="text-sm text-zinc-500">正在汇总供应商指标…</p>
      ) : !ready ? (
        <p className="text-sm text-zinc-500">
          连接金蝶后，这里按及时率、合格率、金额和交付天数计算评分。
        </p>
      ) : rows.length === 0 ? (
        <p className="text-sm text-zinc-500">当前筛选下没有供应商。</p>
      ) : (
        <div className="overflow-auto rounded-xl border border-zinc-200 dark:border-zinc-800">
          <table className="w-full min-w-[1160px] border-separate border-spacing-0 text-sm">
            <thead>
              <tr className="text-xs text-zinc-500 dark:text-zinc-400">
                <th className={stickyHead}>供应商</th>
                <th className={`${stickyHead} text-right`}>含税入库额（万）</th>
                <th className={`${stickyHead} text-right`}>入库单量</th>
                <th className={`${stickyHead} text-right`}>已到期履约率</th>
                <th className={`${stickyHead} text-right`}>已检数量合格率</th>
                <th className={`${stickyHead} text-right`}>平均交付（天）</th>
                <th className={`${stickyHead} text-right`}>评分 / 试算</th>
                <th className={stickyHead}>样本与覆盖权重</th>
                <th className={stickyHead}>参考评级</th>
              </tr>
            </thead>
            {groups
              .filter((g) => g.entries.length > 0)
              .map((group) => (
                <tbody key={group.label}>
                  <tr>
                    <th
                      colSpan={9}
                      scope="rowgroup"
                      className="bg-muted/70 px-2 py-2 text-left text-xs font-medium"
                    >
                      {group.label} · {group.entries.length} 家
                    </th>
                  </tr>
                  {group.entries.map((row) => {
                    const change = formatRatioChange(row.amountChange);
                    return (
                      <tr
                        key={row.supplier}
                        className="border-b border-zinc-100 dark:border-zinc-800"
                      >
                        <td className="px-2 py-2">
                          <div>{row.supplier}</div>
                          {row.category ? (
                            <div className="text-xs text-zinc-500">
                              品类 {row.category}
                            </div>
                          ) : null}
                        </td>
                        <td className="px-2 py-2 text-right tabular-nums">
                          <span
                            className="whitespace-nowrap"
                            title={
                              row.instockAmount == null
                                ? undefined
                                : row.instockAmount.toLocaleString('zh-CN', {
                                    minimumFractionDigits: 2,
                                    maximumFractionDigits: 6,
                                  }) +
                                  ' ' +
                                  (row.portrait.currency ?? '')
                            }
                          >
                            {formatWan(row.instockAmount)}{' '}
                            {row.instockAmount == null
                              ? null
                              : row.portrait.currency}
                          </span>
                          {!!row.portrait.directOnlyLines && (
                            <div className="text-xs text-muted-foreground">
                              按原单计入 {row.portrait.directOnlyLines}{' '}
                              条未匹配订单的分录
                            </div>
                          )}
                          {change ? (
                            <span
                              className={
                                (row.amountChange ?? 0) < 0
                                  ? 'ml-1 text-red-600'
                                  : 'ml-1 text-emerald-600'
                              }
                            >
                              {change}
                            </span>
                          ) : (
                            <span className="ml-1 text-xs text-muted-foreground">
                              {row.changeReason}
                            </span>
                          )}
                          {row.scaleBasis === 'purchase' ? (
                            <div className="text-xs">规模按采购额试算</div>
                          ) : null}
                        </td>
                        <td className="px-2 py-2 text-right tabular-nums">
                          {row.instockOrderCount == null
                            ? '—'
                            : row.instockOrderCount}
                        </td>
                        <td className="px-2 py-2 text-right tabular-nums">
                          {row.portrait.traces?.length ? (
                            <button
                              type="button"
                              className="underline"
                              aria-label={'追溯到货分录 ' + row.supplier}
                              onClick={() => setTrace(row.supplier)}
                            >
                              {formatRate(row.timeliness)}
                            </button>
                          ) : (
                            formatRate(row.timeliness)
                          )}
                        </td>
                        <td className="px-2 py-2 text-right tabular-nums">
                          {formatRate(row.quality)}
                          {!!row.portrait.unqualifiedEvents && (
                            <div className="text-xs text-amber-700 dark:text-amber-400">
                              {row.portrait.unqualifiedEvents} 条不合格分录
                            </div>
                          )}
                        </td>
                        <td className="px-2 py-2 text-right tabular-nums">
                          {formatDays(row.deliveryDays)}
                        </td>
                        <td className="whitespace-nowrap px-2 py-2 text-right tabular-nums font-medium">
                          {row.rating
                            ? formatScore(row.score, policy)
                            : row.trialScore != null
                              ? '试算 ' + formatScore(row.trialScore, policy)
                              : '—'}
                        </td>
                        <td className="px-2 py-2 text-xs">
                          到期 / 订单分录{' '}
                          {row.portrait.matureSamples ??
                            row.portrait.orderSamples ??
                            0}{' '}
                          / {row.portrait.orderSamples ?? 0} · 检验{' '}
                          {row.portrait.inspectionSamples ?? 0} ·{' '}
                          {(row.coverage * 100).toFixed(0)}%
                        </td>
                        <td className="px-2 py-2">
                          <span
                            className={`inline-flex rounded-full px-2 py-0.5 text-xs ${ratingClass(row.rating)}`}
                          >
                            {row.rating
                              ? row.rating + ' ' + ratingLabel(row.rating)
                              : row.withheld.join('、') || '—'}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              ))}
          </table>
        </div>
      )}
      {selected ? (
        <ReceiptTrace
          key={selected.supplier}
          portrait={selected.portrait}
          onClose={() => setTrace(null)}
        />
      ) : null}
    </section>
  );
}
