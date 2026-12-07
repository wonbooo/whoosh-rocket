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
  loadAftersaleMonths,
  parseAftersaleQualityWorkbook,
  saveAftersaleMonths,
  supplierSummaries,
  aftersalePreview,
  type AftersaleMonth,
  type NamedValue,
} from '@/features/supplier/aftersaleQuality';
import {
  aggregateKeywords,
  enrichMonthsWithKeywords,
  type KeywordStatus,
} from '@/features/supplier/aftersaleKeywords';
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
import { createRecord, whenHydrated } from '@/lib/persistedRecord';
import type { PersistedRecord } from '@/lib/persistedRecord';

const NAMESPACE = 'supplier-aftersale';
const LAYOUT_KEY = 'supplier-aftersale-layout';
const defaultRecord = createRecord(NAMESPACE);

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

const stickyHead =
  'sticky top-0 z-10 border-b border-zinc-200 bg-white px-2 py-1.5 text-left font-medium dark:border-zinc-800 dark:bg-zinc-900';

const WIDE_HEADERS = ['问题描述', '问题凭证', '其他情况', '备注'];

function wideColumn(header: string): string {
  return WIDE_HEADERS.some((name) => header.includes(name))
    ? 'min-w-64 max-w-md whitespace-normal break-all'
    : 'whitespace-nowrap';
}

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
  return '关键词来自「问题小类」；上传 Excel 后会自动用 AI 解析问题描述，也可点右侧重新解析。';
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
  record = defaultRecord,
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
  const fileInput = useRef<HTMLInputElement>(null);
  const [months, setMonths] = useState<AftersaleMonth[]>(() =>
    loadAftersaleMonths(record),
  );
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [openMonth, setOpenMonth] = useState<string | null>(null);
  const keywordJob = useRef(0);
  const [keywordStatus, setKeywordStatus] = useState<KeywordStatus>({
    status: 'idle',
    done: 0,
    total: 0,
  });

  const runKeywordExtraction = useCallback(
    async (source: AftersaleMonth[], force: boolean) => {
      const job = keywordJob.current + 1;
      keywordJob.current = job;
      setKeywordStatus({ status: 'running', done: 0, total: 0 });
      try {
        const result = await enrichMonthsWithKeywords(record, source, {
          force,
          onProgress: (done, total) => {
            if (keywordJob.current === job) {
              setKeywordStatus({ status: 'running', done, total });
            }
          },
          shouldCancel: () => keywordJob.current !== job,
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
    [record],
  );

  useEffect(
    () => () => {
      keywordJob.current += 1;
    },
    [],
  );

  useEffect(() => {
    if (!db.isAvailable()) {
      setMonths((current) => {
        const loaded = loadAftersaleMonths(record);
        return JSON.stringify(current) === JSON.stringify(loaded)
          ? current
          : loaded;
      });
      return;
    }
    let cancelled = false;
    void whenHydrated(NAMESPACE).then(() => {
      if (!cancelled) {
        setMonths(loadAftersaleMonths(record));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [record]);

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
  const onRefreshKeywords = useCallback(() => {
    void runKeywordExtraction(months, true);
  }, [months, runKeywordExtraction]);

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

  const handleFile = async (file: File | undefined) => {
    if (!file) {
      return;
    }
    if (!file.name.toLowerCase().endsWith('.xlsx')) {
      setError('请上传 .xlsx 文件。');
      return;
    }
    try {
      const parsed = parseAftersaleQualityWorkbook(await file.arrayBuffer());
      const next = await saveAftersaleMonths(record, parsed.months);
      setMonths(next);
      onMonth?.(parsed.months[parsed.months.length - 1]?.month ?? '');
      setError(null);
      setNotice(uploadNotice(parsed.months.length, parsed.skipped));
      void runKeywordExtraction(next, false);
    } catch (caught) {
      setError(errorMessage(caught));
      setNotice(null);
    }
  };

  return (
    <section id="supplier-aftersale" className="mt-8 scroll-mt-24">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-medium">售后质量指标</h2>
        <div className="flex flex-wrap items-center gap-3">
          {filterSlot}
          <input
            ref={fileInput}
            type="file"
            accept=".xlsx"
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
      <Dialog open={libraryOpen} onOpenChange={setLibraryOpen}>
        <DialogContent
          className="flex max-h-[88vh] flex-col overflow-hidden"
          style={{ width: '92vw', maxWidth: '92vw' }}
        >
          <DialogHeader>
            <DialogTitle>已上传的售后 Excel</DialogTitle>
            <DialogDescription>
              先查看已有年月和解析后的表格，再选择文件上传。同一年月会覆盖原表。
            </DialogDescription>
          </DialogHeader>
          <div className="max-h-[55vh] space-y-2 overflow-auto">
            {months.length === 0 ? (
              <p className="text-sm text-zinc-500 dark:text-zinc-400">
                还没有上传过 Excel。
              </p>
            ) : (
              months.map((item) => {
                const preview = aftersalePreview(item);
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
                          {item.events.length} 行
                        </span>
                      </span>
                      <span className="text-xs text-zinc-400">
                        {expanded ? '收起' : '查看原始数据'}
                      </span>
                    </button>
                    {expanded ? (
                      <div className="max-h-[60vh] overflow-auto border-t border-zinc-200 dark:border-zinc-800">
                        <table className="w-max min-w-full border-separate border-spacing-0 text-xs">
                          <thead>
                            <tr>
                              {preview.headers.map((header, index) => (
                                <th
                                  key={`${header}-${index}`}
                                  className={`sticky top-0 bg-white px-3 py-2 text-left font-medium dark:bg-zinc-900 ${
                                    index === 0 ? 'left-0 z-20' : 'z-10'
                                  } ${wideColumn(header)}`}
                                >
                                  {header || '—'}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {preview.rows.map((row, rowIndex) => (
                              <tr key={`${item.month}-${rowIndex}`}>
                                {preview.headers.map((header, column) => (
                                  <td
                                    key={`${item.month}-${rowIndex}-${column}`}
                                    className={`bg-white px-3 py-1.5 align-top dark:bg-zinc-950 ${
                                      column === 0
                                        ? 'sticky left-0 z-10 whitespace-nowrap'
                                        : ''
                                    } ${wideColumn(header)}`}
                                  >
                                    {row[column] || '—'}
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : null}
                  </div>
                );
              })
            )}
          </div>
          <div className="flex justify-end">
            <Button type="button" onClick={() => fileInput.current?.click()}>
              <Upload className="h-4 w-4" />
              选择文件上传
            </Button>
          </div>
        </DialogContent>
      </Dialog>
      {error ? (
        <p className="mb-3 text-sm text-red-600 dark:text-red-400">{error}</p>
      ) : null}
      {notice ? (
        <p className="mb-3 text-sm text-zinc-500 dark:text-zinc-400">
          {notice}
        </p>
      ) : null}
      {months.length === 0 ? (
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
