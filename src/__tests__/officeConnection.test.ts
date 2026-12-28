import { webcrypto } from 'node:crypto';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { useKingdeeStore } from '@/store/useKingdeeStore';
import { kingdeeApi } from '@/apis/kingdee/api';
import type { BillQueryParams } from '@/types/kingdee';
import { useOffice, updateOffice } from '@/features/office/book';
import { reviewOne, reviewOptions } from '@/features/insights/review';
import { readData } from '@/features/insights/read';
import { defaultSettings } from '@/features/insights/registry';
import { addTickets, ticketOf } from '@/features/office/follow';
import { saveBoard } from '@/features/office/saveBoard';
import { verifyReceipts } from '@/features/office/receipts';
import { useAnalysisStore } from '@/features/analysis/store';
import {
  createBackup,
  applyRestore,
  prepareRestore,
} from '@/features/office/backup';
import { archive, prepareReport, reportRange } from '@/features/office/reports';
import { evaluate, refreshInbox, useInbox } from '@/features/office/inbox';
const day = '2026-12-26';
const original = useKingdeeStore.getState();
function connect(username = 'A') {
  const generation = useKingdeeStore.getState().generation + 1;
  useKingdeeStore.setState({
    generation,
    sessionId: 'fake-session',
    username,
    orgId: 48,
    acctName: '演示',
    serverUrl: 'https://example.invalid',
    password: 'omitted-from-backup',
  });
}
const ready = () =>
  vi.waitFor(() => {
    expect(useOffice.getState().ready).toBe(true);
    expect(useOffice.getState().busy).toBe(false);
    expect(useAnalysisStore.getState().status).not.toBe('loading');
  });
const source: Record<string, string | number> = {
  FID: '100',
  FPOOrderEntry_FEntryID: '51',
  FBillNo: 'TEST-01',
  FDate: day,
  FDeliveryDate: day,
  FPurchaseOrgId: 48,
  'FSupplierId.FNumber': 'S001',
  'FSupplierId.FName': '样本供应商',
  'FMaterialId.FNumber': '0001',
  'FMaterialId.FName': '包装',
  'FMaterialId.FSpecification': '小号',
  'FUnitId.FNumber': '张',
  FQty: 15,
  FRemainReceiveQty: 8,
  FAllAmount: 10,
  'FSettleCurrId.FNumber': 'CNY',
  'FPurchaserId.FName': '演示采购员',
};
let items: Record<string, string | number>[] = [];
const c = () => new AbortController().signal;
const arrival = () =>
  readData(defaultSettings('arrivals'), c(), { today: day });
