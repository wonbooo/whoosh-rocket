import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useKingdeeStore } from '@/store/useKingdeeStore';
import { kingdeeApi } from '@/apis/kingdee/api';
import {
  compatibilityForms,
  checkCompatibility,
  comparison,
  compatibilitySheets,
  savedCheck,
} from '@/features/office/compatibility';
vi.mock('@/apis/kingdee/api', () => ({
  kingdeeApi: { queryMetadata: vi.fn(), queryBill: vi.fn() },
}));
const item = compatibilityForms().find((v) => v.form === 'BD_Department')!;
const check = (c = new AbortController()) => checkCompatibility(item, c.signal);
const metadata = vi.mocked(kingdeeApi.queryMetadata),
  sample = vi.mocked(kingdeeApi.queryBill);
const response = (rows: unknown[][]) => ({
  rows,
  rowCount: rows.length,
  truncated: false,
});
beforeEach(() => {
  useKingdeeStore.getState().setSession('synthetic', 'local', 28);
  metadata.mockResolvedValue({
    Fields: [
      ...new Set([...item.fields, item.org, 'FGroup', 'FCreateDate']),
    ].map((Key) => ({
      Key,
      Name: Key,
      LookUpObjectFormId: Key === 'FGroup' ? 'BD_DepartmentGroup' : undefined,
    })),
  });
  sample.mockResolvedValue(response([[28]]));
});
afterEach(() => {
  vi.resetAllMocks();
  useKingdeeStore.getState().clearSession();
});
it('只查询当前组织字段一行，兼容性报告不带业务样本', async () => {
  const verified = await check();
  expect(verified.state, verified.issues.join(' | ')).toBe('已验证组织');
  expect(sample).toHaveBeenCalledWith(
    expect.objectContaining({
      formId: item.form,
      fieldKeys: item.org,
      filterString: item.org + ' = 28',
      limit: 1,
      topCount: 1,
    }),
  );
  expect(savedCheck.parse([verified])).toHaveLength(1);
  sample.mockResolvedValue(response([]));
  const empty = await check();
  expect(empty.state).toBe('无可见样本');
  expect(comparison(empty, [verified])).toContain('已验证组织 → 无可见样本');
  expect(compatibilitySheets([empty], [verified])).toHaveLength(3);
  sample.mockResolvedValue(response([[53]]));
  expect((await check()).state).toBe('组织不符');
});
it('元数据不可见、字段缺失、未知失败和业务空表各自显示不同状态', async () => {
  metadata.mockRejectedValueOnce(Error('无权限'));
  expect((await check()).state).toBe('权限受限');
  metadata.mockResolvedValueOnce({ Fields: [{ Key: 'FName' }] });
  const lacking = await check();
  expect(lacking.state).toBe('缺少映射');
  expect(lacking.issues.length).toBeGreaterThan(0);
  metadata.mockResolvedValueOnce({});
  expect((await check()).state).toBe('未能核实');
  expect(sample).not.toHaveBeenCalled();
});
it('切换组织或手工取消时放弃原范围的自检', async () => {
  const c = new AbortController();
  c.abort();
  await expect(check(c)).rejects.toThrow();
  expect(metadata).not.toHaveBeenCalled();
  metadata.mockImplementationOnce(async () => {
    useKingdeeStore.getState().setSession('second', 'local', 8);
    return {};
  });
  await expect(check()).rejects.toThrow();
  expect(sample).not.toHaveBeenCalled();
});
