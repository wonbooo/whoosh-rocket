import { vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { useTodos } from '@/deskling/ui/panel/useTodos';
import type { TodoSnapshot } from '@/deskling/ui/panel/todo-changes';
const mocks = vi.hoisted(() => ({ invoke: vi.fn(), listen: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: mocks.invoke }));
vi.mock('@tauri-apps/api/event', () => ({ listen: mocks.listen }));
it('only issues changes for touched ids and ignores old write receipts', async () => {
  const a = {
    id: 'a',
    text: '旧项',
    createdAt: 1,
    updatedAt: 1,
    dueAt: null,
    done: false,
    completedAt: null,
    lastRemindedAt: null,
  };
  const b = { ...a, id: 'b', text: '其他窗口' };
  let event!: (payload: { payload: TodoSnapshot }) => void;
  mocks.listen.mockImplementation(async (_, fn) => {
    event = fn;
    return vi.fn();
  });
  mocks.invoke.mockResolvedValueOnce({ revision: 4, todos: [a] });
  const { result } = renderHook(() => useTodos(true));
  await waitFor(() => expect(result.current.items).toHaveLength(1));
  mocks.invoke.mockImplementationOnce(async (_, input) => {
    expect(input.changes).toHaveLength(1);
    expect(input.changes[0].before).toEqual(a);
    const updated = input.changes[0].after;
    event({ payload: { revision: 6, todos: [b, updated] } });
    return { revision: 5, todos: [updated] };
  });
  await act(async () => result.current.toggle('a'));
  expect(result.current.items).toEqual([
    b,
    expect.objectContaining({ done: true }),
  ]);
  act(() => event({ payload: { revision: 3, todos: [] } }));
  expect(result.current.items).toHaveLength(2);
  mocks.invoke
    .mockRejectedValueOnce('冲突')
    .mockResolvedValueOnce({ revision: 7, todos: [b] });
  await act(async () => {
    expect(await result.current.update('a', { text: '修改' }, a)).toBe(false);
  });
  expect(result.current.error).toBe('冲突');
  expect(result.current.items).toEqual([b]);
});
it('protects 200 existing items and refuses long text before calling native storage', async () => {
  const { result } = renderHook(() => useTodos(false));
  await act(async () => {
    expect(await result.current.add('字'.repeat(201), null)).toBe(false);
  });
  await act(async () => {
    for (let i = 0; i < 200; i++) await result.current.add(String(i), null);
  });
  await act(async () => {
    expect(await result.current.add('第201个', null)).toBe(false);
  });
  expect(result.current.items).toHaveLength(200);
  expect(result.current.error).toContain('已满');
});
