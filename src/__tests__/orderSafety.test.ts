import { createRecord } from '@/lib/persistedRecord';
import { vi } from 'vitest';
import * as XLSX from 'xlsx';
import {
  inspectOrderSheet,
  resolveOwner,
  checkedLines,
} from '@/features/orders/preflight';
import { groupLines, quantityText } from '@/features/orders/types';
import {
  businessDay,
  excelSerialToYmd,
  normalizeArrivalDate,
} from '@/lib/businessDate';
import {
  readSaveOutcome,
  flattenCreatedBills,
  operateBills,
} from '@/apis/kingdee/receipts';
import {
  batchNamespace,
  readBatchHistory,
  freezeBatch,
  listBatches,
  persistBatch,
  canRun,
} from '@/features/orders/batches';
import {
  executeBatch,
  resolveItem,
  viewOriginal,
} from '@/features/orders/operations';
import { useKingdeeStore } from '@/store/useKingdeeStore';
import { kingdeeApi } from '@/apis/kingdee/api';

vi.mock('@/apis/kingdee/api', () => ({
  kingdeeApi: { saveBill: vi.fn(), viewBill: vi.fn(), submitBill: vi.fn() },
}));

const headers = [
  '供应商',
  '采购员',
  '货主',
  '物料编码',
  '收货仓库',
  '申请数量',
  '货主',
  '预计入库时间',
  '保管者',
  '单位',
];
const row = ['S1', 'P1', 'H', 'M1', 'W1', 10, 'H', '2026-09-29', '', '件'];
const row2 = ['S2', 'P2', 'H', 'M2', 'W2', 20, 'H', '2026-09-29', '', '件'];
const pack = (...rows: unknown[][]) =>
  inspectOrderSheet('packaging', XLSX.utils.aoa_to_sheet([headers, ...rows]));