beforeEach(async () => {
  vi.stubGlobal('crypto', webcrypto);
  localStorage.clear();
  items = [{ ...source }];
  vi.spyOn(kingdeeApi, 'queryMetadata').mockImplementation(async (form) => {
    if (form !== 'PUR_PurchaseOrder') throw new Error('模拟缺少来源权限');
    const keys = new Set(Object.keys(source).map((k) => k.split('.')[0]));
    return {
      Result: {
        NeedReturnData: {
          Name: '采购订单',
          Entrys: [
            {
              Key: 'FPOOrderEntry',
              Fields: [...keys].map((Key) => ({ Key, Name: Key })),
            },
          ],
        },
      },
    };
  });
  vi.spyOn(kingdeeApi, 'queryBill').mockImplementation(
    async <T>(p: BillQueryParams) => {
      const rows = items
        .slice(p.startRow ?? 0, (p.startRow ?? 0) + (p.limit ?? items.length))
        .map((r) => p.fieldKeys.split(',').map((k) => r[k])) as T[];
      return { rows, rowCount: rows.length, truncated: false };
    },
  );
  connect();
  await ready();
});
afterEach(() => {
  vi.restoreAllMocks();
  useKingdeeStore.setState({
    ...original,
    generation: useKingdeeStore.getState().generation + 1,
  });
  vi.unstubAllGlobals();
  localStorage.clear();
});
describe('模拟账套连接和存储联调', () => {
  it('单项账套抽查最多取指定条数，只读当前组织，异常结果不回显记录', async () => {
    expect((await reviewOne('arrivals', 10, c())).state).toBe('已抽查');
    const params = vi.mocked(kingdeeApi.queryBill).mock.calls[0][0];
    expect(params.topCount).toBe(10);
    expect(params.filterString).toContain('FPurchaseOrgId = 48');
    items[0].FPurchaseOrgId = 49;
    expect((await reviewOne('arrivals', 30, c())).checks.join('')).toContain(
      '组织不符',
    );
    items = [source, source];
    expect((await reviewOne('arrivals', 30, c())).state).toBe('未通过');
    items = Array.from({ length: 11 }, () => source);
    expect((await reviewOne('arrivals', 10, c())).checks.join('')).toContain(
      '上限',
    );
    vi.mocked(kingdeeApi.queryBill).mockRejectedValueOnce(
      new Error('服务器内部错误 TEST-01 样本供应商'),
    );
    expect(JSON.stringify(await reviewOne('arrivals', 30, c()))).not.toMatch(
      /TEST-01|样本供应商/,
    );
    await expect(reviewOne('stock', 500, c())).rejects.toThrow('行数');
    const cancel = new AbortController();
    cancel.abort();
    await expect(reviewOne('stock', 30, cancel.signal)).rejects.toThrow();
  });
  it('三张综合看板逐组抽查，逐行校验当前采购组织', async () => {
    const original = reviewOptions.slice(-3);
    items = [];
    for (const item of original)
      expect((await reviewOne(item.id, 10, c())).state).toBe('无样本');
    expect(kingdeeApi.queryBill).toHaveBeenCalledTimes(24);
    items = [
      {
        ...source,
        FPurchaseOrgId: 49,
        FPurOrgId: 49,
        FSourceOrgId: 49,
        FStockOrgId: 49,
      },
    ];
    const result = await reviewOne(original[0].id, 10, c());
    expect(result.state).toBe('未通过');
    expect(result.checks.join('')).toContain('组织不符');
  });
  it('只读查询限定组织、审核与日期，交期提醒可跳回该日', async () => {
    const data = await arrival();
    expect(data.rows).toHaveLength(1);
    const p = vi.mocked(kingdeeApi.queryBill).mock.calls[0][0];
    expect(p.filterString).toContain('FPurchaseOrgId = 48');
    expect(p.filterString).toContain("FDocumentStatus = 'C'");
    expect(p.filterString).toContain("FDeliveryDate < '2027-01-02'");
    expect(p.filterString).toContain('FRemainReceiveQty > 0');
    expect(p.orderString).toContain('FPOOrderEntry_FEntryID ASC');
    expect(
      evaluate(data, useOffice.getState().book.prefs, day).alerts[0].link,
    ).toContain('due=' + day);
  });
  it('不同组织返回值和重复分录均停止汇总', async () => {
    items[0].FPurchaseOrgId = 49;
    await expect(arrival()).rejects.toThrow('组织');
    items = [source, source];
    await expect(arrival()).rejects.toThrow('重复');
  });
  it('回读零余额不自动结束跟单，分录相同但单据不同不能标记到货', async () => {
    const line = (await arrival()).rows[0],
      ticket = ticketOf(line);
    items[0].FRemainReceiveQty = 0;
    expect(await verifyReceipts([ticket], c())).toEqual(new Set([ticket.id]));
    expect(ticket.status).toBe('待联系');
    expect(
      vi.mocked(kingdeeApi.queryBill).mock.calls.at(-1)?.[0].startRow,
    ).toBe(1);
    items[0].FID = '101';
    expect((await verifyReceipts([ticket], c())).size).toBe(0);
    items = [{ ...source, FRemainReceiveQty: 0 }, source];
    await expect(verifyReceipts([ticket], c())).rejects.toThrow('重复');
  });
  it('临时权限失败允许人工查看不完整报告，阻止自动归档', async () => {
    const report = await prepareReport(
      { name: '日报', period: reportRange('日报', day), today: day },
      c(),
    );
    expect(report.unavailable).toContain('来料质量波动');
    expect(report.warnings.join(' ')).toContain('模拟缺少来源权限');
    await expect(archive(report, true)).rejects.toThrow('暂停自动归档');
    expect(useOffice.getState().book.reports).toHaveLength(0);
  });
  it('本机扫描不会读取金蝶，手动扫描显示失败来源', async () => {
    await refreshInbox(true);
    expect(kingdeeApi.queryMetadata).not.toHaveBeenCalled();
    await refreshInbox();
    expect(kingdeeApi.queryMetadata).toHaveBeenCalled();
    expect(useInbox.getState().errors.length).toBeGreaterThan(0);
    expect(useInbox.getState().localOnly).toBe(false);
  });
  it('真实存储适配器能从备份同时恢复看板和跟单，切换账号不可读', async () => {
    const data = await arrival();
    await saveBoard('独立看板', { insight: defaultSettings('arrivals') });
    await updateOffice((b) => {
      addTickets(b, data.rows);
    });
    await ready();
    const raw = JSON.stringify(await createBackup(true));
    expect(raw).not.toMatch(/fake-session|omitted-from-backup|example.invalid/);
    const file = { size: raw.length, text: async () => raw } as File;
    const stale = await prepareRestore(file);
    await updateOffice((b) => {
      b.tickets = [];
    });
    await ready();
    await expect(applyRestore(stale, false)).rejects.toThrow('已变化');
    await saveBoard('临时看板', { insight: defaultSettings('prices') });
    await applyRestore(await prepareRestore(file), false);
    await ready();
    expect(useOffice.getState().book.tickets).toHaveLength(1);
    expect(useAnalysisStore.getState().dashboards.map((d) => d.name)).toEqual([
      '独立看板',
    ]);
    connect('B');
    await ready();
    expect(useOffice.getState().book.tickets).toHaveLength(0);
    expect(useAnalysisStore.getState().dashboards).toHaveLength(0);
    await expect(prepareRestore(file)).rejects.toThrow('账号不匹配');
    connect('A');
    await ready();
    expect(useOffice.getState().book.tickets[0].bill).toBe('TEST-01');
  });
  it('取字段期间切换账号会丢弃旧查询，避免向新账号提交查询', async () => {
    const pending = arrival();
    connect('B');
    await expect(pending).rejects.toThrow('连接已变化');
    expect(kingdeeApi.queryBill).not.toHaveBeenCalled();
  });
});
