import { completeWithFreelm } from './freelm';
import { useDecision } from '@/components/shared/useDecision';
import { usePendingWork } from '@/lib/usePendingWork';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { RefreshCw, Upload } from 'lucide-react';
import type { LayoutItem } from 'react-grid-layout';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  complaintBars,
  factoryPaySlices,
  editableMonths,
  removeMonth,
  saveAftersaleMonths,
  supplierSummaries,
  type AftersaleMonth,
  type NamedValue,
} from '@/features/supplier/aftersaleQuality';
import {
  aggregateKeywords,
  enrichMonthsWithKeywords,
  type KeywordStatus,
} from '@/features/supplier/aftersaleKeywords';
import { MonthImportReview, type MonthImportPlan } from './MonthImportReview';
import { KeywordPreview } from './KeywordPreview';
import { MonthSheet } from './MonthSheet';
import { WordCloud } from '@/features/supplier/WordCloud';
import {
  ComplaintBars,
  FactoryPayPie,
} from '@/features/supplier/AftersaleCharts';
import {
  matchSupplier,
  monthInRange,
  type SupplierMatch,
} from '@/features/supplier/aggregate';
import { DashboardGrid } from '@/features/supplier/DashboardGrid';
import { db } from '@/lib/db';
import { importExcel } from '@/lib/importExcel';
import {
  privateNamespace,
  identityKey,
  useKingdeeStore,
} from '@/store/useKingdeeStore';
import { useAiConsent } from './useAiConsent';
import { createRecord, whenHydrated } from '@/lib/persistedRecord';
import type { PersistedRecord } from '@/lib/persistedRecord';

const NAMESPACE = 'supplier-aftersale';
const LAYOUT_KEY = 'supplier-aftersale-layout';

type WidgetId = 'table' | 'pie' | 'bars' | 'words';

const WIDGETS: { id: WidgetId; title: string }[] = [
  { id: 'table', title: '客诉汇总' },
  { id: 'pie', title: '工厂赔付金额' },
  { id: 'bars', title: '客诉事件' },
  { id: 'words', title: '问题关键词' },
];

const DEFAULT_LAYOUT: LayoutItem[] = [
  { i: 'table', x: 0, y: 0, w: 12, h: 10, minW: 4, minH: 6 },
  { i: 'pie', x: 0, y: 10, w: 6, h: 10, minW: 3, minH: 6 },
  { i: 'bars', x: 6, y: 10, w: 6, h: 10, minW: 3, minH: 6 },
  { i: 'words', x: 0, y: 20, w: 12, h: 10, minW: 4, minH: 6 },
];

const stickyHead = 'data-head sticky top-0 px-2 py-1.5 text-left font-medium';

interface WidgetData {
  rows: ReturnType<typeof supplierSummaries>;
  slices: ReturnType<typeof factoryPaySlices>;
  bars: ReturnType<typeof complaintBars>;
  words: NamedValue[];
  keywordStatus: KeywordStatus;
  onRefreshKeywords: () => void;
}

function keywordHint(status: KeywordStatus): string {
  if (status.status === 'running') {
    return status.total > 0
      ? `AI 正在解析问题描述 ${status.done}/${status.total}…`
      : 'AI 正在准备解析问题描述…';
  }
  if (status.status === 'partial') {
    return `AI 只解析了一部分${status.message ? `（${status.message}）` : ''}，其余关键词来自「问题小类」。`;
  }
  if (status.status === 'unavailable') {
    return `AI 不可用${status.message ? `：${status.message}` : ''}，关键词来自「问题小类」。`;
  }
  if (status.status === 'ready') {
    return '关键词由 AI 从问题描述提取，次数按当前过滤条件统计。';
  }
  return '默认使用问题小类。可在上方预览脱敏描述并手动解析。';
}

function renderWidget(id: WidgetId, data: WidgetData): ReactNode {
  if (id === 'table') {
    return <SummaryTable rows={data.rows} />;
  }
  if (id === 'pie') {
    return data.slices.length === 0 ? (
      <p className="text-sm text-zinc-500 dark:text-zinc-400">
        没有工厂赔付金额。
      </p>
    ) : (
      <FactoryPayPie slices={data.slices} />
    );
  }
  if (id === 'bars') {
    return <ComplaintBars items={data.bars} />;
  }
  return <KeywordWidget data={data} />;
}

