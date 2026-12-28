import { VersionDialog } from './VersionDialog';
import { LinkCharts, type Linked, filtersFor } from './drill';
import { ExportView } from '../office/Common';
import { lazy, Suspense } from 'react';
import { InsightBoard } from '../insights/InsightBoard';
import { useBusinessDay } from '@/lib/useBusinessDay';
import { SupplierReview } from './SupplierReview';
import { BoardScopeBar } from './BoardScopeBar';
import {
  defaultBoardScope,
  scopedDataset,
  usesFollowUp,
  type BoardViewState,
} from './boardScope';
import { sourceFor } from './sourceRules';
import { openCell, singleColumn } from './boardLayout';
import { AddChart } from './AddChart';
import { useDecision } from '@/components/shared/useDecision';
import { usePendingWork } from '@/lib/usePendingWork';
import {
  DatasetConfigurationError,
  validateDependencies,
  verifyFilters,
} from './validation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Maximize2, Settings, Trash2 } from 'lucide-react';
import GridLayout, { getCompactor, useContainerWidth } from 'react-grid-layout';
import type { LayoutItem } from 'react-grid-layout';
import { formatKingdeeError } from '@/apis/kingdee/client';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { mergeCatalogs } from '@/features/analysis/catalog';
import type { FieldCatalog } from '@/features/analysis/catalog';
import { readCatalogCache } from '@/features/analysis/catalogCache';
import { RELATIVE_DATES } from '@/features/analysis/model';
import { beginCatalogLoad } from '@/features/analysis/query';
import {
  afterWorkspaceWrite,
  useAnalysisStore,
} from '@/features/analysis/store';
import type { BoardTheme } from '@/features/analysis/themes';
import {
  groupOverlaps,
  droppedOn,
  overlaps,
} from '@/features/analysis/overlap';
import type {
  WidgetLayout,
  Dashboard,
  Dataset,
  Filter,
  Widget,
} from '@/features/analysis/types';
import { toast } from '@/hooks/use-toast';
import { useKingdeeStore } from '@/store/useKingdeeStore';
import {
  panelStyle,
  newId,
  duplicateName,
  widgetTitle,
} from './boardPresentation';
import { RELATIVE_DATE_LABELS } from './filterOperators';
import { FilterRows } from './FilterRows';
import { WidgetBody, WidgetTabs, ExpandedWidget } from './WidgetBody';

const PANEL_W = 6;
const PANEL_H = 8;
const GRID_COLS = 12;
const ROW_HEIGHT = 32;
const GRID_MARGIN: readonly [number, number] = [16, 16];
function cellBox(cell: { x: number; y: number }, gridWidth: number) {
  const colWidth =
    (gridWidth - GRID_MARGIN[0] * (GRID_COLS - 1) - GRID_MARGIN[0] * 2) /
    GRID_COLS;
  const left = Math.round(
    (colWidth + GRID_MARGIN[0]) * cell.x + GRID_MARGIN[0],
  );
  const top = Math.round(
    (ROW_HEIGHT + GRID_MARGIN[1]) * cell.y + GRID_MARGIN[1],
  );
  const width = Math.round(colWidth * PANEL_W + GRID_MARGIN[0] * (PANEL_W - 1));
  const height = Math.round(
    ROW_HEIGHT * PANEL_H + GRID_MARGIN[1] * (PANEL_H - 1),
  );
  return { left, top, width, height };
}

function gridCell(
  clientX: number,
  clientY: number,
  grid: HTMLElement,
  gridWidth: number,
  maxY: number,
): { x: number; y: number } | null {
  const colWidth =
    (gridWidth - GRID_MARGIN[0] * (GRID_COLS - 1) - GRID_MARGIN[0] * 2) /
    GRID_COLS;
  if (!(colWidth > 1)) {
    return { x: 0, y: 0 };
  }
  const rect = grid.getBoundingClientRect();
  const itemWidth = colWidth * PANEL_W + GRID_MARGIN[0] * (PANEL_W - 1);
  const itemHeight = ROW_HEIGHT * PANEL_H + GRID_MARGIN[1] * (PANEL_H - 1);
  const left = clientX - rect.left - itemWidth / 2;
  const top = clientY - rect.top - itemHeight / 2;
  const x = Math.round((left - GRID_MARGIN[0]) / (colWidth + GRID_MARGIN[0]));
  const y = Math.round((top - GRID_MARGIN[1]) / (ROW_HEIGHT + GRID_MARGIN[1]));
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    return null;
  }
  return {
    x: Math.max(0, Math.min(GRID_COLS - PANEL_W, x)),
    y: Math.max(0, Math.min(maxY, y)),
  };
}

