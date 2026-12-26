import { create } from 'zustand';
import { history } from './versions';
import { verifyWorkspace } from './validation';
import {
  createRecord,
  whenHydrated,
  whenPersisted,
} from '@/lib/persistedRecord';
import { connectionKey, useKingdeeStore } from '@/store/useKingdeeStore';
import { db } from '@/lib/db';
import { DEFAULT_THEME_ID } from './themes';
import {
  analysisNamespace,
  commitWorkspace,
  emptyAnalysisState,
  readWorkspace,
  WORKSPACE_KEY,
  type AnalysisWorkspace,
} from './storage';
import type {
  AnalysisState,
  Dashboard,
  Dataset,
  Widget,
} from '@/features/analysis/types';
import type { InstantiatedBoard } from '@/features/analysis/templates';

type WriteStatus =
  'loading' | 'idle' | 'saving' | 'saved' | 'failed' | 'damaged';
interface AnalysisStore extends AnalysisState {
  restored?: number;
  scope: string;
  status: WriteStatus;
  failure: string;
  canRestore: boolean;
  draft: AnalysisWorkspace | null;
  draftId: string | null;
  undoStack: AnalysisWorkspace[];
  startDraft: (id: string) => void;
  undo: () => void;
  discard: () => void;
  finish: () => void;
  retry: () => void;
  restore: () => void;
  removePanel: (dashboardId: string, widgetId: string) => void;
  savePanel: (dashboardId: string, dataset: Dataset, widget: Widget) => void;
  themeId: string;
  hiddenTemplateIds: string[];
  hideTemplate: (id: string) => void;
  restoreTemplates: () => void;
  deleteTemplate: (id: string) => void;
  saveDataset: (dataset: Dataset) => void;
  deleteDataset: (id: string) => void;
  saveDashboard: (dashboard: Dashboard) => void;
  deleteDashboard: (id: string) => void;
  saveWidget: (dashboardId: string, widget: Widget) => void;
  deleteWidget: (dashboardId: string, widgetId: string) => void;
  applyTemplate: (board: InstantiatedBoard) => void;
  saveBoardTemplate: (
    template: AnalysisState['savedTemplates'][number],
  ) => void;
  deleteSavedTemplate: (id: string) => void;
}

function contents(state: AnalysisWorkspace): AnalysisWorkspace {
  const { datasets, dashboards, savedTemplates, hiddenTemplateIds } = state;
  return { datasets, dashboards, savedTemplates, hiddenTemplateIds };
}
const message = (e: unknown) =>
  e instanceof Error ? e.message : '本机存储不可用';
function blank(): AnalysisWorkspace {
  return { ...emptyAnalysisState(), hiddenTemplateIds: [] };
}
function session() {
  return {
    scope: connectionKey(useKingdeeStore.getState()),
    namespace: analysisNamespace(),
    online: Boolean(useKingdeeStore.getState().sessionId),
    raw: null as string | null,
    committed: null as AnalysisWorkspace | null,
    queue: Promise.resolve(),
    revision: 0,
  };
}
let active = session();

// 每个身份持有独立写队列。切换连接后，前一队列只能写回自己的命名空间。
function enqueue(next: AnalysisWorkspace) {
  const target = active;
  if (!target.online) return;
  const revision = ++target.revision;
  useAnalysisStore.setState({ status: 'saving', failure: '' });
  target.queue = target.queue.then(async () => {
    try {
      target.raw = await commitWorkspace(
        createRecord(target.namespace),
        target.raw,
        next,
        target.committed,
      );
      target.committed = next;
      if (active === target && target.revision === revision)
        useAnalysisStore.setState({
          status: 'saved',
          failure: '',
          canRestore: !!readPrevious(target.namespace),
        });
    } catch (error) {
      if (active === target && target.revision === revision)
        useAnalysisStore.setState({
          status: 'failed',
          failure: message(error),
        });
    }
  });
}
function readPrevious(namespace: string) {
  try {
    return readWorkspace(createRecord(namespace), true);
  } catch {
    return null;
  }
}

export function loadWorkspace() {
  const target = session();
  active = target;
  useAnalysisStore.setState({
    ...blank(),
    scope: target.scope,
    draft: null,
    draftId: null,
    undoStack: [],
    status: target.online ? 'loading' : 'idle',
    failure: '',
    canRestore: false,
  });
  if (!target.online) return;
  const fail = (e: unknown) => {
    if (active === target)
      useAnalysisStore.setState({
        status: 'damaged',
        failure: message(e),
        canRestore: !!readPrevious(target.namespace),
      });
  };
  const load = () => {
    if (active !== target) return;
    const record = createRecord(target.namespace);
    target.raw = record.get(WORKSPACE_KEY);
    const workspace = readWorkspace(record);
    target.committed = workspace;
    useAnalysisStore.setState({
      ...workspace,
      status: 'idle',
      failure: '',
      canRestore: !!readPrevious(target.namespace),
    });
  };
  if (!db.isAvailable()) {
    try {
      load();
    } catch (e) {
      fail(e);
    }
    return;
  }
  void whenPersisted(target.namespace)
    .catch(() => undefined)
    .then(() => whenHydrated(target.namespace))
    .then(load)
    .catch(fail);
}

