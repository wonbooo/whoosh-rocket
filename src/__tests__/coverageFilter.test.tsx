import { afterEach, beforeEach, it, expect, vi } from 'vitest';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { useKingdeeStore } from '@/store/useKingdeeStore';
import * as office from '@/features/office/book';
import * as logic from '@/features/scenarios/run';
import ScenarioCatalog from '@/features/scenarios/ScenarioCatalog';
import { scenarios } from '@/features/scenarios/registry';

const user = useKingdeeStore.getState();
const enter = () =>
  render(
    <MemoryRouter initialEntries={['/work/scenes?tab=coverage']}>
      <ScenarioCatalog />
    </MemoryRouter>,
  );
const click = (name: string | RegExp) =>
  fireEvent.click(screen.getByRole('button', { name }));
const all = '核对全部表单';
const target = 'biz-purchase-tax';
const spec = logic.businessForms.find((f) =>
  f.scenes.some((s) => s.id === target),
)!;
const stored = () => office.useOffice.getState().book.availability;
const mockCheck = () =>
  vi.spyOn(logic, 'checkForm').mockImplementation(async (form) =>
    form === spec
      ? {
          state: 'sample',
          issues: form.scenes
            .filter((s) => s.id !== target)
            .map((s) => ({ name: s.name, reason: '模拟字段不可读' })),
        }
      : { state: 'unavailable', issues: [] },
  );
beforeEach(async () => {
  localStorage.clear();
  useKingdeeStore.setState({
    generation: user.generation + 1,
    orgId: 12,
    sessionId: 'mock',
    username: 'fake-reader',
    serverUrl: 'https://fixture.invalid',
    acctName: '虚构账套',
  });
  await vi.waitFor(() => expect(office.useOffice.getState().ready).toBe(true));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  useKingdeeStore.setState(user);
  localStorage.clear();
});
it('完整批次只保存一次，缺少字段的场景不可见，重回目录可查看检查时间并恢复全部', async () => {
  const check = mockCheck();
  const update = vi.spyOn(office, 'updateOffice');
  const ui = enter();
  click(all);
  await waitFor(() =>
    expect(stored()).toHaveLength(logic.businessForms.length),
  );
  expect(update).toHaveBeenCalledTimes(1);
  expect(check).toHaveBeenCalledTimes(logic.businessForms.length);
  expect(stored()?.find((s) => s.form === spec.form)).toMatchObject({
    state: 'sample',
    readable: true,
  });
  expect(JSON.stringify(stored())).not.toContain('模拟字段不可读');
  click('浏览场景');
  click(/仅已核对可读/);
  await waitFor(() =>
    expect(ui.container.querySelectorAll('.sc-jump')).toHaveLength(1),
  );
  expect(ui.container.querySelector('.sc-jump')).toHaveTextContent(
    '采购价税一致性',
  );
  ui.unmount();
  office.reloadOffice();
  await vi.waitFor(() => expect(office.useOffice.getState().ready).toBe(true));
  const again = enter();
  expect(screen.getAllByText(/上次 · /).length).toBeGreaterThan(0);
  click('浏览场景');
  expect(again.container.querySelectorAll('.sc-jump')).toHaveLength(1);
  click(/显示全部/);
  await waitFor(() =>
    expect(again.container.querySelectorAll('.sc-jump')).toHaveLength(
      scenarios.length,
    ),
  );
});
it('停止半批不会覆盖已保存的可读状态和时间', async () => {
  const before = {
    form: spec.form,
    readable: true,
    state: 'empty' as const,
    blocked: [],
    when: '2026-12-27T09:45:00Z',
  };
  await office.updateOffice((b) => {
    b.availability = [before];
  });
  const check = mockCheck()
    .mockResolvedValueOnce({ state: 'denied', issues: [] })
    .mockImplementationOnce(
      (_, signal) =>
        new Promise((_, reject) =>
          signal.addEventListener('abort', () => reject(new Error('停止')), {
            once: true,
          }),
        ),
    );
  enter();
  click(all);
  await waitFor(() => expect(check).toHaveBeenCalledTimes(2));
  await act(async () => {
    click('停止核对');
  });
  expect(screen.getByText(/本批结果未保存/)).toBeVisible();
  expect(stored()).toEqual([before]);
});
