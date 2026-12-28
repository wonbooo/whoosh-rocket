import { it, expect, describe } from 'vitest';
import * as XLSX from 'xlsx';
import { styledWorkbook as workbookBytes } from '@/lib/styledWorkbook';
import { draftSheets, orderSheets } from '@/features/procurement/export';
import { draft, defaults, sceneKeys, row } from '@/features/procurement/model';
import { parseBook } from '@/features/procurement/workbook';
import { pasteBlock, pasteRows } from '@/features/procurement/text';
import { inspectDraft } from '@/features/procurement/risk';
import { change } from '@/features/procurement/drafts';
const v = row({
  material: '000042',
  unit: '01',
  supplier: '030',
  buyer: '0033',
  qty: '0.25',
  due: '2027-02-01',
  price: '4.29',
  tax: '13',
  currency: 'CNY',
  priceNote: '测试',
  warehouse: '0005',
});
const day = '2026-12-27';
describe('下单中心 Excel 适配', () => {
  it.each(sceneKeys)('%s 表头、列格式、示例隔离与业务回填', (scene) => {
    const template = orderSheets(scene, day);
    expect(template[0].columns?.[0]).toMatchObject({
      format: 'text',
      required: true,
    });
    expect(template[0].columns?.[1]?.format).toBe('quantity');
    const d = change(draft(scene), { rows: [v] }, '测试经办人', '添加');
    const sheets = draftSheets(d, inspectDraft(d, defaults(), { day }));
    const file = workbookBytes([...sheets, ...template.slice(1)]);
    const importable = parseBook(file, 'test.xlsx').filter((s) => s.selected);
    expect(importable).toHaveLength(1);
    expect(importable[0].rows[0]).toMatchObject({
      material: '000042',
      unit: '01',
      qty: '0.25',
      due: '2027-02-01',
      warehouse: '0005',
      issues: {},
    });
    if (scene === 'purchase')
      expect(importable[0].rows[0]).toMatchObject({
        price: '4.29',
        tax: '13',
        buyer: '0033',
        currency: 'CNY',
      });
  });
  it('多表、空白、隐藏、错误与未计算公式不会混入已核验行', () => {
    const b = XLSX.utils.book_new();
    for (const title of ['说明', '空表', '表一', '隐藏', '表二']) {
      const sheet = XLSX.utils.aoa_to_sheet([
        ['物料编码', '申请数量', '计划完工时间', '供应商', '单位'],
        ['A', 5, 45100, 'S', 'U'],
      ]);
      if (title === '表一') sheet.B2.f = '2+3';
      if (title === '表二') sheet.B2 = { t: 'e', v: 7 };
      XLSX.utils.book_append_sheet(b, title === '空表' ? {} : sheet, title);
    }
    XLSX.utils.book_set_sheet_visibility(b, 3, 1);
    const data = parseBook(
      XLSX.write(b, { type: 'array', bookType: 'xlsx' }),
      'a.xlsx',
    );
    expect(data.filter((s) => s.selected).map((v) => v.name)).toEqual(['表一']);
    expect(data.find((s) => s.name === '隐藏')?.rows).toHaveLength(0);
    expect(data.filter((s) => s.rows.length)).toHaveLength(2);
    expect(data[2].rows[0].issues.qty).toContain('公式');
    expect(data[4].rows[0].issues.qty).toContain('错误');
  });
  it('包材基础信息可自动匹配唯一表头，歧义行保留等待人工确认', () => {
    const data = parseBook(
      workbookBytes([
        {
          name: '包材',
          rows: [
            ['基础信息'],
            ['供应商', '采购员', '货主', '物料编码', '申请数量', '货主'],
            ['S', 'B', 'H', 'A', 1, 'H'],
            ['Q', 'B', 'H', 'B', 1, 'H'],
            ['', '', '', 'C', 2, 'H'],
            ['S', 'B', 'H2', 'D', 1, 'H2'],
            ['', '', '', 'E', 2, 'H2'],
          ],
        },
      ]),
      'x.xlsx',
    )[0];
    expect(data.rows[2].issues.supplier).toContain('多组');
    expect(data.rows[4].supplier).toBe('S');
  });
  it('表格粘贴支持报价、引号、多行单元格与从单元格开始覆盖', () => {
    const rows = pasteRows(
      '物料编码\t数量\t供应商\t税率\t未税单价\t备注\n0001\t3\t0002\t13%\t1.20\t"a\nb"',
      'purchase',
    );
    expect(rows[0]).toMatchObject({
      material: '0001',
      qty: '3',
      supplier: '0002',
      tax: '13',
      price: '1.20',
      basis: '未税',
      remark: 'a\nb',
    });
    expect(
      pasteBlock(rows, 0, ['qty', 'unit'], '10\tEA\n6\tKG').map((r) => r.qty),
    ).toEqual(['10', '6']);
    expect(pasteRows('A 3 EA 2027-02-01 S W', 'request')[0].supplier).toBe('S');
    expect(() => pasteRows('物料编码,数量,数量\nA,2,2', 'purchase')).toThrow(
      '重复',
    );
  });
});