const reply = (number: string) => ({
  Result: {
    ResponseStatus: {
      IsSuccess: true,
      SuccessEntitys: [{ Number: number, Id: 1 }],
    },
  },
});
const viewed = (status: string) => ({
  Result: {
    ResponseStatus: { IsSuccess: true },
    Result: { Id: 1, BillNo: 'K1', DocumentStatus: status },
  },
});
function order() {
  const data = pack(row, row2);
  return freezeBatch(data, new Set(data.lines.map((l) => l.id)));
}
beforeEach(() => {
  localStorage.clear();
  vi.resetAllMocks();
  useKingdeeStore.setState({
    acctName: 'demo',
    username: 'buyer',
    serverUrl: 'https://test.example/',
  });
  useKingdeeStore.getState().setSession('session', 'buyer', 1);
});
it('keeps two real lines at 30, splits two header identities and requires explicit ownership for orphan lines', () => {
  const repeated = pack(row, [...row.slice(0, 5), 20, ...row.slice(6)]);
  expect(groupLines(checkedLines(repeated))).toHaveLength(1);
  expect(quantityText(repeated.lines)).toBe('30件');
  expect(new Set(repeated.lines.map((l) => l.id)).size).toBe(2);
  const data = pack(row, row2, [
    '',
    '',
    '',
    'M3',
    'W',
    40,
    'H',
    '2026-09-30',
    '',
    '箱',
  ]);
  expect(groupLines(data.lines).map((g) => g.rows.length)).toEqual([1, 1]);
  expect(data.issues[0]?.row).toBe(4);
  expect(() => checkedLines(data)).toThrow(/多个表头/);
  const resolved = resolveOwner(
    data,
    4,
    data.issues[0].candidates![1].id,
    'me',
  );
  expect(resolved.lines[2].supplier).toBe('S2');
  expect(quantityText(checkedLines(resolved))).toBe('30件、40箱');
  expect(groupLines(pack(row, ['S1', ...row2.slice(1)]).lines)).toHaveLength(2);
});
it('blocks non-empty rows with missing material and does not lose source numbers', () => {
  const data = pack(
    row,
    ['', '', '', '', 'W', 99, 'H', '2026/02/30'],
    ['', '', '', '', 'W', 100, 'H', '2026/09/30'],
  );
  expect(data.issues.map((i) => i.row)).toEqual([3, 4]);
  expect(() => freezeBatch(data, new Set(data.lines.map((l) => l.id)))).toThrow(
    /异常/,
  );
  for (const kind of ['aftersale', 'subcontract'] as const) {
    const columns =
      kind === 'aftersale'
        ? ['物料编码', '申请数量', '到货日期', '建议供应商']
        : ['物料编码', '数量', '计划完工时间', '供应商'];
    const sheet = XLSX.utils.aoa_to_sheet([
      columns,
      ['M', 1, 46000, 'S'],
      ['', 99, 46000, 'S'],
    ]);
    expect(inspectOrderSheet(kind, sheet).issues).toMatchObject([
      { row: 3, reason: '缺少物料编码' },
    ]);
  }
});
it('uses calendar days for Excel, leap years and Shanghai business dates', () => {
  expect(excelSerialToYmd(46294.75)).toBe('2026/09/29');
  expect(excelSerialToYmd(0, true)).toBe('1904/01/01');
  expect(() => excelSerialToYmd(60)).toThrow();
  expect(normalizeArrivalDate('2028/2/29')).toBe('2028/02/29');
  expect(() => normalizeArrivalDate('2026/2/29')).toThrow();
  expect(() => normalizeArrivalDate('2026/13/40')).toThrow();
  expect(businessDay(new Date('2026-12-23T16:30:00Z'))).toBe('2026-12-24');
});
it('checks every response and never pairs unrelated entity identifiers', () => {
  const data = readSaveOutcome([
    {
      ResponseStatus: {
        IsSuccess: true,
        SuccessEntitys: [{ Id: 10 }, { Id: 20, Number: 'N20' }],
      },
    },
    {
      Result: {
        ResponseStatus: { IsSuccess: false, Errors: [{ Message: '失败' }] },
      },
    },
  ]);
  expect(data.success).toBe(false);
  expect(data.message).toMatch(/部分成功/);
  expect(
    flattenCreatedBills([
      { supplier: 'A', billNos: data.numbers, billIds: data.ids },
    ]),
  ).toMatchObject([
    { billNo: '', billId: '10' },
    { billNo: 'N20', billId: '20' },
  ]);
});
it('records before sending, retries only rejected lines, re-reads submit and disallows double submit', async () => {
  const initial = order();
  const attempted: string[] = [];
  vi.mocked(kingdeeApi.saveBill).mockImplementation(async ({ model }) => {
    expect(listBatches()[0].items.some((i) => i.status === 'sending')).toBe(
      true,
    );
    attempted.push(
      (model as { F_PRZG_GYS: { FNumber: string } }).F_PRZG_GYS.FNumber,
    );
    return attempted.length === 2
      ? {
          ResponseStatus: {
            IsSuccess: false,
            Errors: [{ Message: '仓库错误' }],
          },
        }
      : reply('K1');
  });
  vi.mocked(kingdeeApi.viewBill).mockResolvedValue(viewed('A'));
  const result = await executeBatch(
    initial,
    'create',
    initial.items.map((i) => i.id),
    true,
  );
  const [first, second] = result.items;
  expect(first.status).toBe('done');
  expect(second.status).toBe('failed');
  expect(canRun(result.kind, first, 'audit')).toBe(false);
  await expect(executeBatch(result, 'create', [first.id])).rejects.toThrow();
  const corrected = await resolveItem(result, second.id, { warehouse: 'W4' });
  const retried = await executeBatch(corrected, 'create', [second.id]);
  expect(attempted).toEqual(['S1', 'S2', 'S2']);
  vi.mocked(kingdeeApi.submitBill).mockResolvedValue(reply('K1'));
  vi.mocked(kingdeeApi.viewBill)
    .mockResolvedValueOnce(viewed('A'))
    .mockResolvedValueOnce(viewed('B'));
  const submitted = await executeBatch(retried, 'submit', [first.id]);
  expect(canRun(result.kind, submitted.items[0], 'audit')).toBe(true);
  await expect(executeBatch(submitted, 'submit', [first.id])).rejects.toThrow();
  expect(kingdeeApi.submitBill).toHaveBeenCalledTimes(1);
});
it('quarantines timeouts and interrupted writes and scopes subsequent reads to the operator', async () => {
  const initial = order();
  vi.mocked(kingdeeApi.saveBill).mockRejectedValue(new Error('timeout'));
  const timeout = await executeBatch(
    initial,
    'create',
    [initial.items[0].id],
    true,
  );
  expect(timeout.items[0].status).toBe('unknown');
  await expect(
    executeBatch(timeout, 'create', [timeout.items[0].id]),
  ).rejects.toThrow();
  const interrupted = order();
  interrupted.items[0].status = 'sending';
  await persistBatch(null, interrupted);
  expect(
    listBatches().find((b) => b.id === interrupted.id)?.items[0].status,
  ).toBe('unknown');
  useKingdeeStore.getState().clearSession();
  expect(listBatches()).toEqual([]);
  useKingdeeStore.setState({ acctName: 'other' });
  useKingdeeStore.getState().setSession('B', 'user', 1);
  expect(listBatches()).toEqual([]);
  expect(kingdeeApi.saveBill).toHaveBeenCalledTimes(1);
});

