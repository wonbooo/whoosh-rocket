import { saveFile } from '@/lib/saveFile';
import { useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { WorkspaceStatus } from './WorkspaceStatus';
import { useDecision } from '@/components/shared/useDecision';
import { validateDependencies } from './validation';
import { afterWorkspaceWrite } from './store';
import { useEffect, useState } from 'react';
import { useAnalysisStore } from '@/features/analysis/store';
import { useBoardTheme } from '@/features/analysis/themes';

import { boardExport, readBoardExport } from '@/features/analysis/normalize';
import {
  ALL_TEMPLATES as BOARD_TEMPLATES,
  instantiateSavedTemplate,
  instantiateTemplate,
  instantiateImportedBoard,
} from '@/features/analysis/templates';
import type { Dashboard, Dataset } from '@/features/analysis/types';
import { toast } from '@/hooks/use-toast';
import { connectionKey, useKingdeeStore } from '@/store/useKingdeeStore';
import { newId } from './boardPresentation';
import { Overview } from './BoardOverview';
import { DatasetEditor } from './DatasetEditor';
import type { BoardViewState } from './boardScope';
import { DashboardView } from './DashboardView';

export function BoardRoute() {
  const [params] = useSearchParams();
  return (
    <AnalysisPage
      key={params.get('board') ?? ''}
      requested={params.get('board')}
    />
  );
}
export function AnalysisPage({
  requested,
  templatesFirst = false,
}: { requested?: string | null; templatesFirst?: boolean } = {}) {
  const scope = useKingdeeStore(connectionKey);
  const loaded = useAnalysisStore((s) => s.scope);
  const status = useAnalysisStore((s) => s.status);
  const [view, setView] = useState(0);
  const startId = useAnalysisStore((s) => s.draftId);
  if (scope !== loaded) return null;
  return (
    <div className="min-w-0 p-4">
      <WorkspaceStatus key={scope} />
      {status !== 'loading' && status !== 'damaged' ? (
        <BoardWorkspace
          key={scope + view}
          initial={startId ?? (view === 0 ? requested : null) ?? null}
          templatesFirst={templatesFirst}
          onReset={() => setView((n) => n + 1)}
        />
      ) : null}
    </div>
  );
}
function BoardWorkspace({
  initial,
  templatesFirst,
  onReset,
}: {
  initial: string | null;
  templatesFirst: boolean;
  onReset: () => void;
}) {
  const datasets = useAnalysisStore((state) => state.datasets);
  const dashboards = useAnalysisStore((state) => state.dashboards);
  const savePanel = useAnalysisStore((s) => s.savePanel);
  const decision = useDecision();
  const [importError, setImportError] = useState('');
  const notify = (title: string, description: string) => {
    void afterWorkspaceWrite().then((saved) => {
      if (saved) toast({ title, description });
    });
  };
  const restored = useAnalysisStore((s) => s.restored);
  const saveDashboard = useAnalysisStore((state) => state.saveDashboard);
  const savedTemplates = useAnalysisStore((state) => state.savedTemplates);
  const saveBoardTemplate = useAnalysisStore(
    (state) => state.saveBoardTemplate,
  );
  const hiddenTemplateIds = useAnalysisStore(
    (state) => state.hiddenTemplateIds,
  );
  const hideTemplate = useAnalysisStore((s) => s.hideTemplate);
  const restoreTemplates = useAnalysisStore((s) => s.restoreTemplates);
  const deleteTemplate = useAnalysisStore((state) => state.deleteTemplate);
  const deleteDashboard = useAnalysisStore((state) => state.deleteDashboard);
  const applyTemplate = useAnalysisStore((state) => state.applyTemplate);
  const theme = useBoardTheme();

  const [editing, setEditing] = useState<Dataset | null>(null);
  const [view, setView] = useState<BoardViewState>();
  const [openDashboard, setOpenDashboard] = useState<string | null>(initial);
  const draft = useAnalysisStore((s) => !!s.draft);
  useEffect(() => {
    if (
      !editing &&
      openDashboard &&
      !dashboards.some((d) => d.id === openDashboard)
    )
      onReset();
  }, [editing, openDashboard, dashboards, onReset]);

  const dashboard = dashboards.find((item) => item.id === openDashboard);
  const purchaseTemplate = BOARD_TEMPLATES.find(
    (t) => t.id === 'purchase-inbound',
  );
  const previousView =
    view && view.dashboardId === dashboard?.id ? view : undefined;
  const legacyPurchase =
    dashboard &&
    !draft &&
    datasets.some(
      (d) =>
        (d.origin?.templateId === 'purchase-inbound' ||
          d.id.startsWith('template:purchase-inbound:')) &&
        !d.origin?.version &&
        dashboard.widgets.some(
          (w) => w.datasetId === d.id || w.sources.includes(d.id),
        ),
    );

  return (
    <div
      className="min-h-[calc(100vh-7rem)] p-2"
      style={{
        background: theme.background,
        color: theme.text,
        colorScheme: theme.dark ? 'dark' : 'light',
      }}
    >
      {decision.dialog}
      {importError ? (
        <p className="mb-3 text-sm text-destructive" role="alert">
          {importError}
        </p>
      ) : null}
      {editing ? (
        <DatasetEditor
          key={editing.id}
          dataset={editing}
          boardScope={previousView?.scope}
          boardFilters={previousView?.personalFilters ?? dashboard?.filters}
          merged={dashboard?.widgets.some(
            (w) => w.datasetId === editing.id && w.sources.length > 0,
          )}
          theme={theme}
          onCancel={() => setEditing(null)}
          onSave={(dataset) => {
            const widget = dashboard?.widgets.find(
              (w) => w.datasetId === dataset.id,
            );
            if (!dashboard || !widget) return;
            savePanel(dashboard.id, dataset, {
              ...widget,
              title: dataset.name.trim() || widget.title,
              chartType: dataset.chartType,
            });
            setEditing(null);
            if (draft)
              toast({
                title: '数据集已加入布局草稿',
                description: '点击「保存布局」保留本次修改',
              });
            else notify('数据集已保存', dataset.name);
          }}
        />
      ) : dashboard ? (
        <>
          {legacyPurchase && purchaseTemplate && (
            <div
              role="status"
              className="mb-3 flex flex-wrap items-center gap-3 rounded-md border p-3 text-sm"
              style={{ borderColor: theme.border, background: theme.panel }}
            >
              <span className="flex-1">
                此看板使用旧版采购模板，订单数可能按明细行重复计算。可用新版模板另建看板，原看板和自定义配置会保留。
              </span>
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  const base = dashboard.name.slice(0, 130) + ' · 新版';
                  let name = base,
                    suffix = 2;
                  while (dashboards.some((b) => b.name.trim() === name))
                    name = base + ' ' + suffix++;
                  const board = instantiateTemplate(purchaseTemplate, name);
                  applyTemplate(board);
                  setOpenDashboard(board.dashboard.id);
                  notify('已从新版采购模板创建', name);
                }}
              >
                从新版创建副本
              </Button>
            </div>
          )}
          <DashboardView
            key={dashboard.id + ':' + (restored ?? 0)}
            dashboard={dashboard}
            datasets={datasets}
            theme={theme}
            onBack={async () => {
              if (draft) {
                if (
                  !(await decision.confirm(
                    '布局和数据集尚未保存。确定放弃本次编辑并返回？',
                    '退出布局编辑',
                    '放弃并返回',
                  ))
                )
                  return;
                useAnalysisStore.getState().discard();
              }
              setView(undefined);
              setOpenDashboard(null);
            }}
            previousView={previousView}
            onEditDataset={(dataset, current) => {
              setView(current);
              setEditing(dataset);
            }}
            templateNames={[
              ...BOARD_TEMPLATES.map((template) => template.name),
              ...(savedTemplates ?? []).map((template) => template.name),
            ]}
            onSaveTemplate={(name) => {
              const referenced = new Set<string>();
              for (const widget of dashboard.widgets) {
                if (widget.datasetId) {
                  referenced.add(widget.datasetId);
                }
                for (const source of widget.sources ?? []) {
                  referenced.add(source);
                }
              }
              try {
                validateDependencies(
                  datasets,
                  dashboard.widgets,
                  dashboard.filters,
                );
              } catch (e) {
                setImportError(e instanceof Error ? e.message : String(e));
                return;
              }
              saveBoardTemplate({
                ...(dashboard.pivot
                  ? { pivot: structuredClone(dashboard.pivot) }
                  : {}),
                ...(dashboard.scenario
                  ? { scenario: structuredClone(dashboard.scenario) }
                  : {}),
                ...(dashboard.insight
                  ? { insight: { ...dashboard.insight } }
                  : {}),
                ...(dashboard.review ? { review: dashboard.review } : {}),
                id: newId(),
                name,
                datasets: datasets
                  .filter((dataset) => referenced.has(dataset.id))
                  .map((dataset) => {
                    const copy = { ...dataset };
                    delete copy.dashboardId;
                    return copy;
                  }),
                filters: dashboard.filters.map((filter) => ({ ...filter })),
                widgets: dashboard.widgets.map((widget) => ({
                  ...widget,
                  sources: [...(widget.sources ?? [])],
                  layout: { ...widget.layout },
                })),
              });
              notify('已保存为模板', name);
            }}
          />
        </>
      ) : (
        <Overview
          templatesFirst={templatesFirst}
          dashboards={dashboards}
          theme={theme}
          templates={[
            ...BOARD_TEMPLATES.filter(
              (template) => !hiddenTemplateIds?.includes(template.id),
            ),
            ...(savedTemplates ?? []),
          ]}
          onHideTemplate={(id) =>
            BOARD_TEMPLATES.some((t) => t.id === id)
              ? hideTemplate(id)
              : deleteTemplate(id)
          }
          onRestoreTemplates={
            BOARD_TEMPLATES.some((t) => hiddenTemplateIds?.includes(t.id))
              ? restoreTemplates
              : undefined
          }
          onOpenDashboard={setOpenDashboard}
          onDeleteDashboard={deleteDashboard}
          onExportDashboard={(dashboard) => {
            try {
              validateDependencies(
                datasets,
                dashboard.widgets,
                dashboard.filters,
              );
            } catch (e) {
              setImportError(
                '导出前请补全配置 · ' +
                  (e instanceof Error ? e.message : String(e)),
              );
              return;
            }
            setImportError('');
            const exported = boardExport(dashboard, datasets);
            const blob = new Blob([JSON.stringify(exported, null, 2)], {
              type: 'application/json',
            });
            void saveFile(
              (dashboard.name.trim() || '看板') + '.whoosh-board.json',
              blob,
            );
          }}
          onImportBoard={(text) => {
            let imported;
            try {
              imported = readBoardExport(text);
              setImportError('');
            } catch (e) {
              setImportError(
                '导入失败 · ' +
                  (e instanceof Error ? e.message : '看板格式无效'),
              );
              return;
            }
            const taken = new Set(dashboards.map((item) => item.name.trim()));
            let name = imported.name.trim() || '导入的看板';
            if (taken.has(name)) {
              let suffix = 2;
              while (taken.has(`${name} ${suffix}`)) {
                suffix += 1;
              }
              name = `${name} ${suffix}`;
            }
            const board = instantiateImportedBoard(imported, name);
            applyTemplate(board);
            setOpenDashboard(board.dashboard.id);
            notify(
              '看板已导入',
              `${board.dashboard.name}，含 ${board.datasets.length} 个数据集`,
            );
          }}
          onCreateDashboard={() => {
            const taken = new Set(dashboards.map((item) => item.name.trim()));
            let suffix = dashboards.length + 1;
            while (taken.has(`看板 ${suffix}`)) suffix += 1;
            const created: Dashboard = {
              id: newId(),
              name: `看板 ${suffix}`,
              filters: [],
              widgets: [],
            };
            saveDashboard(created);
            setOpenDashboard(created.id);
          }}
          onApplyTemplate={(templateId, dashboardName) => {
            const saved = (savedTemplates ?? []).find(
              (item) => item.id === templateId,
            );
            const builtin = BOARD_TEMPLATES.find(
              (item) => item.id === templateId,
            );
            const board = saved
              ? instantiateSavedTemplate(saved, dashboardName)
              : builtin
                ? instantiateTemplate(builtin, dashboardName)
                : null;
            if (!board) {
              return;
            }
            applyTemplate(board);
            setOpenDashboard(board.dashboard.id);
            notify(
              '已从模板创建',
              `${board.dashboard.name}，含 ${board.datasets.length} 个数据集，可直接编辑微调`,
            );
          }}
        />
      )}
    </div>
  );
}

export { DatasetEditor } from './DatasetEditor';
export { FilterRows } from './FilterRows';