function KeywordWidget({ data }: { data: WidgetData }) {
  const label =
    data.words.length === 0
      ? '问题关键词：暂无数据'
      : `问题关键词：${data.words
          .slice(0, 10)
          .map((word) => `${word.name} ${word.value}`)
          .join('、')}`;
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="mb-2 flex items-start justify-between gap-2 text-xs text-zinc-500 dark:text-zinc-400">
        <p className="min-w-0">{keywordHint(data.keywordStatus)}</p>
        <button
          type="button"
          aria-label="重新解析问题描述"
          title="重新调用 AI 解析问题描述"
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-zinc-800"
          onMouseDown={(event) => event.stopPropagation()}
          onClick={data.onRefreshKeywords}
        >
          <RefreshCw className="h-3.5 w-3.5" />
        </button>
      </div>
      {data.words.length === 0 ? (
        <p className="text-sm text-zinc-500 dark:text-zinc-400">
          没有可用的关键词。
        </p>
      ) : (
        <WordCloud points={data.words} label={label} />
      )}
    </div>
  );
}

function SummaryTable({
  rows,
}: {
  rows: ReturnType<typeof supplierSummaries>;
}) {
  return (
    <div className="min-h-0 flex-1 overflow-auto">
      <table className="w-full border-separate border-spacing-0 text-sm">
        <thead>
          <tr className="text-xs text-zinc-500 dark:text-zinc-400">
            <th className={stickyHead}>供应商</th>
            <th className={`${stickyHead} text-right`}>客诉事件（个）</th>
            <th className={`${stickyHead} text-right`}>产品问题数量（个）</th>
            <th className={stickyHead}>产品问题概括</th>
            <th className={stickyHead}>结案情况</th>
            <th className={`${stickyHead} text-right`}>我司赔付金额</th>
            <th className={`${stickyHead} text-right`}>工厂赔付金额</th>
            <th className={`${stickyHead} text-right`}>工厂赔付率%</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr
              key={row.supplier}
              className="border-b border-zinc-100 dark:border-zinc-800"
            >
              <td className="px-2 py-1.5">{row.supplier}</td>
              <td className="px-2 py-1.5 text-right tabular-nums">
                {row.eventCount}
              </td>
              <td className="px-2 py-1.5 text-right tabular-nums">
                {row.quantity}
              </td>
              <td className="px-2 py-1.5">{row.categories}</td>
              <td className="px-2 py-1.5">{row.closure}</td>
              <td className="px-2 py-1.5 text-right tabular-nums">
                {row.companyPayText}
              </td>
              <td className="px-2 py-1.5 text-right tabular-nums">
                {row.factoryPayText}
              </td>
              <td className="px-2 py-1.5 text-right tabular-nums">
                {row.payRateText}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message.trim()) {
    return error.message;
  }
  return '读取售后问题登记表失败。';
}

function uploadNotice(
  monthCount: number,
  skipped: { noDate: number; noSupplier: number },
): string {
  const parts: string[] = [];
  if (skipped.noDate > 0) {
    parts.push(`${skipped.noDate} 行没有登记日期`);
  }
  if (skipped.noSupplier > 0) {
    parts.push(`${skipped.noSupplier} 行没有厂家`);
  }
  const skippedText =
    parts.length > 0 ? `，跳过 ${parts.join('、')}的记录` : '';
  return `已导入 ${monthCount} 个月份的售后数据${skippedText}。`;
}

