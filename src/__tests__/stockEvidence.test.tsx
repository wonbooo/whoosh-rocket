import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { prepareResult } from '@/features/insights/read';
import { sampleData } from '@/features/insights/sample';
import { stockEvidence, stockSheet } from '@/features/insights/inventory';
import { inventoryValues } from '@/features/insights/controls';
import { StockEvidence } from '@/features/insights/StockEvidence';
import type { Line } from '@/features/insights/lines';
import * as files from '@/features/office/files';

const day = '2024-04-09';
const sample: Line = {
  id: 'a',
  fid: 'INV-1',
  entry: 'e1',
  org: '1',
  bill: 'INV-1',
  date: day,
  owner: 'S',
  warehouse: 'W',
  unit: '件',
  item: 'M',
  stockState: '正常',
  qty: 10,
  reserved: 3,
  available: 7,
};

afterEach(() => vi.restoreAllMocks());

describe('库存来源逐行核对', () => {
  it('相反的差额不能相抵，合计不冒用第一条内码，缺少分组时不呈现部分结果', () => {
    const { rows, stockSources } = prepareResult('stock', [
      { ...sample, available: 4 },
      { ...sample, id: 'b', fid: 'INV-2', available: 10, stockState: '待检' },
      { ...sample, id: 'c', fid: 'INV-3', owner: '另一个货主' },
      { ...sample, id: 'd', fid: 'INV-4', org: '另一个组织' },
    ]);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toMatchObject({
      status: '可用量待核对',
      fid: '',
      entry: '',
      qty: 20,
      reserved: 6,
      available: 14,
    });
    const report = stockEvidence([rows[0]], stockSources!)!;
    expect(report.issues).toBe(2);
    expect(report.lines.map((l) => l.delta)).toEqual([3, -3]);
    expect(report.states).toEqual([
      { name: '正常', total: 1, issues: 1 },
      { name: '待检', total: 1, issues: 1 },
    ]);
    const out = JSON.stringify(stockSheet(report.lines));
    expect(out).toContain('INV-1');
    expect(out).toContain('INV-2');
    expect(out).not.toContain('INV-3');
    expect(out).not.toContain('INV-4');
    expect(
      stockEvidence(rows, new Map([[rows[0].id, [sample]]])),
    ).toBeUndefined();
    expect(JSON.stringify({ rows: [rows[0]], stockSources })).not.toContain(
      'INV-1',
    );
  });
  it('源值缺失不填零，正负差额和浮点误差遵循同一判断', () => {
    expect(inventoryValues({ ...sample, available: undefined })).toEqual({
      book: 7,
      delta: undefined,
      issue: '缺少库存核对字段',
    });
    expect(
      inventoryValues({ ...sample, reserved: undefined }).book,
    ).toBeUndefined();
    expect(
      inventoryValues({ ...sample, qty: 0.3, reserved: 0.1, available: 0.2 })
        .issue,
    ).toBe('');
    expect(
      inventoryValues({ ...sample, available: 7.00000011 }).issue,
    ).toBeTruthy();
  });
  it('筛选库存状态、差异和标识后只导出命中的行并支持返回分组', async () => {
    const { rows, stockSources } = sampleData('stock', day);
    const save = vi.spyOn(files, 'saveSheets').mockResolvedValue(true);
    const back = vi.fn();
    render(<StockEvidence groups={rows} sources={stockSources!} back={back} />);
    expect(screen.getByText('当前 18 行 · 待核对 1 行')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /只看待核对/ }));
    fireEvent.change(screen.getByLabelText('筛选库存状态'), {
      target: { value: '正常' },
    });
    const download = screen.getByRole('button', { name: '导出当前来源 Excel' });
    expect((download as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('筛选库存状态'), {
      target: { value: '待检' },
    });
    expect(screen.getByText('+18')).toBeTruthy();
    fireEvent.change(screen.getByRole('searchbox'), {
      target: { value: 'st-186' },
    });
    expect(screen.getByText('当前 1 行 · 待核对 1 行')).toBeTruthy();
    await act(async () => {
      fireEvent.click(download);
    });
    expect(save).toHaveBeenCalledTimes(1);
    const sheet = save.mock.calls[0][1][0];
    expect(sheet.rows).toHaveLength(2);
    expect(sheet.rows[1]).toContain('ST-186');
    expect(sheet.rows[1][6]).toBe(18);
    fireEvent.click(screen.getByText('返回库存分组'));
    expect(back).toHaveBeenCalledOnce();
  });
  it('虚构示例没有来源文件导出，缺组时提示刷新', () => {
    const { rows } = sampleData('stock', day);
    render(
      <StockEvidence groups={rows} sources={new Map()} demo back={vi.fn()} />,
    );
    expect(screen.queryByText('导出当前来源 Excel')).toBeNull();
    expect(screen.getByText(/未找到该组完整的库存来源/)).toBeTruthy();
  });
});
