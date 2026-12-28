import { it, expect } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import { practiceNotice, practiceSheets } from '@/lib/practiceExcel';
import { excelBytes } from '@/features/office/files';
import { asGrid } from '@/features/office/workbooks';
import { inspectOrder } from '@/features/orders/preflight';
import { parseBook } from '@/features/procurement/workbook';
import { template } from '@/features/supply/templates';
import { keys, columns } from '@/features/supply/catalog';
import { importRows, sheet } from '@/features/supply/records';
import { rehearsal } from '@/features/supply/demo';
const day = '2026-12-28';
it('演练工作簿有独立页签和打印标志，改名后可在演练回填，不能导入正式资料或下单', async () => {
  const b = rehearsal(day);
  const sheets = practiceSheets([sheet('quotes', b.data.quotes)], true);
  const bytes = await excelBytes(sheets);
  const parts = unzipSync(new Uint8Array(bytes));
  expect(strFromU8(parts['xl/worksheets/sheet1.xml'])).toContain(
    practiceNotice,
  );
  expect(strFromU8(parts['docProps/custom.xml'])).toContain('WhooshPractice');
  const grid = asGrid('供应商报价.xlsx', bytes);
  expect(grid.demo).toBe(true);
  expect(() => importRows('quotes', grid, '模拟采购员')).toThrow('演练');
  expect(
    importRows('quotes', grid, '模拟采购员', true).every(
      (r) => r.approved === '待核',
    ),
  ).toBe(true);
  expect(() => parseBook(bytes, '正式单据.xlsx')).toThrow('演练');
  expect(() => inspectOrder('packaging', bytes)).toThrow('演练');
});
it.each(keys)('业务资料模板包含完整、唯一的表头和列格式 · %s', async (key) => {
  const [form, guide] = template(key);
  expect(guide.rows.slice(4).map((r) => r[0])).toEqual(form.rows[0]);
  const fields = columns(key);
  expect(form.rows[0].length).toBeGreaterThan(1);
  expect(new Set(form.rows[0]).size).toBe(fields.length);
  expect(form.columns?.every((v) => !!v.format)).toBe(true);
  const data = await excelBytes([form, guide]);
  const xml = strFromU8(
    unzipSync(new Uint8Array(data))['xl/worksheets/sheet1.xml'],
  );
  expect(xml).toContain('state="frozen"');
  expect(xml).not.toContain('autoFilter');
  form.rows.push(form.rows[0].map(() => null));
  const withData = await excelBytes([form]);
  expect(
    strFromU8(unzipSync(new Uint8Array(withData))['xl/worksheets/sheet1.xml']),
  ).toContain('<autoFilter');
  if (fields.some((v) => v.choices)) expect(xml).toContain('dataValidation');
});
it('库存资料保留前导零、日期、可用数量和经核对的耗用起始日', async () => {
  const list = rehearsal(day).data.stock;
  const bytes = await excelBytes([sheet('stock', list)]);
  const grid = asGrid('库存.xlsx', bytes);
  expect(importRows('stock', grid, '试验')[0]).toMatchObject({
    date: day,
    barcode: '00123000001',
    qty: 48,
    free: 40,
    since: list[0].since,
  });
});
