import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import DocumentReview from '@/features/scenarios/DocumentReview';
import { sceneById } from '@/features/scenarios/registry';
import { demoRun } from '@/features/scenarios/demo';
import * as files from '@/features/office/files';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('从场景明细核对记录并导出', () => {
  it.each([
    ['purchase-tax', 'po-schedule', '同单核对'],
    ['permit', 'certification', '同档核对'],
  ])('%s 打开 %s 时核对对象及导出文件名一致', async (from, to, label) => {
    const run = demoRun({ id: 'biz-' + from }, '2026-12-19');
    const row = run.rows[0],
      target = sceneById('biz-' + to)!;
    const save = vi.spyOn(files, 'saveSheets').mockResolvedValue(true);
    const user = userEvent.setup();
    render(
      <DocumentReview
        selection={{ run, row }}
        targets={[target]}
        close={vi.fn()}
      />,
    );
    expect(screen.getByRole('heading')).toHaveTextContent(
      label + ' · ' + row.values.bill,
    );
    expect(screen.queryByText('导出核对 Excel')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '查看核对示例' }));
    await user.click(
      await screen.findByRole('button', { name: '导出核对 Excel' }),
    );
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    const [name, [notes, details]] = save.mock.calls[0];
    expect(name).toBe('虚构示例 · ' + label + ' · ' + target.name);
    expect(notes.rows[notes.headerRow! - 1]).toEqual([
      '指标',
      '计量口径',
      '结果',
      '记录',
      '关注',
      '未计入指标',
    ]);
    expect(notes.rows[2][1]).toBe(row.values.bill);
    expect(details.rows.length).toBeGreaterThan(1);
    expect(details.rows.slice(1).every((v) => v[0] === row.values.bill)).toBe(
      true,
    );
  });
});