it('keeps conversion drafts and mixed replies for reconciliation without allowing retries', async () => {
  const batch = order();
  vi.mocked(kingdeeApi.saveBill)
    .mockResolvedValueOnce({
      Result: {
        ResponseStatus: { IsSuccess: false, Errors: [{ Message: '保存失败' }] },
        ConvertResponseStatus: {
          IsSuccess: true,
          SuccessEntitys: [{ Id: 18, Number: 'D1' }],
        },
      },
    })
    .mockResolvedValueOnce({
      Result: {
        ResponseStatus: [
          { IsSuccess: true, SuccessEntitys: [{ Id: 20, Number: 'N20' }] },
          { IsSuccess: false, Errors: [{ Message: '其他行失败' }] },
        ],
      },
    });
  const result = await executeBatch(
    batch,
    'create',
    batch.items.map((i) => i.id),
    true,
  );
  expect(result.items.map((i) => i.status)).toEqual(['unknown', 'unknown']);
  expect(result.items.map((i) => i.candidates?.[0].billNo)).toEqual([
    'D1',
    'N20',
  ]);
  expect(
    result.items.every(
      (i) =>
        !canRun(batch.kind, i, 'create') && !canRun(batch.kind, i, 'submit'),
    ),
  ).toBe(true);
  expect(kingdeeApi.viewBill).not.toHaveBeenCalled();
});
it('never attaches the same bill twice even when the server returns the same success', async () => {
  const batch = order();
  vi.mocked(kingdeeApi.saveBill).mockResolvedValue(reply('K1'));
  vi.mocked(kingdeeApi.viewBill).mockResolvedValue(viewed('A'));
  const result = await executeBatch(
    batch,
    'create',
    batch.items.map((i) => i.id),
    true,
  );
  expect(result.items[0].status).toBe('done');
  expect(result.items[1].status).toBe('unknown');
  expect(result.items[1].bills).toHaveLength(0);
  expect(result.items[1].candidates?.[0].billNo).toBe('K1');
});
it('blocks actions on an out-of-date batch before contacting the ERP and rejects conflicting action receipts', async () => {
  const initial = order();
  const id = initial.items[0].id;
  vi.mocked(kingdeeApi.saveBill).mockResolvedValue(reply('K1'));
  vi.mocked(kingdeeApi.viewBill).mockResolvedValue(viewed('A'));
  const result = await executeBatch(initial, 'create', [id], true);
  await expect(executeBatch(initial, 'create', [id])).rejects.toThrow(
    /批次已更新/,
  );
  expect(kingdeeApi.saveBill).toHaveBeenCalledTimes(1);
  const submit = vi.fn(async () => reply('K2'));
  await expect(
    operateBills('submit', result.items[0].bills, {
      submit,
      audit: vi.fn(),
      push: vi.fn(),
    }),
  ).resolves.toMatchObject({ success: false, unknown: true });
});
it('requires an exact supplier, organization when present, and material quantities before reassociation', async () => {
  const batch = order();
  const [first] = batch.items;
  const doc = {
    ...viewed('A').Result.Result,
    F_PRZG_GYS: { FNumber: 'S1' },
    FEntity: [
      {
        F_PRZG_WLBM: { FNumber: 'M1' },
        F_PRZG_SQSL: 10,
      },
    ],
  };
  const mockDoc = (patch: Record<string, unknown>) =>
    vi.mocked(kingdeeApi.viewBill).mockResolvedValueOnce({
      Result: {
        ResponseStatus: { IsSuccess: true },
        Result: { ...doc, ...patch },
      },
    });
  mockDoc({ FApplicationOrgId: { Id: 2 } });
  await expect(viewOriginal(batch, first, 'K1')).rejects.toThrow(/组织/);
  mockDoc({ F_PRZG_GYS: { FNumber: 'S2' } });
  await expect(viewOriginal(batch, first, 'K1')).rejects.toThrow(/供应商/);
  mockDoc({ FEntity: [] });
  await expect(viewOriginal(batch, first, 'K1')).rejects.toThrow(/数量/);
  mockDoc({});
  await expect(viewOriginal(batch, first, 'K1')).resolves.toMatchObject({
    stage: 'created',
    bill: { billNo: 'K1', billId: '1' },
  });
});

