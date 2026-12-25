import { OrganizationSelect } from '@/features/analysis/OrganizationSelect';
import type { OrganizationScope } from '@/features/analysis/sourceRules';
import { inspectionSummary, receiptCoverage } from './inspectionSummary';
import { InspectionSummary } from './InspectionOverview';
import { Link, useSearchParams } from 'react-router-dom';
import { noteSource } from '@/store/useDiagnostics';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { LayoutItem } from 'react-grid-layout';
import {
  formatRate,
  matchSupplier,
  monthInRange,
  monthOverallRate,
  orderedMonthRange,
  productDetails,
  recentMonths,
  supplierMonthRates,
  type InspectLine,
  type SupplierMatch,
  type SupplierMonthRates,
} from '@/features/supplier/aggregate';
import { AftersaleQualityPanel } from '@/features/supplier/AftersaleQualityPanel';
import { DashboardGrid } from '@/features/supplier/DashboardGrid';
import { loadInspectLines } from '@/features/supplier/load';
import { PanelFilterButton } from '@/features/supplier/PanelFilterButton';
import {
  TimelinessPanel,
  type ArrivalPanelState,
} from '@/features/supplier/TimelinessPanel';
import { QuadrantPanel } from '@/features/supplier/QuadrantPanel';
import { RiskPanel } from '@/features/supplier/RiskPanel';
import { ScorecardPanel } from '@/features/supplier/ScorecardPanel';
import { supplierDirectory } from './sourceFields';
import { buildPortraits } from '@/features/supplier/portrait';
import {
  EMPTY_PANEL_FILTER,
  loadPanelFilter,
  savePanelFilter,
  whenFiltersHydrated,
  type PanelFilter,
} from '@/features/supplier/panelFilter';
import {
  DEFAULT_VISIBLE_PANELS,
  loadVisiblePanels,
  saveVisiblePanels,
  SUPPLIER_PANELS,
  whenVisibilityHydrated,
  type SupplierPanelId,
} from '@/features/supplier/panelVisibility';
import { useBusinessDay } from '@/lib/useBusinessDay';
import { BUSINESS_TIME_ZONE } from '@/lib/businessDate';
import { connectionKey, useKingdeeStore } from '@/store/useKingdeeStore';

const LAYOUT_KEY = 'supplier-evaluation-layout-v2';
const PAGE_SIZE = 20;
const stickyHead = 'data-head sticky top-0 px-2 py-1.5 text-left font-medium';

type WidgetId = 'summary' | 'detail';

const WIDGETS: { id: WidgetId; title: string }[] = [
  { id: 'summary', title: '近6个月供应商已检数量合格率' },
  { id: 'detail', title: '检验单明细' },
];

const DEFAULT_LAYOUT: LayoutItem[] = [
  { i: 'summary', x: 0, y: 0, w: 12, h: 8, minW: 4, minH: 4 },
  { i: 'detail', x: 0, y: 8, w: 12, h: 12, minW: 4, minH: 6 },
];

function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message.trim()) {
    return error.message;
  }
  return '读取检验单失败。';
}

function supplierNames(lines: InspectLine[]): string[] {
  return [...new Set(lines.map((line) => line.supplier).filter(Boolean))].sort(
    (left, right) => left.localeCompare(right, 'zh'),
  );
}

function sameNames(left: string[], right: string[]): boolean {
  return (
    left.length === right.length &&
    left.every((item, index) => item === right[index])
  );
}

function filterActive(filter: PanelFilter): boolean {
  return Boolean(filter.supplier.trim() || filter.monthFrom || filter.monthTo);
}

