import {
  createRecord,
  whenHydrated,
  replaceIfCurrent,
} from '@/lib/persistedRecord';
import {
  identityKey,
  useKingdeeStore,
  assertGeneration,
  privateNamespace,
} from '@/store/useKingdeeStore';

export type LegacySource = 'analysis' | 'supplier-aftersale';
const marker = 'migrated-account-v1';
/** 旧数据没有身份信息。必须由操作人指定归属，且不能覆盖已初始化的新空间。 */
export async function migrateLegacy(base: LegacySource, generation: number) {
  const state = useKingdeeStore.getState();
  const id = identityKey(state);
  if (!id) throw new Error('请先登录金蝶');
  if (!state.orgId || !state.username || !state.acctName || !state.serverUrl)
    throw new Error('当前登录身份或组织未确认，不能迁移旧版数据');
  assertGeneration(generation);
  const namespace = privateNamespace(base, state);
  await Promise.all([whenHydrated(base), whenHydrated(namespace)]);
  const old = createRecord(base),
    target = createRecord(namespace);
  const claim = async () => {
    assertGeneration(generation);
    const owner = old.get(marker);
    if (
      owner === null
        ? !(await replaceIfCurrent(old, marker, null, id))
        : owner !== id
    )
      throw new Error('旧记录已经分配给其他账号，不能再次迁移');
    assertGeneration(generation);
  };
  if (base === 'analysis') {
    const { readWorkspace, commitWorkspace, WORKSPACE_KEY } =
      await import('@/features/analysis/storage');
    if (target.get(WORKSPACE_KEY) !== null)
      throw new Error('当前看板已有配置，未覆盖');
    const workspace = readWorkspace(old);
    if (!Object.values(workspace).some((rows) => rows.length))
      throw new Error('没有可迁移的旧版看板');
    await claim();
    await commitWorkspace(target, null, workspace, null);
    const { loadWorkspace } = await import('@/features/analysis/store');
    assertGeneration(generation);
    loadWorkspace();
    return (
      '已迁移 ' +
      workspace.dashboards.length +
      ' 个看板、' +
      workspace.datasets.length +
      ' 个数据集、' +
      workspace.savedTemplates.length +
      ' 个模板'
    );
  }
  const { editableMonths, saveAftersaleMonths } =
    await import('@/features/supplier/aftersaleQuality');
  if (target.get('months') !== null)
    throw new Error('当前月表已初始化，未覆盖');
  const { months } = editableMonths(old);
  if (!months.length) throw new Error('没有可迁移的旧版月表');
  await claim();
  if (target.get('months') !== null)
    throw new Error('当前月表已初始化，未覆盖');
  await saveAftersaleMonths(
    target,
    months,
    [],
    state.userName || state.username,
  );
  assertGeneration(generation);
  return '已迁移 ' + months.length + ' 个月，仅保留必要列';
}
