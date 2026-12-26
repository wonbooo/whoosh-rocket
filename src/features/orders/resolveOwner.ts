import type { OrderImport } from './types';

export function resolveOwner(
  data: OrderImport,
  row: number,
  id: string,
  operator: string,
): OrderImport {
  const issue = data.issues.find((i) => i.row === row);
  const choice = issue?.candidates?.find((c) => c.id === id);
  if (!issue?.line || !choice) throw new Error('候选表头已变化');
  return {
    ...data,
    issues: data.issues.filter((i) => i !== issue),
    lines: [
      ...data.lines,
      { ...issue.line, supplier: choice.supplier, purchaser: choice.purchaser },
    ].sort((a, b) => a.sourceRow - b.sourceRow),
    corrections: [
      ...data.corrections,
      {
        row,
        before: issue.reason,
        after: [choice.owner, choice.supplier, choice.purchaser].join(' / '),
        operator,
      },
    ],
  };
}