export async function afterWorkspaceWrite() {
  const target = active;
  await target.queue;
  return (
    target === active &&
    target.online &&
    useAnalysisStore.getState().status === 'saved'
  );
}

export function readRevisions() {
  return history(active.raw);
}
export function workspaceSnapshot() {
  const s = useAnalysisStore.getState();
  if (
    !active.online ||
    s.draft ||
    !['idle', 'saved'].includes(s.status) ||
    s.scope !== active.scope ||
    !active.committed
  )
    throw new Error('工作区尚未就绪或有未保存的修改');
  return { value: contents(s), namespace: active.namespace, raw: active.raw };
}
export async function replaceWorkspace(input: AnalysisWorkspace) {
  const next = verifyWorkspace(input);
  const snapshot = workspaceSnapshot();
  if (JSON.stringify(snapshot.value) === JSON.stringify(next)) return;
  const state = useAnalysisStore.getState();
  useAnalysisStore.setState({ ...next, restored: (state.restored ?? 0) + 1 });
  enqueue(next);
  if (!(await afterWorkspaceWrite()))
    throw new Error('配置写入失败，请在数据分析中重试或重新加载');
}
function upsert<T extends { id: string }>(items: T[], item: T): T[] {
  const index = items.findIndex((current) => current.id === item.id);
  if (index < 0) {
    return [...items, item];
  }
  return items.map((current) => (current.id === item.id ? item : current));
}

