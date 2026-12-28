import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { it, expect, afterEach } from 'vitest';
import SupplyPage from '@/features/supply/SupplyPage';
import {
  supplyLoad,
  supplySave,
  supplySnapshot,
  getSupplySnapshot,
} from '@/features/supply/store';
import { useKingdeeStore } from '@/store/useKingdeeStore';
import { pendingWork } from '@/lib/usePendingWork';
afterEach(cleanup);
it('资料未确认时锁定资料表和演练开关，取消后恢复；旧视图不能把修改写到演练或正式资料', async () => {
  useKingdeeStore.getState().clearSession();
  const orig = await supplyLoad(true);
  render(
    <MemoryRouter>
      <SupplyPage id="data" />
    </MemoryRouter>,
  );
  const btn = (name: string) => screen.getByRole('button', { name });
  const select = screen.getByRole('combobox', { name: '业务资料' });
  fireEvent.click(btn('新增记录'));
  expect(select).toBeDisabled();
  expect(btn('进入演练')).toBeDisabled();
  expect(pendingWork()).toContain('业务资料');
  fireEvent.click(btn('取消'));
  expect(select).toBeEnabled();
  expect(pendingWork()).not.toContain('业务资料');
  fireEvent.click(btn('进入演练'));
  expect(getSupplySnapshot().demo).toBe(true);
  expect(getSupplySnapshot().book.data.stock).toHaveLength(3);
  const trial = getSupplySnapshot().book;
  await expect(supplySave(orig, () => {}, '旧资料')).rejects.toThrow(
    /资料已经变化/,
  );
  fireEvent.click(btn('新增记录'));
  expect(btn('重置演练')).toBeDisabled();
  expect(btn('退出演练')).toBeDisabled();
  fireEvent.click(btn('取消'));
  fireEvent.click(btn('退出演练'));
  await expect(supplySave(trial, () => {}, '演练')).rejects.toThrow(
    /资料已经变化/,
  );
  expect(supplySnapshot().value).toBe(orig);
  expect(getSupplySnapshot().book.data.stock).toHaveLength(0);
});
