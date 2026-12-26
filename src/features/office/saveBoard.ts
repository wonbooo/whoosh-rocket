import { afterWorkspaceWrite, useAnalysisStore } from '../analysis/store';
import type { Dashboard } from '../analysis/types';
import { assertGeneration, useKingdeeStore } from '@/store/useKingdeeStore';
import { verifyTemplate } from '../analysis/validation';
export async function saveBoard(
  name: string,
  extra: Pick<Dashboard, 'insight' | 'pivot' | 'scenario'>,
  old?: Dashboard,
) {
  const state = useAnalysisStore.getState();
  const { generation, sessionId } = useKingdeeStore.getState();
  if (['loading', 'damaged', 'failed'].includes(state.status) || state.draft)
    throw new Error('看板处于编辑、加载或异常状态，请先在数据分析中处理');
  if (!name.trim() || name.trim().length > (old ? 256 : 150))
    throw new Error('请填写 1 至 ' + (old ? 256 : 150) + ' 字的看板名称');
  if (
    state.dashboards.some(
      (b) =>
        b.id !== old?.id &&
        b.name.trim().toLowerCase() === name.trim().toLowerCase(),
    )
  )
    throw new Error('已存在同名看板');
  if (old && state.dashboards.find((b) => b.id === old.id) !== old)
    throw new Error('看板已变化，请重新进入后保存');
  const dashboard = {
    ...(old ?? { id: crypto.randomUUID(), filters: [], widgets: [] }),
    name: name.trim(),
    ...extra,
  };
  const ids = new Set(
    dashboard.widgets.flatMap((w) => [w.datasetId, ...w.sources]),
  );
  verifyTemplate({
    ...dashboard,
    datasets: state.datasets.filter((d) => ids.has(d.id)),
  });
  if (!old || JSON.stringify(old) !== JSON.stringify(dashboard)) {
    state.saveDashboard(dashboard);
    if (sessionId && !(await afterWorkspaceWrite()))
      throw new Error('看板未成功写入，请在数据分析中重试');
  }
  assertGeneration(generation);
  return dashboard.id;
}