function usePanelFilter(
  panel: 'inspect' | 'timeliness' | 'aftersale',
  onError: (message: string) => void,
  temporary = false,
): [PanelFilter, (filter: PanelFilter) => void] {
  const [filter, setFilter] = useState<PanelFilter>(EMPTY_PANEL_FILTER);
  useEffect(() => {
    if (temporary) return;
    let cancelled = false;
    void whenFiltersHydrated()
      .then(() => {
        if (!cancelled) {
          setFilter(loadPanelFilter(panel));
        }
      })
      .catch(() => {
        if (!cancelled) onError('筛选偏好读取失败，使用本次会话的筛选。');
      });
    return () => {
      cancelled = true;
    };
  }, [panel, onError, temporary]);
  const update = useCallback(
    (next: PanelFilter) => {
      setFilter(next);
      if (temporary) return;
      void (async () => savePanelFilter(panel, next))().catch(() =>
        onError('筛选偏好未写入本机，下次进入可能恢复旧值。'),
      );
    },
    [panel, onError, temporary],
  );
  return [filter, update];
}

type Source = 'inspect' | 'timeliness';
export function SupplierRoute() {
  const [params] = useSearchParams();
  const source = params.get('source');
  return (
    <SupplierEvaluationPage
      source={
        source === 'inspect' || source === 'timeliness' ? source : undefined
      }
    />
  );
}
interface EmbeddedReview {
  organization?: OrganizationScope;
}
export function SupplierEvaluationPage({
  source,
  embedded,
}: { source?: Source; embedded?: EmbeddedReview } = {}) {
  const scope = useKingdeeStore(connectionKey);
  const day = useBusinessDay();
  return (
    <Evaluation
      key={JSON.stringify([scope, day, source, embedded?.organization])}
      day={day}
      source={source}
      embedded={embedded}
    />
  );
}
function Evaluation({
  day,
  source,
  embedded,
}: {
  day: string;
  source?: Source;
  embedded?: EmbeddedReview;
}) {
  const [organization, setOrganization] = useState<
    OrganizationScope | undefined
  >(embedded?.organization);
  const local = !!embedded;
  const sessionId = useKingdeeStore((state) => state.sessionId);
  const today = useMemo(() => new Date(day + 'T12:00:00'), [day]);
  const [preferenceError, reportPreference] = useState('');
  const [reloadInspect, setReloadInspect] = useState(0);
  const [reloadArrival, setReloadArrival] = useState(0);
  const [updated, setUpdated] = useState('');
  const [arrivalUpdated, setArrivalUpdated] = useState('');
  const [linked, setLinked] = useState(true);
  const months = useMemo(() => recentMonths(today), [today]);
  const [rawInspection, setLines] = useState<InspectLine[] | null>(null);
  const [loading, setLoading] = useState(Boolean(sessionId));
  const [error, setError] = useState<string | null>(null);
  const [inspectFilter, setInspectFilter] = usePanelFilter(
    'inspect',
    reportPreference,
    local,
  );
  const [timelinessLocal, setTimelinessLocal] = usePanelFilter(
    'timeliness',
    reportPreference,
    local,
  );
  const [aftersaleLocal, setAftersaleLocal] = usePanelFilter(
    'aftersale',
    reportPreference,
    local,
  );
  const timelinessFilter = linked ? inspectFilter : timelinessLocal;
  const aftersaleFilter = linked ? inspectFilter : aftersaleLocal;
  const [aftersaleSuppliers, setAftersaleSuppliers] = useState<string[]>([]);
  const [arrivalSuppliers, setArrivalSuppliers] = useState<string[]>([]);
  const [visiblePanels, setVisiblePanels] = useState<SupplierPanelId[]>(
    source
      ? [source]
      : local
        ? DEFAULT_VISIBLE_PANELS.filter((p) => p !== 'aftersale')
        : DEFAULT_VISIBLE_PANELS,
  );
  const [visibilityReady, setVisibilityReady] = useState(false);
  const [arrival, setArrival] = useState<ArrivalPanelState | null>(null);
  const handleArrival = useCallback((state: ArrivalPanelState) => {
    setArrival((current) => (current === state ? current : state));
  }, []);
  const arrivalSource = arrival?.sources;
  const lines = useMemo(() => {
    if (!rawInspection) return null;
    const local = supplierDirectory(rawInspection);
    const align = arrivalSource?.prepared.align;
    return rawInspection.map((row) => (align ? align(local(row)) : local(row)));
  }, [rawInspection, arrivalSource]);
  useEffect(() => {
    if (arrival?.error) noteSource('到货', false);
  }, [arrival?.error]);
  useEffect(() => {
    if (arrivalSource) noteSource('到货', true);
    setArrivalUpdated(arrivalSource ? new Date().toLocaleTimeString() : '');
  }, [arrivalSource]);
  const handleCatalog = useCallback(
    (catalog: { suppliers: string[]; months: string[] }) => {
      setAftersaleSuppliers((current) =>
        sameNames(current, catalog.suppliers) ? current : catalog.suppliers,
      );
    },
    [],
  );
  const handleArrivalCatalog = useCallback((suppliers: string[]) => {
    setArrivalSuppliers((current) =>
      sameNames(current, suppliers) ? current : suppliers,
    );
  }, []);

  useEffect(() => {
    if (source || local) {
      setVisibilityReady(true);
      return;
    }
    let cancelled = false;
    void whenVisibilityHydrated()
      .then(() => {
        if (!cancelled) {
          setVisiblePanels(loadVisiblePanels());
          setVisibilityReady(true);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setVisiblePanels([]);
          setVisibilityReady(true);
          reportPreference('未能恢复面板偏好。请重新选择要查看的面板。');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [source, local]);

  const isVisible = useCallback(
    (panel: SupplierPanelId) => visiblePanels.includes(panel),
    [visiblePanels],
  );
  const togglePanel = (panel: SupplierPanelId) => {
    const next = visiblePanels.includes(panel)
      ? visiblePanels.filter((id) => id !== panel)
      : [...visiblePanels, panel];
    setVisiblePanels(next);
    if (local) return;
    void (async () => saveVisiblePanels(next))().catch(() =>
      reportPreference('面板可见性未保存，本次选择仍然有效。'),
    );
  };
  const needInsights =
    isVisible('quadrant') || isVisible('risk') || isVisible('scorecard');
  const needInspect = visibilityReady && (isVisible('inspect') || needInsights);
  const needArrival =
    visibilityReady && (isVisible('timeliness') || needInsights);
  useEffect(() => {
    if (!needArrival) {
      setArrival(null);
      setArrivalSuppliers([]);
    }
  }, [needArrival]);
  useEffect(() => {
    setLines(null);
    setUpdated('');
    setError(null);
    if (!sessionId || !needInspect) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    const controller = new AbortController();
    loadInspectLines(today, controller.signal, organization)
      .then((loaded) => {
        if (!cancelled) {
          noteSource('检验', true);
          setLines(loaded);
          setUpdated(new Date().toLocaleTimeString());
          setLoading(false);
        }
      })
      .catch((caught: unknown) => {
        if (!cancelled) {
          setLines(null);
          noteSource('检验', false);
          setError(errorMessage(caught));
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [sessionId, today, needInspect, reloadInspect, organization]);

  const [unit, setUnit] = useState('');
  const unitRows = useMemo(
    () => inspectionSummary(lines ?? [], inspectFilter),
    [lines, inspectFilter],
  );
  const coverage = useMemo(
    () =>
      arrivalSource
        ? receiptCoverage(arrivalSource.receive, inspectFilter, day, months)
        : undefined,
    [arrivalSource, inspectFilter, day, months],
  );
  const units = unitRows.map((row) => row.unit);
  const selectedUnit = units.includes(unit) ? unit : units[0];
  const inspectLines = useMemo(
    () =>
      lines?.filter((row) => (row.unit || '单位未提供') === selectedUnit) ?? [],
    [lines, selectedUnit],
  );
  const rates = useMemo(() => {
    const table = supplierMonthRates(inspectLines, months);
    return table.filter((row) =>
      matchSupplier(
        row.supplier,
        inspectFilter.supplier,
        inspectFilter.supplierOp,
      ),
    );
  }, [inspectFilter, inspectLines, months]);
  const supplierOptions = useMemo(() => {
    const names = [
      ...new Set([
        ...(lines ? supplierNames(lines) : []),
        ...aftersaleSuppliers,
        ...arrivalSuppliers,
      ]),
    ].sort((left, right) => left.localeCompare(right, 'zh'));
    return names.map((name) => ({ value: name, label: name }));
  }, [aftersaleSuppliers, arrivalSuppliers, lines]);
  const portraits = useMemo(() => {
    if (!needInsights || !lines || !arrival?.sources) return [];
    const year = today.getFullYear();
    const month = String(today.getMonth() + 1).padStart(2, '0');
    const day = String(today.getDate()).padStart(2, '0');
    const sources = arrival?.sources;
    return buildPortraits({
      inspect: lines ?? [],
      lines: sources?.lines ?? [],
      referenceLines: sources?.referenceLines,
      returns: sources.returns,
      priceLines: sources.priceLines,
      prepared: sources.prepared,
      missingSource: sources.incomplete,
      receipts: sources?.receive ?? [],
      instock: sources?.instock ?? [],
      timelinessSource: arrival?.source,
      monthFrom: inspectFilter.monthFrom,
      monthTo: inspectFilter.monthTo,
      months,
      today: `${year}-${month}-${day}`,
      graceDays: arrival?.graceDays ?? 0,
      supplier: '',
      supplierOp: 'contains',
    });
  }, [
    arrival,
    lines,
    months,
    today,
    needInsights,
    inspectFilter.monthFrom,
    inspectFilter.monthTo,
  ]);
  const visiblePortraits = useMemo(
    () =>
      portraits.filter((item) =>
        matchSupplier(
          item.supplier,
          inspectFilter.supplier,
          inspectFilter.supplierOp,
        ),
      ),
    [portraits, inspectFilter],
  );
  const visibleNames = useMemo(
    () => new Set(visiblePortraits.map((p) => p.supplier)),
    [visiblePortraits],
  );
  const failed = !!(error || arrival?.error);
  const insightsLoading =
    Boolean(sessionId) &&
    !failed &&
    (loading || !lines || !arrival || arrival.loading);
  const insightsReady =
    Boolean(sessionId && lines && arrivalSource) && !insightsLoading && !failed;
  const globalFilter = (
    <PanelFilterButton
      filter={inspectFilter}
      suppliers={supplierOptions}
      active={filterActive(inspectFilter)}
      onChange={setInspectFilter}
      linked
    />
  );
  const refreshInspect = () => {
    setLines(null);
    setReloadInspect((i) => i + 1);
  };
  const refreshArrival = () => {
    setArrival(null);
    setReloadArrival((i) => i + 1);
  };
  const renderBody = (id: WidgetId) => {
    if (id === 'summary') {
      return <SummaryTable rates={rates} />;
    }
    return (
      <DetailPanel
        lines={inspectLines}
        supplier={inspectFilter.supplier}
        supplierOp={inspectFilter.supplierOp}
        monthFrom={inspectFilter.monthFrom}
        monthTo={inspectFilter.monthTo}
      />
    );
  };

  return (
    <div className="w-full min-w-0 px-4 py-5 lg:px-6">
      <div className="mb-4 space-y-2 rounded-xl border bg-card p-4 text-sm">
        <div className="flex flex-wrap items-center gap-3">
          {local ? (
            <h2 className="text-lg font-semibold">供应商履约与评价</h2>
          ) : (
            <h1 className="text-xl font-semibold">供应商评价</h1>
          )}
          {!local && (
            <OrganizationSelect
              scope={organization}
              onChange={(next) => {
                setLines(null);
                setArrival(null);
                setArrivalSuppliers([]);
                setOrganization(next);
              }}
            />
          )}
          {organization && (
            <span className="text-xs text-muted-foreground">
              检验按{organization.role === 'purchase' ? '来源' : '质检'}
              组织筛选，售后月表无组织字段。
            </span>
          )}
          <span className="text-xs text-muted-foreground">
            业务日 {day} · {BUSINESS_TIME_ZONE}
          </span>
          <button
            type="button"
            className="ml-auto rounded-md border px-3 py-1 disabled:opacity-40"
            disabled={
              !sessionId ||
              (!needInspect && !needArrival) ||
              loading ||
              arrival?.loading
            }
            onClick={() => {
              if (needInspect) refreshInspect();
              if (needArrival) refreshArrival();
            }}
          >
            刷新数据
          </button>
          {globalFilter}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <span>
            查看范围 ·{' '}
            {inspectFilter.supplier
              ? {
                  eq: '等于',
                  neq: '不等于',
                  contains: '包含',
                  notContains: '不包含',
                }[inspectFilter.supplierOp] +
                ' ' +
                inspectFilter.supplier
              : '全部供应商'}{' '}
            · {inspectFilter.monthFrom || months[0]} 至{' '}
            {inspectFilter.monthTo || months.at(-1)}
          </span>
          <button
            type="button"
            className="underline"
            aria-pressed={linked}
            onClick={() => setLinked((v) => !v)}
          >
            {linked
              ? '已联动 · 改为局部筛选'
              : '到货和售后仅筛本面板 · 恢复联动'}
          </button>
          {filterActive(inspectFilter) ? (
            <button
              type="button"
              className="underline"
              onClick={() => setInspectFilter(EMPTY_PANEL_FILTER)}
            >
              清空全局筛选
            </button>
          ) : null}
          {needArrival && arrival ? (
            <span>
              到货按{arrival.source === 'receive' ? '收料通知单' : '采购入库单'}{' '}
              · 宽限 {arrival.graceDays} 天
            </span>
          ) : null}
        </div>
        {sessionId ? (
          <div
            className="flex flex-wrap gap-4 text-xs text-muted-foreground"
            aria-live="polite"
          >
            {needInspect ? (
              <span>
                检验单 ·{' '}
                {error
                  ? '读取失败'
                  : lines
                    ? (lines.length ? lines.length + ' 条' : '无数据') +
                      ' ' +
                      updated
                    : '读取中'}
              </span>
            ) : null}
            {needArrival ? (
              <span>
                到货单 ·{' '}
                {arrival?.error
                  ? '读取失败'
                  : arrivalSource
                    ? (arrivalSource.lines.length
                        ? '订单 ' +
                          arrivalSource.lines.length +
                          ' 条 · 收料 ' +
                          arrivalSource.receive.length +
                          ' 条 · 入库 ' +
                          arrivalSource.instock.length +
                          ' 条'
                        : '无订单') +
                      ' ' +
                      arrivalUpdated
                    : '读取中'}
              </span>
            ) : null}
            {insightsReady ? (
              <span>
                当前 {visibleNames.size} 家 · 逾期未到{' '}
                {visiblePortraits.reduce((n, p) => n + p.overdueLines, 0)} 行
              </span>
            ) : null}
          </div>
        ) : null}
        {error ? (
          <div role="alert" className="text-destructive">
            {!isVisible('inspect') ? error : null}{' '}
            <button
              type="button"
              className="underline"
              onClick={refreshInspect}
            >
              重试检验单
            </button>
          </div>
        ) : null}
        {arrival?.error ? (
          <div role="alert" className="text-destructive">
            {!isVisible('timeliness') ? arrival.error : null}{' '}
            <button
              type="button"
              className="underline"
              onClick={refreshArrival}
            >
              重试到货单
            </button>
          </div>
        ) : null}
        {failed && needInsights ? (
          <p>
            数据源不完整，已暂停综合评价与风险建议。可继续查看已取回的单项。
          </p>
        ) : null}
        {preferenceError ? <p role="alert">{preferenceError}</p> : null}
        <div className="flex flex-wrap gap-4 text-xs">
          {SUPPLIER_PANELS.filter((p) => isVisible(p.id)).map((p) => (
            <button
              className="underline"
              key={p.id}
              type="button"
              onClick={() =>
                document
                  .getElementById('supplier-' + p.id)
                  ?.scrollIntoView?.({ block: 'start' })
              }
            >
              查看{p.label}
            </button>
          ))}
        </div>
      </div>
      {source ? (
        <nav
          className="mb-4 flex flex-wrap items-center gap-3 text-sm"
          aria-label="数据源详情"
        >
          <span>
            仅查看{source === 'inspect' ? '检验单' : '到货单'} ·
            保留原有面板设置
          </span>
          <Link to="/analysis/supplier" className="underline">
            返回完整评价
          </Link>
        </nav>
      ) : (
        <nav
          className="mb-4 flex flex-wrap items-center gap-2"
          aria-label="供应商评价面板"
        >
          {SUPPLIER_PANELS.map((panel) => {
            const checked = isVisible(panel.id);
            return (
              <label
                key={panel.id}
                className={`flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 text-sm transition-colors ${
                  checked
                    ? 'border-[var(--buzz-green)]/60 bg-[var(--buzz-green)]/12 text-[var(--buzz-green)]'
                    : 'border-black/10 bg-card text-[var(--buzz-silver)] hover:bg-black/5 dark:border-white/15 dark:bg-black/25 dark:hover:bg-white/10'
                }`}
              >
                <input
                  type="checkbox"
                  className="h-3.5 w-3.5 accent-[var(--buzz-green)]"
                  checked={checked}
                  disabled={!visibilityReady}
                  onChange={() => togglePanel(panel.id)}
                />
                {panel.label}
              </label>
            );
          })}
        </nav>
      )}
      {isVisible('inspect') ? (
        <section id="supplier-inspect" className="scroll-mt-24">
          <header className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-medium">到货检验分析</h2>
            {units.length > 1 ? (
              <label className="text-sm">
                仅检验面板 · 分单位查看{' '}
                <select
                  value={selectedUnit}
                  onChange={(event) => setUnit(event.target.value)}
                >
                  {units.map((u) => (
                    <option key={u}>{u}</option>
                  ))}
                </select>
              </label>
            ) : null}
            {globalFilter}
          </header>
          {!sessionId ? (
            <p className="text-sm text-zinc-500 dark:text-zinc-400">
              请先点击右上角「连接金蝶」完成登录。
            </p>
          ) : null}
          {sessionId && loading && lines == null ? (
            <p className="text-sm text-zinc-500 dark:text-zinc-400">
              正在加载检验单…
            </p>
          ) : null}
          {error ? (
            <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
          ) : null}
          {sessionId && lines != null ? (
            <>
              <InspectionSummary
                rows={unitRows}
                selected={selectedUnit}
                select={setUnit}
                coverage={coverage}
              />
              <DashboardGrid
                storageKey={LAYOUT_KEY}
                widgets={WIDGETS}
                defaultLayout={DEFAULT_LAYOUT}
                render={renderBody}
              />
            </>
          ) : null}
        </section>
      ) : null}
      {needArrival || (!sessionId && isVisible('timeliness')) ? (
        <div className={isVisible('timeliness') ? undefined : 'hidden'}>
          <TimelinessPanel
            key={JSON.stringify(organization ?? null)}
            organization={organization}
            sessionId={sessionId}
            reload={reloadArrival}
            supplier={timelinessFilter.supplier}
            supplierOp={timelinessFilter.supplierOp}
            monthFrom={timelinessFilter.monthFrom}
            monthTo={timelinessFilter.monthTo}
            months={months}
            today={today}
            onCatalog={handleArrivalCatalog}
            onArrivalState={handleArrival}
            filterSlot={
              <PanelFilterButton
                filter={timelinessFilter}
                suppliers={supplierOptions}
                active={filterActive(timelinessFilter)}
                linked={linked}
                onChange={linked ? setInspectFilter : setTimelinessLocal}
              />
            }
          />
        </div>
      ) : null}
      {isVisible('aftersale') && (visibilityReady || !sessionId) ? (
        <div>
          <AftersaleQualityPanel
            supplier={aftersaleFilter.supplier}
            supplierOp={aftersaleFilter.supplierOp}
            monthFrom={aftersaleFilter.monthFrom}
            monthTo={aftersaleFilter.monthTo}
            onCatalog={handleCatalog}
            filterSlot={
              <PanelFilterButton
                filter={aftersaleFilter}
                suppliers={supplierOptions}
                active={filterActive(aftersaleFilter)}
                linked={linked}
                onChange={linked ? setInspectFilter : setAftersaleLocal}
              />
            }
          />
        </div>
      ) : null}
      {isVisible('quadrant') && !failed ? (
        <QuadrantPanel
          portraits={visiblePortraits}
          ready={insightsReady}
          loading={insightsLoading}
        />
      ) : null}
      <div hidden={!isVisible('scorecard')}>
        <ScorecardPanel
          failure={failed}
          portraits={portraits}
          visible={visibleNames}
          periodEnd={inspectFilter.monthTo || months.at(-1)}
          ready={insightsReady}
          loading={insightsLoading}
        />
      </div>
      {isVisible('risk') && !failed ? (
        <RiskPanel
          portraits={visiblePortraits}
          ready={insightsReady}
          loading={insightsLoading}
        />
      ) : null}
    </div>
  );
}

function TablePager({
  page,
  total,
  onPage,
}: {
  page: number;
  total: number;
  onPage: (page: number) => void;
}) {
  if (total <= PAGE_SIZE) {
    return null;
  }
  const pageCount = Math.ceil(total / PAGE_SIZE);
  return (
    <div className="flex items-center justify-end gap-2 border-t border-zinc-200 px-2 py-1.5 text-xs dark:border-zinc-800">
      <span className="mr-auto text-zinc-500 dark:text-zinc-400">
        共 {total} 条
      </span>
      <button
        type="button"
        className="rounded-md border border-zinc-200 px-2 py-1 disabled:opacity-40 dark:border-zinc-700"
        disabled={page <= 0}
        onMouseDown={(event) => event.stopPropagation()}
        onClick={() => onPage(page - 1)}
      >
        上一页
      </button>
      <span className="tabular-nums">
        第 {page + 1} / {pageCount} 页
      </span>
      <button
        type="button"
        className="rounded-md border border-zinc-200 px-2 py-1 disabled:opacity-40 dark:border-zinc-700"
        disabled={page + 1 >= pageCount}
        onMouseDown={(event) => event.stopPropagation()}
        onClick={() => onPage(page + 1)}
      >
        下一页
      </button>
    </div>
  );
}

function SummaryTable({ rates }: { rates: SupplierMonthRates[] }) {
  const [page, setPage] = useState(0);
  const months = rates[0]?.months.map((item) => item.month) ?? [];
  const pageCount = Math.max(1, Math.ceil(rates.length / PAGE_SIZE));
  const current = Math.min(page, pageCount - 1);
  const visible = rates.slice(current * PAGE_SIZE, (current + 1) * PAGE_SIZE);

  useEffect(() => {
    setPage(0);
  }, [rates]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="min-h-0 flex-1 overflow-auto">
        <table className="w-full border-separate border-spacing-0 text-sm">
          <thead>
            <tr className="text-left text-xs text-zinc-500 dark:text-zinc-400">
              <th className={stickyHead}>供应商</th>
              {months.map((item) => (
                <th key={item} className={`${stickyHead} text-right`}>
                  {item}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rates.length === 0 ? (
              <tr>
                <td
                  colSpan={Math.max(months.length + 1, 1)}
                  className="px-2 py-4 text-zinc-400"
                >
                  暂无检验数据
                </td>
              </tr>
            ) : (
              visible.map((row) => (
                <tr
                  key={row.supplier}
                  className="border-b border-zinc-100 dark:border-zinc-800"
                >
                  <td className="px-2 py-1.5">{row.supplier}</td>
                  {row.months.map((item) => (
                    <td
                      key={item.month}
                      className="px-2 py-1.5 text-right tabular-nums"
                    >
                      {formatRate(item.rate)}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      <TablePager page={current} total={rates.length} onPage={setPage} />
    </div>
  );
}

function DetailPanel({
  lines,
  supplier,
  supplierOp,
  monthFrom,
  monthTo,
}: {
  lines: InspectLine[];
  supplier: string;
  supplierOp: SupplierMatch;
  monthFrom: string;
  monthTo: string;
}) {
  const [page, setPage] = useState(0);
  const { start, end } = orderedMonthRange(monthFrom, monthTo);
  const ranged = lines.filter(
    (line) =>
      matchSupplier(line.supplier, supplier, supplierOp) &&
      monthInRange(line.month, monthFrom, monthTo),
  );
  const spansMonths = Boolean(start && end && start !== end);
  const overallRate = monthOverallRate(ranged, '', '');
  const overall = formatRate(overallRate);
  const overallPerfect = overallRate === 1;
  const rows = productDetails(ranged, '', '');
  const pageCount = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const current = Math.min(page, pageCount - 1);
  const visible = rows.slice(current * PAGE_SIZE, (current + 1) * PAGE_SIZE);

  useEffect(() => {
    setPage(0);
  }, [supplier, supplierOp, monthFrom, monthTo, rows.length]);

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <div className="flex flex-wrap items-center justify-end gap-3">
        <p className="text-right text-lg font-medium">
          {!start && !end ? '' : spansMonths ? `${start} 至 ${end}` : '当月'}
          综合已检数量合格率{' '}
          <span
            data-testid="overall-rate"
            data-tone={overallPerfect ? 'good' : 'bad'}
            className="metric-value"
          >
            {overall}
          </span>
        </p>
      </div>
      {rows.length === 0 ? (
        <p className="text-sm text-zinc-500 dark:text-zinc-400">没有质检明细</p>
      ) : (
        <div className="min-h-0 flex-1 overflow-auto">
          <table className="w-full border-separate border-spacing-0 text-sm">
            <thead>
              <tr className="text-left text-xs text-zinc-500 dark:text-zinc-400">
                <th className={stickyHead}>供应商</th>
                {spansMonths ? <th className={stickyHead}>月份</th> : null}
                <th className={stickyHead}>商品</th>
                <th className={`${stickyHead} text-right`}>已检数量</th>
                <th className={`${stickyHead} text-right`}>合格数量</th>
                <th className={`${stickyHead} text-right`}>已检数量合格率</th>
                <th className={stickyHead}>不合格原因汇总</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((row) => (
                <tr
                  key={`${row.supplier}-${row.month}-${row.materialNumber}`}
                  className="border-b border-zinc-100 dark:border-zinc-800"
                >
                  <td className="px-2 py-1.5">{row.supplier}</td>
                  {spansMonths ? (
                    <td className="px-2 py-1.5">{row.month}</td>
                  ) : null}
                  <td className="px-2 py-1.5">
                    {row.materialName || row.materialNumber}
                  </td>
                  <td className="px-2 py-1.5 text-right tabular-nums">
                    {row.arrivalQty}
                  </td>
                  <td className="px-2 py-1.5 text-right tabular-nums">
                    {row.qualifiedQty}
                  </td>
                  <td className="px-2 py-1.5 text-right tabular-nums">
                    {formatRate(row.rate)}
                  </td>
                  <td className="px-2 py-1.5">{row.reasonSummary}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <TablePager page={current} total={rows.length} onPage={setPage} />
    </div>
  );
}
