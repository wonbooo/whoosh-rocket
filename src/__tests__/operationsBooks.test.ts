import { it, expect, describe } from 'vitest';
import * as X from 'xlsx';
import { operations, type Operation } from '../features/operations/catalog';
import { demoBook } from '../features/operations/demo';
import {
  createBook,
  selectedTables,
  type Row,
} from '../features/operations/model';
import {
  normalizeRow,
  parseBook,
  sourceSheets,
  tableSheet,
  validateTable,
} from '../features/operations/workbook';
import { excelBytes } from '../features/office/files';
import { supplement } from '../features/operations/live';
const day = '2026-12-26';
const data = () => demoBook('warehouse', day);
describe('八种业务表往返', () => {
  it.each(Object.keys(operations) as Operation[])(
    '%s 的全部工作表原样读回并保留演练标记',
    async (op) => {
      const original = demoBook(op, day),
        sheets = sourceSheets(op, original);
      const result = await parseBook(
        await excelBytes(sheets),
        op,
        '2027-02-02',
      );
      expect(result.source).toBe('示例');
      expect(result.day).toEqual(day);
      for (const k of selectedTables(op))
        expect(result.tables[k]).toEqual(original.tables[k] ?? []);
    },
  );
  it('不接受不同组织、重复行和跨日库存', async () => {
    const first = data().tables.stock![0];
    const two = async (delta: Partial<Row>) =>
      parseBook(
        await excelBytes([
          tableSheet('stock', [first, { ...first, fid: 'other', ...delta }]),
        ]),
        'availability',
        day,
      );
    await expect(two({ org: '2' })).rejects.toThrow('多个组织');
    await expect(two({ fid: first.fid })).rejects.toThrow('重复');
    await expect(two({ date: '2026-12-24' })).rejects.toThrow('快照日期不一致');
    await expect(two({ qty: -1 })).resolves.toMatchObject({ source: '工作簿' });
  });
  it('阻断有缓存的公式值、超大工作表和失去精度的编码', async () => {
    const bytes = (fn: (sheet: X.WorkSheet) => void) => {
      const book = X.utils.book_new();
      const s = X.utils.aoa_to_sheet(
        tableSheet('stock', [data().tables.stock![0]]).rows,
      );
      fn(s);
      X.utils.book_append_sheet(book, s, '即时库存');
      return X.write(book, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
    };
    await expect(
      parseBook(
        bytes((s) => {
          s.H2.f = '5+4';
        }),
        'warehouse',
        day,
      ),
    ).rejects.toThrow(/公式/);
    await expect(
      parseBook(
        bytes((s) => {
          s['!ref'] = 'A1:FF2';
        }),
        'warehouse',
        day,
      ),
    ).rejects.toThrow(/过大/);
    await expect(
      parseBook(
        bytes((s) => {
          s.B2 = { v: 9007199254740996, t: 'n' };
        }),
        'warehouse',
        day,
      ),
    ).rejects.toThrow(/文本/);
    await expect(
      parseBook(new ArrayBuffer(16 * 1024 * 1024 + 1), 'warehouse', day),
    ).rejects.toThrow(/16 MB/);
  });
  it('无价格表仍可按检验表核实供应商，错误合格量不能产生结论', async () => {
    const r = demoBook('supplierRisk', day).tables.inspections![0];
    const good = await parseBook(
      await excelBytes([tableSheet('inspections', [r])]),
      'supplierRisk',
      day,
    );
    expect(good.tables.orders).toBeUndefined();
    expect(good.tables.inspections).toHaveLength(1);
    expect(() => normalizeRow('inspections', { ...r, bad: 199 })).toThrow(
      /检验/,
    );
  });
  it('验证日期、必填列、有效价、内码和货位', () => {
    const d = data();
    const p = d.tables.policy![0],
      l = d.tables.locations![0];
    expect(() => normalizeRow('locations', { ...l, level: 1.5 })).toThrow(
      /整数/,
    );
    expect(() => normalizeRow('locations', { ...l, frozen: -10 })).toThrow(
      /负/,
    );
    expect(() => normalizeRow('policy', { ...p, date: '2026-02-29' })).toThrow(
      /日期/,
    );
    expect(() => normalizeRow('policy', { ...p, currency: '' })).toThrow(
      /币别/,
    );
    expect(() =>
      normalizeRow('moves', { ...d.tables.moves![0], kind: '不明领用' }),
    ).toThrow(/流水类型/);
    expect(() =>
      normalizeRow('payables', {
        ...demoBook('procurement', day).tables.payables![0],
        parentEntry: undefined,
      }),
    ).toThrow(/来源分录/);
    expect(() => validateTable('locations', [l, { ...l, level: 11 }])).toThrow(
      /重复/,
    );
    expect(() =>
      normalizeRow('offers', {
        ...demoBook('deviations', day).tables.offers![0],
        price: 0,
      }),
    ).toThrow(/大于零/);
  });
  it('补充表与在线结果必须同组织同基准日，禁止混入示例和覆盖来源', async () => {
    const d = data(),
      live = createBook(day, '金蝶');
    live.tables.stock = d.tables.stock;
    await expect(
      parseBook(
        await excelBytes(sourceSheets('warehouse', d)),
        'warehouse',
        day,
        true,
      ),
    ).rejects.toThrow(/虚构示例/);
    expect(() => supplement(live, d, 'warehouse')).toThrow(/示例/);
    const extra = createBook(day, '工作簿');
    extra.tables.policy = d.tables.policy;
    extra.tables.incoming = [];
    const next = supplement(live, extra, 'warehouse');
    expect(next.supplemental).toEqual(['policy', 'incoming']);
    expect(live.tables.policy).toBeUndefined();
    expect(() =>
      supplement(live, { ...extra, day: '2026-12-01' }, 'warehouse'),
    ).toThrow(/基准日/);
    expect(() =>
      supplement(
        live,
        {
          ...extra,
          tables: { policy: [{ ...extra.tables.policy![0], org: '222' }] },
        },
        'warehouse',
      ),
    ).toThrow(/组织不符/);
    live.tables.policy = extra.tables.policy;
    expect(() => supplement(live, extra, 'warehouse')).toThrow(/覆盖/);
  });
});