const ScenarioPanel = lazy(() => import('../scenarios/ScenarioPanel'));
function blankDataset(): Dataset {
  return {
    id: newId(),
    name: '未命名图表',
    formId: '',
    dimension: { field: '', display: 'name' },
    series: null,
    seriesCases: [],
    measure: { field: '', display: 'value' },
    aggregation: 'sum',
    columns: [],
    filters: [],
    limit: 20,
    chartType: 'bar',
  };
}

const PivotPage = lazy(() => import('../office/PivotPage'));
export function DashboardView({
  dashboard,
  datasets,
  theme,
  onBack,
  onEditDataset,
  previousView,
  templateNames,
  onSaveTemplate,
}: {
  dashboard: Dashboard;
  datasets: Dataset[];
  theme: BoardTheme;
  onBack: () => void;
  onEditDataset: (dataset: Dataset, view: BoardViewState) => void;
  previousView?: BoardViewState;
  templateNames: string[];
  onSaveTemplate: (name: string) => void;
}) {
  const serverUrl = useKingdeeStore((state) => state.serverUrl);
  const acctName = useKingdeeStore((state) => state.acctName);
  const saveDashboard = useAnalysisStore((state) => state.saveDashboard);
  const savePanel = useAnalysisStore((s) => s.savePanel);
  const editing = useAnalysisStore((s) => s.draftId === dashboard.id);
  const undoCount = useAnalysisStore((s) => s.undoStack.length);
  const [chooser, setChooser] = useState<WidgetLayout | null>(null);
  const [draftFilters, setDraftFilters] = useState<Filter[] | null>(null);
  const [personalFilters, setPersonalFilters] = useState<Filter[] | null>(
    previousView?.personalFilters ?? null,
  );
  const [filterError, setFilterError] = useState('');
  const [layoutError, setLayoutError] = useState<{
    message: string;
    datasetId?: string;
  } | null>(null);
  const incomplete = layoutError?.datasetId
    ? datasets.find(
        (d) =>
          d.id === layoutError.datasetId &&
          dashboard.widgets.some(
            (w) => w.datasetId === d.id || w.sources.includes(d.id),
          ),
      )
    : undefined;
  const effectiveFilters = personalFilters ?? dashboard.filters;
  const shownFilters = draftFilters ?? effectiveFilters;
  const beginEdit = () => useAnalysisStore.getState().startDraft(dashboard.id);
  const applyFilters = (save: boolean) => {
    try {
      const next = verifyFilters(shownFilters);
      if (save) {
        saveDashboard({ ...dashboard, filters: next });
        setPersonalFilters(null);
      } else setPersonalFilters(next);
      setDraftFilters(null);
      setFilterError('');
    } catch (error) {
      setFilterError(error instanceof Error ? error.message : '请填写完整条件');
    }
  };
  const finish = () => {
    try {
      if (draftFilters)
        throw new Error('还有未应用的筛选条件，请应用或重置后再保存。');
      validateDependencies(datasets, dashboard.widgets, dashboard.filters);
      useAnalysisStore.getState().finish();
      setLayoutError(null);
      if (!connected)
        toast({
          title: '布局已应用到离线工作区',
          description: '仅本次使用。需要保留时，请返回看板列表导出配置。',
        });
      else
        void afterWorkspaceWrite().then((saved) => {
          if (saved)
            toast({ title: '看板布局已保存', description: dashboard.name });
        });
    } catch (error) {
      setLayoutError(
        error instanceof DatasetConfigurationError
          ? error
          : {
              message:
                error instanceof Error ? error.message : '请补全图表配置',
            },
      );
    }
  };
  usePendingWork('看板筛选草稿', draftFilters !== null);
  const saveWidget = useAnalysisStore((state) => state.saveWidget);
  const removePanel = useAnalysisStore((s) => s.removePanel);
  const decision = useDecision();
  const [removeTarget, setRemoveTarget] = useState<Widget | null>(null);
  const [adding, setAdding] = useState(false);
  const pointerRef = useRef({ x: 0, y: 0 });
  const placeholderRef = useRef<HTMLDivElement>(null);
  const [filterCatalog, setFilterCatalog] = useState<FieldCatalog | null>(null);
  const [loadingFilterFields, setLoadingFilterFields] = useState(false);
  const [expanded, setExpanded] = useState<Widget | null>(null);
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [templateName, setTemplateName] = useState('');
  const templateNameTaken = duplicateName(templateName, templateNames);
  const templateNameMessage = !templateName.trim()
    ? '请填写模板名称'
    : templateNameTaken
      ? '模板名称已存在'
      : '';

  const { width, containerRef, mounted } = useContainerWidth();

  const connected = useKingdeeStore((s) => !!s.sessionId);
  const day = useBusinessDay();
  const activeDatasets = useMemo(() => {
    const ids = new Set(
      dashboard.widgets.flatMap((w) => [w.datasetId, ...w.sources]),
    );
    return datasets.filter((d) => ids.has(d.id));
  }, [dashboard.widgets, datasets]);
  const [scope, setScope] = useState(
    () => previousView?.scope ?? defaultBoardScope(activeDatasets),
  );
  const canScope =
    activeDatasets.some((d) => sourceFor(d.formId)) ||
    dashboard.review === 'supplier';
  const unsupported = activeDatasets.filter(
    (d) => d.formId && !sourceFor(d.formId),
  );
  const renderDatasets = useMemo(
    () =>
      canScope
        ? activeDatasets.map((d) => scopedDataset(d, scope, day))
        : activeDatasets,
    [activeDatasets, scope, day, canScope],
  );
  const filterFormKey = useMemo(() => {
    const ids = dashboard.widgets
      .flatMap((widget) => [widget.datasetId, ...widget.sources])
      .map((id) => datasets.find((item) => item.id === id)?.formId ?? '')
      .filter((formId) => formId.trim().length > 0);
    return [...new Set(ids)].join('\n');
  }, [dashboard.widgets, datasets]);

  useEffect(() => {
    const formIds = filterFormKey ? filterFormKey.split('\n') : [];
    if (!connected || formIds.length === 0) {
      setFilterCatalog(null);
      setLoadingFilterFields(false);
      return;
    }
    const scope = { serverUrl, acctName };
    let cancelled = false;
    const cached = formIds
      .map((formId) => readCatalogCache(scope, formId))
      .filter((item): item is FieldCatalog => item != null);
    setFilterCatalog(cached.length > 0 ? mergeCatalogs(cached) : null);
    setLoadingFilterFields(cached.length === 0);
    void Promise.allSettled(
      formIds.map((formId) => beginCatalogLoad(scope, formId).fresh),
    ).then((results) => {
      if (cancelled) {
        return;
      }
      const catalogs: FieldCatalog[] = [];
      results.forEach((result, index) => {
        if (result.status === 'fulfilled') {
          catalogs.push(result.value);
          return;
        }
        const fallback = readCatalogCache(scope, formIds[index] ?? '');
        if (fallback) {
          catalogs.push(fallback);
        }
      });
      const failed = results.find(
        (result, index) =>
          result.status === 'rejected' &&
          readCatalogCache(scope, formIds[index] ?? '') == null,
      );
      if (failed?.status === 'rejected') {
        toast({
          title: '读取字段失败',
          description: formatKingdeeError(failed.reason),
          variant: 'destructive',
        });
      }
      setFilterCatalog(catalogs.length > 0 ? mergeCatalogs(catalogs) : null);
      setLoadingFilterFields(false);
    });
    return () => {
      cancelled = true;
    };
    // 表单集合或账套变化时先用缓存，再在后台刷新。
  }, [filterFormKey, serverUrl, acctName, connected]);

  const layout: LayoutItem[] = dashboard.widgets.map((widget, index) => ({
    i: widget.id,
    x: widget.layout.w > 1 ? widget.layout.x : (index % 2) * 6,
    y: widget.layout.w > 1 ? widget.layout.y : Math.floor(index / 2) * 8,
    w: Math.max(widget.layout.w, 2),
    h: Math.max(widget.layout.h, 2),
    minW: 2,
    minH: widget.chartType === 'kpi' ? 2 : 6,
  }));

  const groups = groupOverlaps(dashboard.widgets);
  const groupedLayout: LayoutItem[] = groups.map((group) => {
    const item = layout.find((entry) => entry.i === group.anchor.id);
    return {
      ...(item ?? { x: 0, y: 0, w: 6, h: 8, minW: 2, minH: 2 }),
      i: group.anchor.id,
    };
  });

  const narrow = width > 0 && width < 690;
  const stack = narrow && !editing && !adding;
  const gridWidth = narrow && !stack ? 760 : width;
  const choosePanel = (layout: WidgetLayout) => {
    if (draftFilters) {
      setFilterError('请先应用或重置当前筛选草稿。');
      return;
    }
    setChooser(layout);
  };
  const placeRef = useRef(choosePanel);
  placeRef.current = choosePanel;
  const maxYRef = useRef(0);
  maxYRef.current =
    groupedLayout.reduce((max, item) => Math.max(max, item.y + item.h), 0) +
    PANEL_H;
  const widthRef = useRef(gridWidth);
  widthRef.current = gridWidth;
  const dragActive = useRef(false);
  const moved = useRef(false);
  const stopDrag = useRef<(() => void) | null>(null);
  useEffect(() => () => stopDrag.current?.(), []);

  const hidePlaceholder = () => {
    const node = placeholderRef.current;
    if (!node) {
      return;
    }
    node.style.display = 'none';
  };

  const beginDrag = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0 || dragActive.current) {
      return;
    }
    moved.current = false;
    const start = { x: event.clientX, y: event.clientY };
    dragActive.current = true;
    const pointerId = event.pointerId;
    pointerRef.current = { x: event.clientX, y: event.clientY };
    try {
      event.currentTarget.setPointerCapture(pointerId);
    } catch {
      // 部分环境不支持指针捕获，松开按键时仍会结束拖拽。
    }
    const previousCursor = document.body.style.cursor;
    const previousSelect = document.body.style.userSelect;
    document.body.style.cursor = 'grabbing';
    document.body.style.userSelect = 'none';
    setAdding(true);
    let speed = 0;
    let frame = 0;

    const gridNode = () =>
      containerRef.current?.querySelector<HTMLElement>('.react-grid-layout') ??
      null;

    const follow = () => {
      const grid = gridNode();
      const node = placeholderRef.current;
      if (!grid || !node) {
        return;
      }
      const next = gridCell(
        pointerRef.current.x,
        pointerRef.current.y,
        grid,
        widthRef.current,
        maxYRef.current,
      );
      if (!next) {
        return;
      }
      const box = cellBox(next, widthRef.current);
      node.style.display = 'block';
      node.style.pointerEvents = 'none';
      node.style.width = `${box.width}px`;
      node.style.height = `${box.height}px`;
      node.style.transform = `translate(${box.left}px, ${box.top}px)`;
    };

    const finish = (place: boolean) => {
      if (!dragActive.current) {
        return;
      }
      dragActive.current = false;
      stopDrag.current = null;
      speed = 0;
      cancelAnimationFrame(frame);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('blur', onCancel);
      window.removeEventListener('keydown', onKey);
      document.body.style.cursor = previousCursor;
      document.body.style.userSelect = previousSelect;
      hidePlaceholder();
      moved.current =
        Math.hypot(
          pointerRef.current.x - start.x,
          pointerRef.current.y - start.y,
        ) > 5;
      if (place && moved.current) {
        const grid = gridNode();
        if (grid) {
          const next = gridCell(
            pointerRef.current.x,
            pointerRef.current.y,
            grid,
            widthRef.current,
            maxYRef.current,
          );
          if (next) {
            placeRef.current({ ...next, w: PANEL_W, h: PANEL_H });
          }
        }
      }
      setAdding(false);
    };

    const onMove = (moveEvent: PointerEvent) => {
      if (moveEvent.pointerId !== pointerId) {
        return;
      }
      pointerRef.current = { x: moveEvent.clientX, y: moveEvent.clientY };
      if ((moveEvent.buttons & 1) === 0) {
        finish(true);
        return;
      }
      const edge = 72;
      const height = window.innerHeight;
      if (moveEvent.clientY > height - edge) {
        speed = 10 + (moveEvent.clientY - (height - edge)) * 0.45;
      } else if (moveEvent.clientY < edge) {
        speed = -(10 + (edge - moveEvent.clientY) * 0.45);
      } else {
        speed = 0;
      }
      follow();
    };

    const onUp = (upEvent: PointerEvent) => {
      if (upEvent.pointerId !== pointerId) {
        return;
      }
      pointerRef.current = { x: upEvent.clientX, y: upEvent.clientY };
      finish(true);
    };

    const onCancel = () => finish(false);

    const onKey = (keyEvent: KeyboardEvent) => {
      if (keyEvent.key === 'Escape') {
        finish(false);
      }
    };

    const tick = () => {
      if (!dragActive.current) {
        return;
      }
      follow();
      if (speed !== 0) {
        const root = document.scrollingElement ?? document.documentElement;
        const maxScroll = root.scrollHeight - root.clientHeight;
        const nextTop = Math.min(
          maxScroll,
          Math.max(0, root.scrollTop + speed),
        );
        if (nextTop !== root.scrollTop) {
          root.scrollTop = nextTop;
        }
      }
      frame = requestAnimationFrame(tick);
    };

    stopDrag.current = onCancel;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    window.addEventListener('blur', onCancel);
    window.addEventListener('keydown', onKey);
    frame = requestAnimationFrame(tick);
  };

  const openDataset = (widget: Widget) => {
    if (draftFilters) {
      setFilterError('请先应用或重置当前筛选草稿。');
      return;
    }
    beginEdit();
    const view = { dashboardId: dashboard.id, scope, personalFilters };
    setExpanded(null);
    const existing = datasets.find(
      (dataset) => dataset.id === widget.datasetId,
    );
    if (existing) {
      onEditDataset(existing, view);
      return;
    }
    const dataset = { ...blankDataset(), dashboardId: dashboard.id };
    savePanel(dashboard.id, dataset, { ...widget, datasetId: dataset.id });
    onEditDataset(dataset, view);
  };

  const dashboards = useAnalysisStore((state) => state.dashboards);
  const [nameDraft, setNameDraft] = useState(dashboard.name);
  useEffect(() => {
    setNameDraft(dashboard.name);
  }, [dashboard.name]);
  const nameTaken = duplicateName(
    nameDraft,
    dashboards
      .filter((item) => item.id !== dashboard.id)
      .map((item) => item.name),
  );
  const nameMessage = !nameDraft.trim()
    ? '请填写看板名称'
    : nameTaken
      ? '看板名称已存在'
      : '';
  const commitName = () => {
    const next = nameDraft.trim();
    if (!next || nameTaken) {
      setNameDraft(dashboard.name);
      return;
    }
    if (next !== dashboard.name) {
      saveDashboard({ ...dashboard, name: next });
    }
  };

  const [linked, setLinked] = useState<Linked>();
  const area = useRef<HTMLDivElement>(null);
  const muted = { color: theme.textMuted };
  const showGrid = dashboard.widgets.length > 0 || adding;

  return (
    <LinkCharts.Provider
      value={editing ? {} : { link: linked, set: setLinked }}
    >
      <div
        ref={area}
        className="flex flex-col gap-4"
        data-help-screen={editing ? 'board-edit' : 'board-view'}
        data-help-detail={dashboard.widgets.length ? 'with-cards' : 'blank'}
      >
        {decision.dialog}
        {!editing && linked && (
          <div className="wo-row">
            <span className="wo-badge">临时联动 · {linked.title}</span>
            <span className="wo-sub">
              {
                renderDatasets.filter((d) => filtersFor(linked, d).length)
                  .length
              }{' '}
              个来源已筛选，其他来源保持原范围
            </span>
            <button className="wo-btn" onClick={() => setLinked(undefined)}>
              清除联动
            </button>
          </div>
        )}
        {chooser ? (
          <AddChart
            theme={theme}
            onCancel={() => setChooser(null)}
            onAdd={({ chartType, name, mode, chartStyle, tableView }) => {
              beginEdit();
              const dataset: Dataset = {
                ...blankDataset(),
                dashboardId: dashboard.id,
                chartType,
                name,
                ...(chartStyle ? { chartStyle } : {}),
                ...(tableView ? { tableView } : {}),
                // 明细表从一个待选字段的空列开始，沿用旧看板按 columns 识别展示方式的约定。
                columns:
                  mode === 'detail' ? [{ field: '', display: 'value' }] : [],
                aggregation: mode === 'detail' ? 'count' : 'sum',
              };
              savePanel(dashboard.id, dataset, {
                id: newId(),
                title: name,
                datasetId: dataset.id,
                chartType,
                sources: [],
                layout: chooser,
              });
              setChooser(null);
            }}
          />
        ) : null}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <input
              aria-label="看板名称"
              readOnly={!editing}
              maxLength={150}
              className="max-w-full rounded-md border border-transparent bg-transparent px-2 text-lg font-medium focus:border-input focus:outline-none"
              style={{ color: theme.text }}
              value={nameDraft}
              onChange={(event) => setNameDraft(event.target.value)}
              onBlur={commitName}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.currentTarget.blur();
                }
              }}
            />
            {nameDraft.trim() !== dashboard.name.trim() && nameMessage ? (
              <p className="px-2 text-xs text-red-500">{nameMessage}</p>
            ) : null}
          </div>
          <div className="flex flex-wrap gap-2">
            {!editing && !draftFilters && (
              <VersionDialog dashboard={dashboard} />
            )}
            {!editing && <ExportView title={dashboard.name} target={area} />}
            {editing ? (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!undoCount}
                  onClick={() => {
                    setLayoutError(null);
                    useAnalysisStore.getState().undo();
                  }}
                >
                  撤销
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    useAnalysisStore.getState().discard();
                    setLayoutError(null);
                    setDraftFilters(null);
                    setFilterError('');
                    setPersonalFilters(null);
                  }}
                >
                  放弃修改
                </Button>
                <Button size="sm" onClick={finish}>
                  保存布局
                </Button>
              </>
            ) : (
              <Button variant="outline" size="sm" onClick={beginEdit}>
                编辑布局
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              disabled={editing}
              variant="outline"
              onClick={() => {
                setTemplateName(dashboard.name);
                setSavingTemplate(true);
              }}
            >
              保存为模板
            </Button>
            <Button
              type="button"
              size="sm"
              data-add-chart=""
              onPointerDown={beginDrag}
              onClick={(event) => {
                if (!event.detail || !moved.current)
                  choosePanel(openCell(dashboard.widgets));
                moved.current = false;
              }}
            >
              添加图表
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={async () => {
                if (
                  draftFilters &&
                  !editing &&
                  !(await decision.confirm('放弃未应用的筛选草稿？'))
                )
                  return;
                onBack();
              }}
            >
              返回
            </Button>
          </div>
        </div>
        <p className="text-xs" style={muted}>
          {editing
            ? '编辑布局 · 拖动标题，调整大小或移除。图表配置将随布局一起保存。'
            : '布局已锁定 · 点击添加图表，或拖动按钮到看板中定位。'}
        </p>
        {dashboard.pivot && !editing && (
          <Suspense fallback={<p>加载透视表…</p>}>
            <PivotPage dashboard={dashboard} />
          </Suspense>
        )}
        {dashboard.scenario && !editing && (
          <Suspense fallback={<p>正在加载业务场景…</p>}>
            <ScenarioPanel
              key={dashboard.id + dashboard.scenario.id}
              initial={dashboard.scenario}
              dashboard={dashboard}
            />
          </Suspense>
        )}
        {dashboard.insight && !editing && (
          <InsightBoard
            initial={dashboard.insight}
            save={(insight) =>
              useAnalysisStore
                .getState()
                .saveDashboard({ ...dashboard, insight })
            }
          />
        )}
        {layoutError && (!layoutError.datasetId || incomplete) ? (
          <p
            role="alert"
            className="flex flex-wrap items-center gap-2 text-sm text-destructive"
          >
            {layoutError.message}
            {incomplete && (
              <button
                type="button"
                className="rounded-md border border-current px-2 py-1 text-xs"
                onClick={() => {
                  if (draftFilters) {
                    setFilterError('请先应用或重置当前筛选草稿。');
                    return;
                  }
                  onEditDataset(incomplete, {
                    dashboardId: dashboard.id,
                    scope,
                    personalFilters,
                  });
                }}
              >
                继续配置
              </button>
            )}
          </p>
        ) : null}
        {(!(dashboard.scenario || dashboard.insight || dashboard.pivot) ||
          dashboard.widgets.length > 0 ||
          editing) && (
          <div className="rounded-xl border p-4" style={panelStyle(theme)}>
            {(dashboard.scenario || dashboard.insight || dashboard.pivot) && (
              <p className="wo-sub mb-2">以下条件只对追加的自定义图表生效</p>
            )}
            {canScope && (
              <BoardScopeBar
                scope={scope}
                setScope={setScope}
                theme={theme}
                day={day}
                followUp={activeDatasets.some(usesFollowUp)}
                hasInspection={activeDatasets.some(
                  (d) => d.formId.toUpperCase() === 'QM_INSPECTBILL',
                )}
              />
            )}
            {canScope && scope.organization && unsupported.length > 0 && (
              <p
                role="status"
                className="mb-2 text-xs text-amber-700 dark:text-amber-400"
              >
                以下自定义来源不支持组织切换，仍按各自的原筛选查询。
                {unsupported.map((d) => d.name).join('、')}
              </p>
            )}
            {loadingFilterFields ? (
              <p className="mb-2 text-xs" style={muted}>
                读取字段...
              </p>
            ) : null}
            <FilterRows
              filters={shownFilters}
              catalog={filterCatalog}
              theme={theme}
              onChange={setDraftFilters}
            />
            <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
              {filterCatalog?.fields.some((f) => f.kind === 'date') ? (
                <label className="flex items-center gap-2">
                  快捷期间
                  <select
                    aria-label="快捷期间"
                    className="rounded border bg-background p-1"
                    value=""
                    onChange={(event) => {
                      const field =
                        shownFilters.find((f) => f.valueMode === 'relativeDate')
                          ?.field ??
                        filterCatalog.fields.find((f) => f.kind === 'date')
                          ?.key;
                      if (field && event.target.value)
                        setDraftFilters([
                          ...shownFilters.filter(
                            (f) =>
                              f.field !== field ||
                              f.valueMode !== 'relativeDate',
                          ),
                          {
                            field,
                            valueMode: 'relativeDate',
                            operator: 'eq',
                            value: event.target.value,
                          },
                        ]);
                    }}
                  >
                    <option value="">选择期间</option>
                    {RELATIVE_DATES.map((key) => (
                      <option key={key} value={key}>
                        {RELATIVE_DATE_LABELS[key]}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
              <span style={muted}>
                {draftFilters
                  ? '条件尚未应用'
                  : personalFilters
                    ? '本次查看 · 不影响默认配置'
                    : '看板默认条件'}{' '}
                · 生效 {effectiveFilters.length} 条
              </span>
              <Button
                type="button"
                size="sm"
                disabled={!draftFilters}
                onClick={() => applyFilters(false)}
              >
                应用筛选
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setDraftFilters(null);
                  setPersonalFilters(null);
                  setFilterError('');
                }}
              >
                重置筛选
              </Button>
              {editing ? (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => applyFilters(true)}
                >
                  设为看板默认
                </Button>
              ) : null}
            </div>
            {filterError ? (
              <p role="alert" className="text-sm text-destructive">
                {filterError}
              </p>
            ) : null}
          </div>
        )}
        {dashboard.review === 'supplier' && (
          <SupplierReview
            theme={theme}
            organization={canScope ? scope.organization : undefined}
          />
        )}
        {dashboard.widgets.length === 0 && !adding ? (
          <p className="text-sm" style={muted}>
            点击「添加图表」，选择图表或明细表并加入看板。再点新图，跟随提示选择表单和字段。
          </p>
        ) : null}
        {showGrid ? (
          <div
            ref={containerRef}
            className={
              narrow && !stack ? 'relative overflow-x-auto' : 'relative'
            }
          >
            {mounted ? (
              <GridLayout
                width={gridWidth}
                layout={stack ? singleColumn(groupedLayout) : groupedLayout}
                gridConfig={{
                  cols: GRID_COLS,
                  rowHeight: ROW_HEIGHT,
                  margin: [GRID_MARGIN[0], GRID_MARGIN[1]],
                }}
                style={{
                  ...(narrow && !stack ? { minWidth: gridWidth } : {}),
                  minHeight: adding
                    ? Math.max(
                        288,
                        (maxYRef.current + PANEL_H) *
                          (ROW_HEIGHT + GRID_MARGIN[1]),
                      )
                    : undefined,
                }}
                compactor={getCompactor(null, true)}
                dragConfig={{
                  enabled: editing,
                  bounded: false,
                  handle: '.widget-drag',
                  cancel: '',
                  threshold: 3,
                }}
                resizeConfig={{ enabled: editing, handles: ['se'] }}
                onDragStart={() => setAdding(false)}
                onLayoutChange={(next) => {
                  if (!editing) return;
                  const widgets = dashboard.widgets.map((widget) => {
                    const item = next.find((entry) => entry.i === widget.id);
                    const group = groups.find(
                      (candidate) =>
                        candidate.members.length > 1 &&
                        candidate.members.some(
                          (member) => member.id === widget.id,
                        ),
                    );
                    if (group && widget.id !== group.anchor.id) {
                      const anchor = next.find(
                        (entry) => entry.i === group.anchor.id,
                      );
                      return anchor
                        ? {
                            ...widget,
                            layout: {
                              x: anchor.x,
                              y: anchor.y,
                              w: anchor.w,
                              h: anchor.h,
                            },
                          }
                        : widget;
                    }
                    if (!item) {
                      return widget;
                    }
                    const landed = groups.find(
                      (candidate) =>
                        candidate.anchor.id !== widget.id &&
                        droppedOn(item, candidate.anchor.layout),
                    );
                    const target = landed ? landed.anchor.layout : item;
                    if (
                      widget.layout.x === target.x &&
                      widget.layout.y === target.y &&
                      widget.layout.w === target.w &&
                      widget.layout.h === target.h
                    ) {
                      return widget;
                    }
                    return {
                      ...widget,
                      layout: {
                        x: target.x,
                        y: target.y,
                        w: target.w,
                        h: target.h,
                      },
                    };
                  });
                  if (
                    widgets.some(
                      (widget, index) => widget !== dashboard.widgets[index],
                    )
                  ) {
                    saveDashboard({ ...dashboard, widgets });
                  }
                }}
              >
                {groups.map((group) => {
                  const stacked = group.members.length > 1;
                  return (
                    <div key={group.anchor.id}>
                      <div
                        className="flex h-full flex-col rounded-xl border p-3"
                        style={panelStyle(theme)}
                      >
                        {stacked ? (
                          <WidgetTabs
                            members={group.members}
                            datasets={renderDatasets}
                            filters={effectiveFilters}
                            theme={theme}
                            onConfigure={openDataset}
                            onExpand={setExpanded}
                            editing={editing}
                            onRemove={setRemoveTarget}
                            onDetach={(widget) => {
                              const taken = dashboard.widgets.filter(
                                (item) => item.id !== widget.id,
                              );
                              let y = widget.layout.y + widget.layout.h;
                              const collides = (row: number) =>
                                taken.some((item) =>
                                  overlaps(
                                    {
                                      x: widget.layout.x,
                                      y: row,
                                      w: widget.layout.w,
                                      h: widget.layout.h,
                                    },
                                    item.layout,
                                  ),
                                );
                              while (collides(y)) {
                                y += 1;
                              }
                              saveWidget(dashboard.id, {
                                ...widget,
                                layout: { ...widget.layout, y },
                              });
                            }}
                          />
                        ) : (
                          <>
                            <div
                              className={
                                'widget-drag mb-2 flex items-center justify-between ' +
                                (editing ? 'cursor-move' : '')
                              }
                            >
                              <h3
                                className="min-w-0 truncate text-sm font-medium"
                                title={widgetTitle(group.anchor, datasets)}
                              >
                                {widgetTitle(group.anchor, datasets)}
                              </h3>
                              <div className="flex shrink-0 items-center">
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  title="放大"
                                  aria-label="放大"
                                  onMouseDown={(event) =>
                                    event.stopPropagation()
                                  }
                                  onClick={() => setExpanded(group.anchor)}
                                >
                                  <Maximize2 className="h-4 w-4" />
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  title="配置数据集"
                                  aria-label="配置数据集"
                                  onMouseDown={(event) =>
                                    event.stopPropagation()
                                  }
                                  onClick={() => openDataset(group.anchor)}
                                >
                                  <Settings className="h-4 w-4" />
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  title="移除"
                                  disabled={!editing}
                                  aria-label="移除"
                                  onMouseDown={(event) =>
                                    event.stopPropagation()
                                  }
                                  onClick={() => setRemoveTarget(group.anchor)}
                                >
                                  <Trash2 className="h-4 w-4" />
                                </Button>
                              </div>
                            </div>
                            <div className="min-h-0 flex-1 overflow-auto">
                              <WidgetBody
                                widget={group.anchor}
                                onConfigure={openDataset}
                                datasets={renderDatasets}
                                filters={effectiveFilters}
                                theme={theme}
                              />
                            </div>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </GridLayout>
            ) : null}
            {adding ? (
              <div
                ref={placeholderRef}
                aria-hidden
                className="pointer-events-none absolute left-0 top-0 z-10 rounded-xl bg-red-500/20"
                style={{ display: 'none', pointerEvents: 'none' }}
              />
            ) : null}
            <Dialog
              open={removeTarget !== null}
              onOpenChange={(open) => {
                if (!open) {
                  setRemoveTarget(null);
                }
              }}
            >
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>移除图表</DialogTitle>
                  <DialogDescription>
                    确定移除「
                    {removeTarget ? widgetTitle(removeTarget, datasets) : ''}
                    」？若没有其他图表引用，将同时移除对应的数据集。
                  </DialogDescription>
                </DialogHeader>
                <DialogFooter>
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => setRemoveTarget(null)}
                  >
                    取消
                  </Button>
                  <Button
                    type="button"
                    onClick={() => {
                      if (!removeTarget) {
                        return;
                      }
                      removePanel(dashboard.id, removeTarget.id);
                      setRemoveTarget(null);
                    }}
                  >
                    确定
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
            {expanded ? (
              <ExpandedWidget
                widget={expanded}
                datasets={renderDatasets}
                filters={effectiveFilters}
                theme={theme}
                onClose={() => setExpanded(null)}
                onConfigure={openDataset}
              />
            ) : null}
          </div>
        ) : null}
        <Dialog
          open={savingTemplate}
          onOpenChange={(open) => {
            if (!open) {
              setSavingTemplate(false);
            }
          }}
        >
          <DialogContent>
            <DialogHeader>
              <DialogTitle>保存为模板</DialogTitle>
              <DialogDescription>
                保存当前看板的图表和数据集配置，之后可从模板创建新看板
              </DialogDescription>
            </DialogHeader>
            <label className="flex flex-col gap-1.5 text-sm">
              模板名称
              <Input
                aria-label="模板名称"
                value={templateName}
                onChange={(event) => setTemplateName(event.target.value)}
              />
              {templateNameMessage ? (
                <span className="text-xs text-red-500">
                  {templateNameMessage}
                </span>
              ) : null}
            </label>
            <DialogFooter>
              <Button
                type="button"
                variant="ghost"
                onClick={() => setSavingTemplate(false)}
              >
                取消
              </Button>
              <Button
                type="button"
                disabled={templateNameMessage.length > 0}
                onClick={() => {
                  if (templateNameMessage) {
                    return;
                  }
                  onSaveTemplate(templateName.trim());
                  setSavingTemplate(false);
                }}
              >
                确定
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </LinkCharts.Provider>
  );
}
