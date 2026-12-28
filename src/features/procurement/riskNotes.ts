import { fields, type Draft } from './model';
import type { Issue } from './risk';

// 同一类确认项压缩为草稿行号区间。不得截掉超出首屏或摘要上限的行。
export function riskNotes(d: Draft, issues: Issue[]) {
  const positions = new Map(d.rows.map((v, i) => [v.id, i + 1]));
  const groups = new Map<string, Set<number>>();
  for (const v of issues) {
    const field = v.field === '单据' ? v.field : fields[v.field];
    const label = field + ' · ' + v.message;
    const rows = groups.get(label) ?? new Set<number>();
    const n = positions.get(v.row);
    if (n) rows.add(n);
    groups.set(label, rows);
  }
  const result: string[] = [];
  for (const [label, numbers] of groups) {
    if (!numbers.size) {
      result.push(label);
      continue;
    }
    const rows = [...numbers].sort((a, b) => a - b);
    const ranges: string[] = [];
    for (let i = 0; i < rows.length; i++) {
      const from = rows[i];
      while (rows[i + 1] === rows[i] + 1) i++;
      ranges.push(from === rows[i] ? String(from) : from + '–' + rows[i]);
    }
    let buffer = '';
    for (const part of ranges) {
      if (buffer.length + part.length + label.length > 980 && buffer) {
        result.push('第 ' + buffer + ' 行 · ' + label);
        buffer = '';
      }
      buffer += (buffer ? '、' : '') + part;
    }
    result.push('第 ' + buffer + ' 行 · ' + label);
  }
  return result;
}