export const useAnalysisStore = create<AnalysisStore>((update, get) => {
  const set = (change: (state: AnalysisStore) => Partial<AnalysisStore>) => {
    const prev = get();
    if (prev.status === 'loading' || prev.status === 'damaged') return;
    const next = contents({ ...prev, ...change(prev) });
    if (JSON.stringify(next) === JSON.stringify(contents(prev))) return;
    if (prev.draft) {
      update({
        ...next,
        undoStack: [...prev.undoStack.slice(-29), contents(prev)],
      });
    } else {
      update(next);
      enqueue(next);
    }
  };
  return {
    ...blank(),
    themeId: DEFAULT_THEME_ID,
    scope: active.scope,
    draft: null,
    draftId: null,
    undoStack: [],
    status: 'idle',
    failure: '',
    canRestore: false,
    startDraft: (id) => {
      if (!get().draft)
        update({ draft: contents(get()), draftId: id, undoStack: [] });
    },
    undo: () => {
      const stack = get().undoStack;
      const previous = stack.at(-1);
      if (previous) update({ ...previous, undoStack: stack.slice(0, -1) });
    },
    discard: () => {
      const draft = get().draft;
      if (draft)
        update({ ...draft, draft: null, draftId: null, undoStack: [] });
    },
    finish: () => {
      if (!get().draft) return;
      update({ draft: null, draftId: null, undoStack: [] });
      enqueue(contents(get()));
    },
    retry: () => {
      if (get().status === 'failed') enqueue(contents(get()));
      else loadWorkspace();
    },
    restore: () => {
      const previous = readPrevious(active.namespace);
      if (previous) {
        update({ ...previous, draft: null, draftId: null, undoStack: [] });
        enqueue(previous);
      }
    },
    savePanel: (dashboardId, dataset, widget) =>
      set((state) => ({
        datasets: upsert(state.datasets, dataset),
        dashboards: state.dashboards.map((board) =>
          board.id === dashboardId
            ? { ...board, widgets: upsert(board.widgets, widget) }
            : board,
        ),
      })),
    removePanel: (dashboardId, widgetId) =>
      set((state) => {
        const removed = state.dashboards
          .find((b) => b.id === dashboardId)
          ?.widgets.find((w) => w.id === widgetId);
        const dashboards = state.dashboards.map((b) =>
          b.id === dashboardId
            ? { ...b, widgets: b.widgets.filter((w) => w.id !== widgetId) }
            : b,
        );
        const used = datasetIdsOfBoards(dashboards);
        return {
          dashboards,
          datasets: state.datasets.filter(
            (d) => d.id !== removed?.datasetId || used.has(d.id),
          ),
        };
      }),
    restoreTemplates: () => set(() => ({ hiddenTemplateIds: [] })),
    hideTemplate: (id) =>
      set((state) => {
        const current = state.hiddenTemplateIds ?? [];
        if (current.includes(id)) {
          return {};
        }
        const hiddenTemplateIds = [...current, id];
        return { hiddenTemplateIds };
      }),
    saveDataset: (dataset) =>
      set((state) => ({ ...state, datasets: upsert(state.datasets, dataset) })),
    deleteDataset: (id) =>
      set((state) => ({
        datasets: state.datasets.filter((dataset) => dataset.id !== id),
        dashboards: state.dashboards.map((dashboard) => ({
          ...dashboard,
          widgets: dashboard.widgets
            .filter((widget) => widget.datasetId !== id)
            .map((widget) => ({
              ...widget,
              sources: (widget.sources ?? []).filter((source) => source !== id),
            })),
        })),
        savedTemplates: state.savedTemplates ?? [],
      })),
    saveDashboard: (dashboard) =>
      set((state) => ({
        ...state,
        dashboards: upsert(state.dashboards, dashboard),
      })),
    deleteDashboard: (id) =>
      set((state) => {
        const board = state.dashboards.find((dashboard) => dashboard.id === id);
        const owned = datasetIdsOf(board);
        for (const dataset of state.datasets) {
          if (dataset.dashboardId === id) {
            owned.add(dataset.id);
          }
        }
        const keptBoards = state.dashboards.filter(
          (dashboard) => dashboard.id !== id,
        );
        const stillUsed = datasetIdsOfBoards(keptBoards);
        return {
          ...state,
          dashboards: keptBoards,
          datasets: state.datasets.filter(
            (dataset) => !owned.has(dataset.id) || stillUsed.has(dataset.id),
          ),
        };
      }),
    saveWidget: (dashboardId, widget) =>
      set((state) => ({
        ...state,
        dashboards: state.dashboards.map((dashboard) =>
          dashboard.id === dashboardId
            ? { ...dashboard, widgets: upsert(dashboard.widgets, widget) }
            : dashboard,
        ),
      })),
    deleteWidget: (dashboardId, widgetId) =>
      set((state) => ({
        ...state,
        dashboards: state.dashboards.map((dashboard) =>
          dashboard.id === dashboardId
            ? {
                ...dashboard,
                widgets: dashboard.widgets.filter(
                  (widget) => widget.id !== widgetId,
                ),
              }
            : dashboard,
        ),
      })),
    applyTemplate: (board) =>
      set((state) => ({
        datasets: board.datasets.reduce(
          (datasets, dataset) =>
            datasets.some((current) => current.id === dataset.id)
              ? datasets
              : [...datasets, dataset],
          state.datasets,
        ),
        dashboards: upsert(state.dashboards, board.dashboard),
        savedTemplates: state.savedTemplates ?? [],
      })),
    saveBoardTemplate: (template) =>
      set((state) => ({
        ...state,
        savedTemplates: upsert(state.savedTemplates ?? [], template),
      })),
    deleteSavedTemplate: (id) =>
      set((state) => ({
        ...state,
        savedTemplates: (state.savedTemplates ?? []).filter(
          (template) => template.id !== id,
        ),
        datasets: withoutTemplateDatasets(state.datasets, state.dashboards, id),
      })),
    deleteTemplate: (id) =>
      set((state) => {
        const saved = (state.savedTemplates ?? []).some(
          (template) => template.id === id,
        );
        if (saved) {
          return {
            ...state,
            savedTemplates: (state.savedTemplates ?? []).filter(
              (template) => template.id !== id,
            ),
            datasets: withoutTemplateDatasets(
              state.datasets,
              state.dashboards,
              id,
            ),
          };
        }
        const hiddenTemplateIds = [
          ...new Set([...(state.hiddenTemplateIds ?? []), id]),
        ];
        return {
          ...{
            ...state,
            datasets: withoutTemplateDatasets(
              state.datasets,
              state.dashboards,
              id,
            ),
          },
          hiddenTemplateIds,
        };
      }),
  };
});

function datasetIdsOf(board: Dashboard | undefined): Set<string> {
  const ids = new Set<string>();
  for (const widget of board?.widgets ?? []) {
    if (widget.datasetId) {
      ids.add(widget.datasetId);
    }
    for (const source of widget.sources ?? []) {
      ids.add(source);
    }
  }
  return ids;
}

function datasetIdsOfBoards(dashboards: Dashboard[]): Set<string> {
  const ids = new Set<string>();
  for (const dashboard of dashboards) {
    for (const id of datasetIdsOf(dashboard)) {
      ids.add(id);
    }
  }
  return ids;
}

function withoutTemplateDatasets(
  datasets: AnalysisState['datasets'],
  dashboards: Dashboard[],
  templateId: string,
): AnalysisState['datasets'] {
  const used = datasetIdsOfBoards(dashboards);
  return datasets.filter((dataset) => {
    if (used.has(dataset.id) || dataset.dashboardId) {
      return true;
    }
    return !(
      dataset.origin?.templateId === templateId ||
      dataset.id.startsWith(`template:${templateId}:`)
    );
  });
}

useKingdeeStore.subscribe((next, prev) => {
  if (connectionKey(next) !== connectionKey(prev)) loadWorkspace();
});
loadWorkspace();
