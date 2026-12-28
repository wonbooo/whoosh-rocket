import { vi, it, expect, beforeAll, afterAll } from 'vitest';
import { webcrypto } from 'node:crypto';
import {
  box,
  applyGrid,
  copyGrid,
  orderGrid,
  totals,
  matches,
} from '@/features/procurement/grid';
import { draft, defaults, row, type Field } from '@/features/procurement/model';
import {
  localCodes,
  onlineCodes,
  scanUpdate,
} from '@/features/procurement/scan';
import { rehearsal } from '@/features/supply/demo';
import { inspectDraft } from '@/features/procurement/risk';
import { applyEntryDefaults } from '@/features/procurement/drafts';

beforeAll(() => vi.stubGlobal('crypto', webcrypto));
afterAll(() => vi.unstubAllGlobals());
const keys: Field[] = ['material', 'qty', 'remark'];
const grid = () => {
  const rows = [
    row({ material: '0042', qty: '3.6', remark: 'A,1' }),
    row({ material: 'B', qty: '9', remark: 'A "B"\nC' }),
    row({ material: 'C', qty: '3.12', remark: 'A,1' }),
  ];
  return { rows, list: rows.map((r, i) => ({ r, i })) };
};
it('多列排序后精确筛选，修改仍指向原行，无权扩展到未显示的记录', () => {
  const { rows, list } = grid();
  const view = orderGrid(list, [{ key: 'qty', desc: false }], {
    remark: '=A,1',
  });
  expect(view.map((v) => v.i)).toEqual([2, 0]);
  expect(
    applyGrid(rows, view, keys, [box(0, 1)], 'paste', '13\n15').map(
      (r) => r.qty,
    ),
  ).toEqual(['15', '9', '13']);
  expect(() =>
    applyGrid(rows, view, keys, [box(1, 1)], 'paste', '13\n15'),
  ).toThrow('超出筛选');
  expect(rows[0].qty).toBe('3.6');
});
it('选区数值统计消除重叠，复制与粘贴保留换行、引号、空格与空白尾列', () => {
  const { rows, list } = grid(),
    b = [box(0, 1, 1), box(1, 1, 2)];
  expect(totals(list, keys, b)).toMatchObject({
    cells: 3,
    sum: 15.72,
    min: 3.12,
    max: 9,
  });
  const copied = copyGrid(list, keys, [box(1, 2)]);
  expect(
    applyGrid(rows, list, keys, [box(0, 2)], 'paste', copied)[0].remark,
  ).toBe(rows[1].remark);
  expect(
    applyGrid(rows, list, keys, [box(0, 1)], 'paste', '3\t\r\n')[0].remark,
  ).toBe('');
  expect(
    applyGrid(rows, list, keys, [box(0, 2)], 'paste', '中文 A,B')[0].remark,
  ).toBe('中文 A,B');
});
it('多块填充向下复制，冲突和非整倍数粘贴原子拒绝', () => {
  const { rows, list } = grid();
  expect(
    applyGrid(rows, list, keys, [box(0, 1, 2)], 'down').map((r) => r.qty),
  ).toEqual(['3.6', '3.6', '3.6']);
  expect(
    applyGrid(rows, list, keys, [box(0, 1), box(2, 1)], 'paste', '11').map(
      (r) => r.qty,
    ),
  ).toEqual(['11', '9', '11']);
  expect(() =>
    applyGrid(rows, list, keys, [box(0, 1, 1), box(1, 1, 2)], 'paste', '5\n6'),
  ).toThrow('重叠');
  expect(() =>
    applyGrid(rows, list, keys, [box(0, 1, 2)], 'paste', '5\n6'),
  ).toThrow('选区');
});
it('替换按字面值处理，换物料时清空原定价，超长替换不落地', () => {
  const { rows, list } = grid();
  rows[0].price = '55';
  expect(matches(list, keys, 'A,1', 'remark')).toHaveLength(2);
  expect(
    applyGrid(rows, list, keys, [box(0, 0)], 'replace', '004', '$&')[0],
  ).toMatchObject({ material: '$&2', price: '' });
  expect(() =>
    applyGrid(rows, list, keys, [box(0, 0)], 'replace', '0', 'x'.repeat(200)),
  ).toThrow('256');
});
it('分场景补缺与必填项检查保护价格和解析错误', () => {
  const s = defaults();
  s.entryRules = {
    purchase: {
      defaults: { supplier: 'S', warehouse: 'W', buyer: 'B' },
      required: ['assignee'],
    },
  };
  const t = applyEntryDefaults(
    row({ material: 'A', price: '7', issues: { buyer: '错误' } }),
    'purchase',
    s,
  );
  expect(t).toMatchObject({
    supplier: '',
    warehouse: 'W',
    buyer: '',
    price: '7',
  });
  expect(
    inspectDraft(draft('purchase', [t]), s)
      .byRow.get(t.id)
      ?.some((v) => v.field === 'assignee'),
  ).toBe(true);
});
it('条码精确匹配、组织仓库隔离和多候选；禁用物料不会带入', () => {
  const { stock } = rehearsal('2026-02-01').data;
  const code = '00123000001';
  expect(localCodes(stock, code, '其他组织', '')).toHaveLength(0);
  expect(localCodes(stock, code, '练习组织', '')).toHaveLength(2);
  expect(localCodes(stock, '123', '练习组织', '华东仓')).toHaveLength(0);
  expect(
    onlineCodes([{ code, name: '杯', active: false }], code, '01', ''),
  ).toEqual([]);
});
it('同码同单位累加，新单位、已定价、不同仓库或无效数量不能误并', () => {
  const { stock } = rehearsal('2026-02-01').data;
  const code = '00123000001',
    item = localCodes(stock, code, '练习组织', '华东仓')[0];
  const input = { supplier: 'S', due: '', qty: '0.1' },
    s = defaults();
  const { r } = scanUpdate(draft(), s, item, code, input, true),
    d = draft('purchase', [r]);
  expect(
    scanUpdate(d, s, item, code, { ...input, qty: '0.2' }, true),
  ).toMatchObject({ replace: true, r: { qty: '0.3' } });
  for (const change of [{ unit: '箱' }, { warehouse: '华北仓' }])
    expect(
      scanUpdate(d, s, { ...item, ...change }, code, input, true).replace,
    ).toBe(false);
  r.price = '6';
  expect(scanUpdate(d, s, item, code, input, true).replace).toBe(false);
  expect(() =>
    scanUpdate(d, s, item, code, { ...input, qty: '0' }, true),
  ).toThrow('数量');
});
