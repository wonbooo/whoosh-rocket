import { describe, it, expect } from 'vitest';
import * as xlsx from 'xlsx';
import {
  asGrid,
  reconcile,
  transformText,
  splitGrid,
  mergeGrids,
  renameGrid,
} from '../features/office/workbooks';
import {
  parseQuotes,
  quoteExamples,
  plans,
  quoteColumns,
  quoteFile,
  latestQuote,
} from '../features/office/quotes';
import { inspectOrder, checkedLines } from '../features/orders/preflight';
import { orderTemplate } from '../features/orders/templates';
import type { Line } from '../features/insights/lines';
const samples = { title: '报价', headers: quoteColumns, rows: quoteExamples };
const quotes = parseQuotes([samples]);
function bytes(f: File) {
  return new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = reject;
    reader.readAsArrayBuffer(f);
  });
}
const info = {
  buyer: 'P1',
  warehouse: 'W1',
  owner: 'O1',
  keeper: 'K1',
  date: '2027-02-01',
};
describe('比价选单', () => {
  it('同币别同单位取起订量、税额、每行运费', () => {
    expect(quotes[1]).toMatchObject({ total: 1344.98, qty: 600, minimum: 600 });
    expect(plans(quotes)[0].quotes[0].total).toBe(1230);
    expect(
      plans([
        ...quotes,
        { ...quotes[0], currency: 'USD' },
        { ...quotes[0], unit: '箱' },
      ]),
    ).toHaveLength(4);
  });
  it('同一天的实际价按数量加权，忽略其他规格与单位', () => {
    const q = quotes[0],
      r = {
        item: q.code,
        unit: q.unit,
        currency: q.currency,
        spec: q.spec,
        date: info.date,
        amount: 420,
        qty: 210,
      } as Line;
    expect(
      latestQuote(q, [
        r,
        { ...r, amount: 210 },
        { ...r, amount: 42, unit: '件' },
        { ...r, date: '2026-10-01', amount: 1 },
      ]),
    ).toEqual({ day: info.date, price: 1.5 });
  });
  it.each(['subcontract', 'packaging', 'aftersale'] as const)(
    '%s 多次生成均可用原预检读取且不会保留历史行',
    async (kind) => {
      const original = orderTemplate(kind).rows.length;
      const first = checkedLines(
        inspectOrder(
          kind,
          await bytes(quoteFile([quotes[0], quotes[2]], kind, info)),
        ),
      );
      expect(first.map((r) => r.supplier)).toEqual(['S001', 'S002']);
      const second = checkedLines(
        inspectOrder(kind, await bytes(quoteFile([quotes[1]], kind, info))),
      );
      expect(second).toHaveLength(1);
      expect(second[0]).toMatchObject({
        qty: 600,
        unit: '个',
        warehouse: 'W1',
        supplier: 'S002',
      });
      expect(orderTemplate(kind).rows).toHaveLength(original);
    },
  );
  it('阻止不完整、重复口径与缺税率', () => {
    expect(() => quoteFile(quotes, 'packaging', info)).toThrow('编码');
    expect(() =>
      parseQuotes([{ ...samples, rows: [quoteExamples[1].slice(0, 10)] }]),
    ).toThrow('税率');
    expect(() => parseQuotes([{ ...samples, rows: [['', '']] }])).toThrow(
      '编码',
    );
  });
});
describe('Excel 工具', () => {
  const a = {
    title: 'A',
    headers: ['编码', '月份', '金额', '状态'],
    rows: [
      ['001', '01', 0.1, '已审'],
      ['001', '01', 0.2, '已审'],
      ['002', '02', 42, '已审'],
    ],
  };
  const b = {
    ...a,
    title: 'B',
    headers: ['物料', '月', '应付', '审核'],
    rows: [
      ['001', '01', 0.3, '已审'],
      ['003', '02', 21, '已审'],
    ],
  };
  const pairs = a.headers.map((left, i) => ({
    left,
    right: b.headers[i],
    type: (['key', 'key', 'sum', 'text'] as const)[i],
  }));
  it('处理复合键、汇总、来源行数和文本多重集', () => {
    expect(reconcile(a, b, pairs.slice(0, 3)).rows.map((r) => r[0])).toEqual([
      '行数差异',
      '仅左表',
      '仅右表',
    ]);
    expect(reconcile(a, b, pairs).rows[0].at(-1)).toBe('否');
    expect(
      reconcile(
        a,
        {
          ...b,
          rows: [
            ['001', '01', 0.3, '已审'],
            ['001', '01', 0, '已审'],
          ],
        },
        pairs,
      ).rows[0][0],
    ).toBe('一致');
    expect(() =>
      reconcile(a, { ...b, rows: [['001', '01', '', '已审']] }, pairs),
    ).toThrow('空数值');
    expect(() =>
      reconcile(a, { ...b, rows: [['', '01', 1, '已审']] }, pairs),
    ).toThrow('空匹配键');
  });
  it('映射去重、拆分与文本清理', () => {
    const grid = mergeGrids([a, renameGrid(b, a.headers)], ['编码', '月份']);
    expect(grid.rows).toHaveLength(3);
    expect(splitGrid(grid, '月份').map((s) => s.rows.length)).toEqual([2, 3]);
    expect(transformText(' a，A、B|c  ', '/', true, true, true, false)).toEqual(
      { count: 3, text: 'A/B/C' },
    );
    expect(() => renameGrid(b, ['a', 'a', 'b', 'c'])).toThrow('同名');
  });
  it('保留编码前导零、日期及真正百分比税率', () => {
    const book = xlsx.utils.book_new(),
      ws = xlsx.utils.aoa_to_sheet([
        ['编码', '日期', '税率'],
        [1, 44927, 0.13],
      ]);
    ws.A2.z = '00000';
    ws.B2.z = 'yyyy-mm-dd';
    ws.C2.z = '0%';
    xlsx.utils.book_append_sheet(book, ws, '单据');
    const data = asGrid(
      '导入',
      xlsx.write(book, { bookType: 'xlsx', type: 'array' }),
    );
    expect(data.rows[0]).toEqual(['00001', '2023-01-01', 13]);
  });
});