it('isolates damaged records without losing readable batches or bypassing duplicate checks', async () => {
  const valid = order();
  const broken = order();
  await persistBatch(null, valid);
  const record = createRecord(batchNamespace());
  broken.items[0].lines[0].qty = -2;
  for (const damaged of [
    '{',
    JSON.stringify(broken),
    JSON.stringify({ ...valid, scope: 'other' }),
    JSON.stringify({ ...valid, items: [] }),
  ]) {
    await record.set(broken.id, damaged);
    const history = readBatchHistory();
    expect(history.error).toContain('仅可查看');
    expect(history.batches.map((b) => b.id)).toEqual([valid.id]);
    await expect(
      executeBatch(valid, 'create', [valid.items[0].id]),
    ).rejects.toThrow('仅可查看');
    expect(record.get(broken.id)).toBe(damaged);
  }
  expect(kingdeeApi.saveBill).not.toHaveBeenCalled();
  await record.remove(broken.id);
  expect(readBatchHistory().error).toBeUndefined();
});

it('按行配对同料同量的仓库与交期，允许调序，拒绝串行和错误表头', async () => {
  const other = row.slice();
  other[4] = 'W2';
  other[7] = '2026-09-30';
  const data = pack(row, other);
  const batch = freezeBatch(data, new Set(data.lines.map((l) => l.id)));
  const checked = (warehouse: string, date: string) => ({
    F_PRZG_WLBM: { Number: 'M1' },
    F_PRZG_SQSL: '10.00',
    F_PRZG_HZ1: { Number: 'H' },
    F_PRZG_SHCK: { Number: warehouse },
    F_PRZG_YJRKRQ: date + 'T00:00:00',
  });
  const view = (patch: Record<string, unknown>) => {
    vi.mocked(kingdeeApi.viewBill).mockResolvedValueOnce({
      Result: {
        ResponseStatus: { IsSuccess: true },
        Result: {
          ...viewed('A').Result.Result,
          F_PRZG_CGY: { Number: 'P1' },
          F_PRZG_GYS: { Number: 'S1' },
          F_PRZG_HZ: { Number: 'H' },
          FEntity: [checked('W2', '2026-09-30'), checked('W1', '2026-09-29')],
          ...patch,
        },
      },
    });
    return viewOriginal(batch, batch.items[0], 'K1');
  };
  await expect(view({})).resolves.toMatchObject({
    materialLines: [
      'M1 × 10 · 仓库 W2 · 2026/09/30',
      'M1 × 10 · 仓库 W1 · 2026/09/29',
    ],
  });
  await expect(
    view({
      FEntity: [checked('W1', '2026-09-30'), checked('W2', '2026-09-29')],
    }),
  ).rejects.toThrow(/仓库、交期/);
  await expect(view({ F_PRZG_CGY: 'P2' })).rejects.toThrow(/采购员/);
  await expect(view({ F_PRZG_HZ: 'Other' })).rejects.toThrow(/货主/);
  await expect(view({ DocumentStatus: 'constructor' })).rejects.toThrow(/状态/);
});
