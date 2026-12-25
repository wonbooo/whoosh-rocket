import type { Todo } from '../../types';
export type TodoSnapshot = { revision: number; todos: Todo[] };
export type TodoChange = { before: Todo | null; after: Todo | null };
export const TODO_MAX = 200;
export const TODO_TEXT_MAX = 200;
export function changesFor(before: Todo[], after: Todo[]): TodoChange[] {
  const original = new Map(before.map((t) => [t.id, t]));
  const next = new Map(after.map((t) => [t.id, t]));
  const changes: TodoChange[] = [];
  for (const item of before) {
    const updated = next.get(item.id);
    if (updated !== item)
      changes.push({ before: item, after: updated ?? null });
  }
  for (const item of after) {
    if (!original.has(item.id)) changes.push({ before: null, after: item });
  }
  return changes;
}
