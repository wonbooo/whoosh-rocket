import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { kingdeeApi } from '@/apis/kingdee/api';
import { IncompleteQueryError } from '@/apis/kingdee/pagination';
import { useKingdeeStore } from '@/store/useKingdeeStore';
import { readStandard } from '@/features/management/standardReport';
import {
  ledgerColumns,
  applicationGrid,
  compareLedger,
  suggestedMap,
} from '@/features/management/accuracy';
import { sceneById } from '@/features/scenarios/registry';
import { demoRun } from '@/features/scenarios/demo';
import { emptyOffice, useOffice, type Ticket } from '@/features/office/book';
import { makeCase, ticketOrigin } from '@/features/management/cases';
import { recheck } from '@/features/management/caseReview';

const today = '2026-12-27';
const scene = sceneById('biz-purchase-tax')!;
const sample = demoRun({ id: scene.id }, today);
const run = {
  ...sample,
  org: '48',
  demo: false,
  generation: 187,
  rows: sample.rows.map((row) => ({
    ...row,
    values: { ...row.values, org: '48' },
  })),
};
const binding = {
  form: 'RPT_SAMPLE',
  scheme: '',
  org: 'FOrg',
  from: 'FStart',
  to: 'FEnd',
  columns: Object.fromEntries(
    ledgerColumns(scene).map((c) => [c.key, 'F' + c.key]),
  ),
};
const grid = applicationGrid(scene, run);
const response = (rows: unknown[], count = rows.length) => ({
  Result: { Rows: rows, RowCount: count },
});
const original = useKingdeeStore.getState();
const oldOffice = useOffice.getState();
beforeEach(() => {
  useKingdeeStore.setState({
    sessionId: 'unit-fixture',
    orgId: 48,
    generation: 187,
  });
  vi.spyOn(kingdeeApi, 'getSysReportData').mockRejectedValue(
    new Error('意外的额外请求'),
  );
});
afterEach(() => {
  vi.restoreAllMocks();
  useKingdeeStore.setState(original);
  useOffice.setState(oldOffice);
});
describe('隔离的标准报表只读请求', () => {
  const read = (signal = new AbortController().signal) =>
    readStandard(scene, run, binding, signal, () => {});
  it('按返回行数翻页、核对当前组织期间、两页明细可逐行比对', async () => {
    const rpc = vi
      .mocked(kingdeeApi.getSysReportData)
      .mockResolvedValueOnce(response(grid.rows.slice(0, 1), grid.rows.length))
      .mockResolvedValueOnce(response(grid.rows.slice(1), grid.rows.length));
    const signal = new AbortController().signal;
    const actual = await read(signal);
    expect(rpc).toHaveBeenCalledTimes(2);
    expect(rpc).toHaveBeenNthCalledWith(
      2,
      'RPT_SAMPLE',
      expect.objectContaining({
        StartRow: 1,
        Limit: 3000,
        Model: { FOrg: { FID: 48 }, FStart: '2026-11-28', FEnd: today },
      }),
      signal,
    );
    expect(
      compareLedger(scene, run, actual, suggestedMap(scene, actual), 0.005)
        .complete,
    ).toBe(true);
  });
  it('其他组织、无总行数、读取失败、行数不足或变化均不得出结果', async () => {
    const rpc = vi.mocked(kingdeeApi.getSysReportData);
    const row = grid.rows[0];
    const other = [...row];
    other[ledgerColumns(scene).findIndex((x) => x.key === 'org')] = '3';
    rpc.mockResolvedValueOnce(response([other]));
    await expect(read()).rejects.toThrow('其他组织');
    rpc.mockResolvedValueOnce({ Result: { Rows: [] } });
    await expect(read()).rejects.toThrow('总行数');
    rpc.mockResolvedValueOnce({
      Result: {
        ResponseStatus: { IsSuccess: false, Errors: [{ Message: '禁用' }] },
        Rows: [],
        RowCount: 0,
      },
    });
    await expect(read()).rejects.toThrow('报表读取失败');
    rpc.mockResolvedValueOnce(response([], 1));
    await expect(read()).rejects.toBeInstanceOf(IncompleteQueryError);
    rpc
      .mockResolvedValueOnce(response([row], 2))
      .mockResolvedValueOnce(response([row], 3));
    await expect(read()).rejects.toBeInstanceOf(IncompleteQueryError);
  });
  it('已取消、未登录和中途切换组织时丢弃结果', async () => {
    const rpc = vi.mocked(kingdeeApi.getSysReportData);
    const c = new AbortController();
    c.abort();
    await expect(read(c.signal)).rejects.toThrow();
    useKingdeeStore.setState({ sessionId: '' });
    await expect(read()).rejects.toThrow('组织已变更');
    expect(rpc).not.toHaveBeenCalled();
    useKingdeeStore.setState({ sessionId: 'unit-fixture' });
    rpc.mockImplementationOnce(async () => {
      useKingdeeStore.setState({ orgId: 49 });
      return response(grid.rows);
    });
    await expect(read()).rejects.toThrow('组织已变更');
    expect(rpc).toHaveBeenCalledTimes(1);
  });
});
it('没有联系日期的未完成待办不能自动转入复核，已完成和已删除分别判断', async () => {
  const t: Ticket = {
    id: 'mock',
    title: '虚构待办',
    vendor: '',
    bill: '',
    entry: '',
    item: '',
    org: '',
    due: '',
    next: '',
    promise: '',
    logs: [],
    status: '待联系',
    created: today,
    updated: today,
  };
  const origin = ticketOrigin(t);
  for (const source of [
    origin,
    { ...origin, type: '预警' as const, source: 'task', key: 'task-mock' },
  ]) {
    const issue = makeCase(source, {
      owner: '甲',
      actor: '甲',
      note: '核对',
      due: today,
    });
    const check = async (tickets: Ticket[]) => {
      useOffice.setState({ book: { ...emptyOffice(), tickets } });
      return (
        await recheck(issue, today, new AbortController().signal, () => {})
      ).check;
    };
    expect(await check([t])).toBe('仍有异常');
    expect(await check([{ ...t, status: '已完成' }])).toBe('已消除');
    expect(await check([])).toBe('无法确认');
  }
});
