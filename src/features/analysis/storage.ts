import type {
  AnalysisState,
  Dashboard,
  Dataset,
  SavedBoardTemplate,
} from './types';
import { normalizeDashboard, normalizeDataset } from './normalize';
import { verifyWorkspace } from './validation';
import { DEFAULT_THEME_ID } from './themes';
import {
  createRecord,
  replaceIfCurrent,
  type PersistedRecord,
} from '@/lib/persistedRecord';
import { keepHistory } from './versions';
import { privateNamespace } from '@/store/useKingdeeStore';

export const analysisNamespace = () => privateNamespace('analysis');
const currentRecord = () => createRecord(analysisNamespace());
export const WORKSPACE_KEY = 'workspace-v2';
export interface AnalysisSettings {
  themeId: string;
  hiddenTemplateIds: string[];
}
export type AnalysisWorkspace = AnalysisState &
  Pick<AnalysisSettings, 'hiddenTemplateIds'>;
type Contents = {
  datasets: Dataset[];
  dashboards: Dashboard[];
  savedTemplates?: SavedBoardTemplate[];
  hiddenTemplateIds?: string[];
};

export function emptyAnalysisState(): AnalysisState {
  return { datasets: [], dashboards: [], savedTemplates: [] };
}

function normalize(raw: unknown): AnalysisWorkspace {
  const data = verifyWorkspace(raw);
  return {
    datasets: data.datasets.map(normalizeDataset),
    dashboards: data.dashboards.map(normalizeDashboard),
    savedTemplates: data.savedTemplates.map((t) => ({
      ...normalizeDashboard(t),
      datasets: t.datasets.map(normalizeDataset),
    })),
    hiddenTemplateIds: data.hiddenTemplateIds,
  };
}

function legacy(record: PersistedRecord) {
  const list = (key: string) => {
    const raw = record.get(key);
    if (!raw) return [];
    try {
      const value: unknown = JSON.parse(raw);
      if (Array.isArray(value)) return value;
    } catch {
      /* handled below */
    }
    throw new Error('旧版 ' + key + ' 格式损坏，未修改源记录');
  };
  return normalize({
    datasets: list('datasets'),
    dashboards: list('dashboards'),
    savedTemplates: list('savedTemplates'),
    hiddenTemplateIds: list('hiddenTemplates'),
  });
}

function unpack(raw: string) {
  const value = JSON.parse(raw) as {
    version?: number;
    current?: unknown;
    previous?: unknown;
  };
  if (value?.version !== 2) throw new Error('不支持的看板快照版本');
  return value;
}

export function readWorkspace(
  record: PersistedRecord = currentRecord(),
  previous = false,
) {
  const raw = record.get(WORKSPACE_KEY);
  if (!raw && !previous) return legacy(record);
  if (!raw) throw new Error('还没有可恢复的版本');
  const data = unpack(raw);
  if (previous && !data.previous) throw new Error('还没有可恢复的版本');
  return normalize(previous ? data.previous : data.current);
}

export function loadAnalysisState(
  record: PersistedRecord = currentRecord(),
): AnalysisState {
  try {
    const { datasets, dashboards, savedTemplates } = readWorkspace(record);
    return { datasets, dashboards, savedTemplates };
  } catch {
    return emptyAnalysisState();
  }
}
export function loadAnalysisSettings(
  record: PersistedRecord = currentRecord(),
): AnalysisSettings {
  try {
    return {
      themeId: DEFAULT_THEME_ID,
      hiddenTemplateIds: readWorkspace(record).hiddenTemplateIds,
    };
  } catch {
    return { themeId: DEFAULT_THEME_ID, hiddenTemplateIds: [] };
  }
}

export function encodeWorkspace(
  state: Contents,
  previous: AnalysisWorkspace | null,
  raw: string | null = null,
) {
  const current = normalize({
    datasets: state.datasets,
    dashboards: state.dashboards,
    savedTemplates: state.savedTemplates ?? [],
    hiddenTemplateIds:
      state.hiddenTemplateIds ?? previous?.hiddenTemplateIds ?? [],
  });
  return JSON.stringify({
    version: 2,
    current,
    previous,
    history: keepHistory(raw, previous, current),
  });
}

/** 一个键一次原子写入。比较读取时取得的原文，防止覆盖其他窗口的新版本。 */
export async function commitWorkspace(
  record: PersistedRecord,
  expected: string | null,
  next: Contents,
  previous: AnalysisWorkspace | null,
) {
  const raw = encodeWorkspace(next, previous, expected);
  if (!(await replaceIfCurrent(record, WORKSPACE_KEY, expected, raw)))
    throw new Error('配置已在其他窗口变更，请重新加载后再编辑');
  return raw;
}

export function saveAnalysisState(
  state: Contents,
  record: PersistedRecord = currentRecord(),
) {
  const previous = readWorkspace(record);
  return record.set(
    WORKSPACE_KEY,
    encodeWorkspace(state, previous, record.get(WORKSPACE_KEY)),
  );
}
export function saveAnalysisSettings(
  settings: { themeId: string; hiddenTemplateIds?: string[] },
  record: PersistedRecord = currentRecord(),
) {
  if (!settings.hiddenTemplateIds) return;
  const current = readWorkspace(record);
  return saveAnalysisState(
    { ...current, hiddenTemplateIds: settings.hiddenTemplateIds },
    record,
  );
}