export function AftersaleQualityPanel({
  record: provided,
  supplier = '',
  supplierOp = 'eq',
  monthFrom = '',
  monthTo = '',
  onMonth,
  onCatalog,
  filterSlot,
}: {
  record?: PersistedRecord;
  supplier?: string;
  supplierOp?: SupplierMatch;
  monthFrom?: string;
  monthTo?: string;
  onMonth?: (month: string) => void;
  onCatalog?: (catalog: { suppliers: string[]; months: string[] }) => void;
  filterSlot?: ReactNode;
}) {
  const scope = useKingdeeStore(identityKey);
  const operator = useKingdeeStore((s) => s.userName || s.username);
  const ns = privateNamespace(NAMESPACE);
  const record = useMemo(() => provided ?? createRecord(ns), [provided, ns]);
  const consent = useAiConsent();
  const fileInput = useRef<HTMLInputElement>(null);
  const fileJob = useRef<AbortController | null>(null);
  const [upload, setUpload] = useState<MonthImportPlan>();
  const [reading, setReading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [preview, setPreview] = useState(false);
  const decision = useDecision();
  usePendingWork('售后月表导入', !!upload || saving || reading);
  const [months, setMonths] = useState<AftersaleMonth[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [openMonth, setOpenMonth] = useState<string | null>(null);
  const keywordJob = useRef(0);
  const keywordRequest = useRef<AbortController | null>(null);
  const [keywordStatus, setKeywordStatus] = useState<KeywordStatus>({
    status: 'idle',
    done: 0,
    total: 0,
  });

  const runKeywordExtraction = useCallback(
    async (source: AftersaleMonth[], force: boolean) => {
      if (!consent.active || !consent.isEnabled()) return;
      setPreview(false);
      const job = keywordJob.current + 1;
      keywordJob.current = job;
      keywordRequest.current?.abort();
      const request = new AbortController();
      keywordRequest.current = request;
      setKeywordStatus({ status: 'running', done: 0, total: 0 });
      try {
        const result = await enrichMonthsWithKeywords(record, source, {
          force,
          complete: (input) => completeWithFreelm(input, request.signal),
          onProgress: (done, total) => {
            if (keywordJob.current === job) {
              setKeywordStatus({ status: 'running', done, total });
            }
          },
          shouldCancel: () =>
            keywordJob.current !== job || !consent.isEnabled(),
        });
        if (keywordJob.current !== job) {
          return;
        }
        setMonths(result.months);
        setKeywordStatus({
          status: result.status,
          done: result.done,
          total: result.total,
          message: result.message,
        });
      } catch (caught) {
        if (keywordJob.current !== job) {
          return;
        }
        setKeywordStatus({
          status: 'unavailable',
          done: 0,
          total: 0,
          message: errorMessage(caught),
        });
      }
    },
    [record, consent],
  );

  useEffect(
    () => () => {
      keywordJob.current += 1;
      keywordRequest.current?.abort();
      fileJob.current?.abort();
    },
    [],
  );

  useEffect(() => {
    let cancelled = false;
    const load = () => {
      if (cancelled) return;
      try {
        const loaded = editableMonths(record).months;
        setMonths((current) =>
          !current.length && !loaded.length ? current : loaded,
        );
      } catch (e) {
        setMonths([]);
        setError(errorMessage(e));
      }
    };
    if (!db.isAvailable() || provided) load();
    else
      void whenHydrated(ns)
        .then(load)
        .catch(() => {
          if (!cancelled) setError('读取售后月表失败');
        });
    return () => {
      cancelled = true;
    };
  }, [record, ns, provided]);

  const catalogSuppliers = useMemo(
    () =>
      [
        ...new Set(
          months.flatMap((item) => item.events.map((event) => event.supplier)),
        ),
      ].sort((left, right) => left.localeCompare(right, 'zh')),
    [months],
  );
  const catalogMonths = useMemo(
    () => months.map((item) => item.month),
    [months],
  );

  useEffect(() => {
    onCatalog?.({ suppliers: catalogSuppliers, months: catalogMonths });
  }, [catalogMonths, catalogSuppliers, onCatalog]);

  const events = useMemo(
    () =>
      months
        .filter((item) => monthInRange(item.month, monthFrom, monthTo))
        .flatMap((item) => item.events)
        .filter((event) => matchSupplier(event.supplier, supplier, supplierOp)),
    [monthFrom, monthTo, months, supplier, supplierOp],
  );
  const rows = useMemo(() => supplierSummaries(events), [events]);
  const slices = useMemo(() => factoryPaySlices(rows), [rows]);
  const bars = useMemo(() => complaintBars(rows), [rows]);
  const words = useMemo(() => aggregateKeywords(events), [events]);
  const onRefreshKeywords = () => setPreview(true);
  const cancelKeywords = () => {
    keywordJob.current++;
    keywordRequest.current?.abort();
    setKeywordStatus({ status: 'idle', done: 0, total: 0 });
  };
  useEffect(() => {
    if (!consent.active) {
      cancelKeywords();
      setPreview(false);
    }
  }, [consent.active]);

  useEffect(() => {
    if (keywordStatus.status !== 'idle') {
      return;
    }
    const enriched = months.some((month) =>
      month.events.some((event) => (event.keywords?.length ?? 0) > 0),
    );
    if (enriched) {
      setKeywordStatus({ status: 'ready', done: 0, total: 0 });
    }
  }, [keywordStatus.status, months]);

  const applyUpload = async (selected: AftersaleMonth[]) => {
    if (saving || !upload || !selected.length) return;
    setSaving(true);
    cancelKeywords();
    try {
      const next = await saveAftersaleMonths(
        record,
        selected,
        upload.expected,
        operator,
      );
      setMonths(next);
      setUpload(undefined);
      setLibraryOpen(false);
      onMonth?.(selected.at(-1)?.month ?? '');
      setError(null);
      setNotice(uploadNotice(selected.length, upload.parsed.skipped));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };
  const handleFile = async (file?: File) => {
    if (!file || saving) return;
    fileJob.current?.abort();
    const controller = new AbortController();
    fileJob.current = controller;
    setReading(true);
    setUpload(undefined);
    setError(null);
    setNotice(null);
    try {
      const parsed = await importExcel('quality', file, controller.signal);
      if (controller.signal.aborted) return;
      if (!provided) await whenHydrated(ns);
      if (controller.signal.aborted) return;
      const expected = editableMonths(record).months;
      setMonths(expected);
      setUpload({ file: file.name, parsed, expected });
      setLibraryOpen(true);
    } catch (e) {
      if (!controller.signal.aborted) setError(errorMessage(e));
    } finally {
      if (!controller.signal.aborted) setReading(false);
    }
  };
  const changeVersion = async (item: AftersaleMonth, restore: boolean) => {
    if (
      !(await decision.confirm(
        item.month +
          (restore
            ? ' 将根据上一版生成新版本，继续？'
            : ' 将清理该月当前版及上一版，无法撤销。确定清理？'),
      ))
    )
      return;
    setSaving(true);
    cancelKeywords();
    try {
      const next =
        restore && item.previous
          ? await saveAftersaleMonths(record, [item.previous], months, operator)
          : await removeMonth(record, item);
      setMonths(next);
      setError(null);
      setOpenMonth(null);
      setNotice(restore ? '已恢复为新版本' : '已清理该月记录');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  if (!scope && !provided)
    return (
      <section id="supplier-aftersale" className="mt-8">
        <h2 className="text-lg font-medium">售后质量指标</h2>
        <p className="text-sm text-muted-foreground">
          请连接金蝶后查看当前账套的月表。
        </p>
      </section>
    );
  return (
    <section id="supplier-aftersale" className="mt-8 scroll-mt-24">
      {decision.dialog}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-medium">售后质量指标</h2>
        <div className="flex flex-wrap items-center gap-3">
          {filterSlot}
          <input
            ref={fileInput}
            type="file"
            accept=".xlsx,.xls"
            disabled={saving}
            aria-label="上传售后问题登记表"
            className="sr-only"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = '';
              void handleFile(file);
            }}
          />
          <Button type="button" onClick={() => setLibraryOpen(true)}>
            <Upload className="h-4 w-4" />
            上传 Excel
          </Button>
        </div>
      </div>
      <div className="mb-4 space-y-2 rounded-lg border p-3 text-sm">
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={consent.active}
            disabled={!consent.available || !consent.destination}
            onChange={(e) => {
              cancelKeywords();
              void consent.set(e.target.checked);
            }}
          />{' '}
          对当前账套、组织与账号启用 AI 辅助
        </label>
        <p className="text-xs text-muted-foreground">
          只按请求发送脱敏的问题描述或风险类别与候选标题。
          {consent.destination
            ? '模型服务 ' + consent.destination + '，上游转发由服务配置决定。'
            : '请在桌面端核实服务地址。'}
          {consent.error}
        </p>
        {consent.active && !!months.length && (
          <Button
            size="sm"
            disabled={keywordStatus.status === 'running'}
            variant="outline"
            onClick={onRefreshKeywords}
          >
            预览并解析问题描述
          </Button>
        )}
        {keywordStatus.status === 'running' && (
          <Button size="sm" variant="outline" onClick={cancelKeywords}>
            取消解析
          </Button>
        )}
      </div>
      <Dialog open={preview} onOpenChange={setPreview}>
        <DialogContent className="max-h-[88dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>确认 AI 输入</DialogTitle>
            <DialogDescription>
              所有已上传月份 · 仅发送下列描述到 {consent.destination}
              ，请核对是否仍含个人信息。
            </DialogDescription>
          </DialogHeader>
          {consent.active ? (
            <KeywordPreview
              months={months}
              onStart={(force) => void runKeywordExtraction(months, force)}
            />
          ) : (
            <p>AI 已停用，请在售后面板开启。</p>
          )}
        </DialogContent>
      </Dialog>
      <Dialog
        open={libraryOpen}
        onOpenChange={(value) => {
          if (saving) return;
          setLibraryOpen(value);
          if (!value) {
            setUpload(undefined);
            fileJob.current?.abort();
            setReading(false);
          }
        }}
      >
        <DialogContent
          className="flex max-h-[88dvh] flex-col overflow-y-auto"
          style={{ width: '92vw', maxWidth: '92vw' }}
        >
          <DialogHeader>
            <DialogTitle>
              {upload ? '确认售后月表' : '已上传的售后 Excel'}
            </DialogTitle>
            <DialogDescription>
              只保留统计所需字段，按登记年月保存当前及上一版本。
              {upload
                ? '请勾选要保存的月份，未选月份保持原样。'
                : '上传后可逐月核对差异。'}
            </DialogDescription>
          </DialogHeader>
          {error && (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          )}
          {reading && (
            <Button
              onClick={() => {
                fileJob.current?.abort();
                setReading(false);
              }}
              disabled={saving}
            >
              取消读取
            </Button>
          )}
          {upload ? (
            <MonthImportReview
              plan={upload}
              saving={saving}
              onSave={(selected) => void applyUpload(selected)}
              onCancel={() => {
                setUpload(undefined);
                setError(null);
              }}
            />
          ) : (
            <>
              <div className="max-h-[55vh] space-y-2 overflow-auto">
                {months.length === 0 && error ? null : months.length === 0 ? (
                  <p className="text-sm text-zinc-500 dark:text-zinc-400">
                    还没有上传过 Excel。
                  </p>
                ) : (
                  months.map((item) => {
                    const expanded = openMonth === item.month;
                    return (
                      <div
                        key={item.month}
                        className="rounded-lg border border-zinc-200 dark:border-zinc-800"
                      >
                        <button
                          type="button"
                          className="flex w-full items-center justify-between px-3 py-2 text-left text-sm"
                          aria-expanded={expanded}
                          onClick={() =>
                            setOpenMonth((current) =>
                              current === item.month ? null : item.month,
                            )
                          }
                        >
                          <span>
                            {item.month}
                            <span className="ml-2 text-zinc-500">
                              {item.events.length} 行 · V{item.version ?? 1}{' '}
                              {item.operator}{' '}
                              {item.updatedAt &&
                                new Date(item.updatedAt).toLocaleString()}
                            </span>
                          </span>
                          <span className="text-xs text-zinc-400">
                            {expanded ? '收起' : '查看已保留字段'}
                          </span>
                        </button>
                        {expanded && (
                          <div className="flex gap-2 p-2">
                            {item.previous && (
                              <Button
                                variant="outline"
                                size="sm"
                                disabled={!!upload || saving || reading}
                                onClick={() => void changeVersion(item, true)}
                              >
                                恢复上一版（{item.previous.events.length} 行）
                              </Button>
                            )}
                            <Button
                              size="sm"
                              variant="ghost"
                              disabled={!!upload || saving || reading}
                              onClick={() => void changeVersion(item, false)}
                            >
                              清理此月
                            </Button>
                          </div>
                        )}
                        {expanded ? <MonthSheet item={item} /> : null}
                      </div>
                    );
                  })
                )}
              </div>
              <div className="flex justify-end">
                <Button
                  type="button"
                  disabled={saving}
                  onClick={() => fileInput.current?.click()}
                >
                  <Upload className="h-4 w-4" />
                  选择文件上传
                </Button>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
      {error && !libraryOpen ? (
        <p role="alert" className="mb-3 text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p className="mb-3 text-sm text-zinc-500 dark:text-zinc-400">
          {notice}
        </p>
      ) : null}
      {months.length === 0 && error ? null : months.length === 0 ? (
        <p className="text-sm text-zinc-500 dark:text-zinc-400">
          上传每月的售后问题登记表后，这里按登记月份汇总客诉。
        </p>
      ) : rows.length === 0 ? (
        <p className="text-sm text-zinc-500 dark:text-zinc-400">
          没有符合过滤条件的客诉数据。
        </p>
      ) : (
        <DashboardGrid
          storageKey={LAYOUT_KEY}
          widgets={WIDGETS}
          defaultLayout={DEFAULT_LAYOUT}
          render={(id) =>
            renderWidget(id, {
              rows,
              slices,
              bars,
              words,
              keywordStatus,
              onRefreshKeywords,
            })
          }
        />
      )}
    </section>
  );
}
