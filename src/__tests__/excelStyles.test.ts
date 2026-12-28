import { describe, expect, it } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import * as XLSX from 'xlsx';
import { workbookBytes } from '@/lib/downloadWorkbook';
import { orderTemplate } from '@/features/orders/templates';
import { inspectOrder } from '@/features/orders/preflight';
import { excelBytes } from '@/features/office/files';
import { asGrid } from '@/features/office/workbooks';
import { parseQuotes, quoteTemplate } from '@/features/office/quotes';
import { vendorSheets } from '@/features/management/vendors';
import { matchTemplate } from '@/features/management/matching';
import { costFile } from '@/features/management/costSources';
import { referenceTemplate } from '@/features/management/accuracy';
import { scenarios } from '@/features/scenarios/registry';
import { sourceSheets } from '@/features/operations/workbook';
import { operations, type Operation } from '@/features/operations/catalog';

// SheetJS 读取已有单元格的值和格式。空白模板的整列格式与冻结窗格需直接核对文件。
function inspect(bytes: ArrayBuffer) {
  const files = unzipSync(new Uint8Array(bytes));
  const xml = (path: string) => {
    const doc = new DOMParser().parseFromString(
      strFromU8(files[path]),
      'application/xml',
    );
    expect(doc.querySelector('parsererror')).toBeNull();
    return doc;
  };
  const styles = xml('xl/styles.xml');
  const xfs = styles.querySelector('cellXfs')!.children;
  const saved = XLSX.read(bytes, {
    type: 'array',
    cellNF: true,
    cellStyles: true,
  });
  const sheet = (index = 0) => {
    const doc = xml('xl/worksheets/sheet' + (index + 1) + '.xml');
    const data = saved.Sheets[saved.SheetNames[index]];
    const column = (letter: string) => {
      const n = XLSX.utils.decode_col(letter) + 1;
      const col = doc.querySelector('col[min="' + n + '"]')!;
      const xf = xfs[Number(col.getAttribute('style'))];
      const id = xf.getAttribute('numFmtId');
      return (
        styles
          .querySelector('numFmt[numFmtId="' + id + '"]')
          ?.getAttribute('formatCode') ?? XLSX.SSF.get_table()[Number(id)]
      );
    };
    return { doc, data, column };
  };
  return { sheet, styles, xfs };
}

describe('实际下载的 Excel 模板', () => {
  it.each([
    ['aftersale', 'A', 'B', 'C', 'F', 1],
    ['subcontract', 'B', 'C', 'D', 'G', 1],
    ['packaging', 'D', 'F', 'H', 'I', 2],
  ] as const)(
    '%s 空白区按整列继承格式，示例不进入预检',
    (kind, item, qty, date, last, header) => {
      const bytes = workbookBytes(orderTemplate(kind));
      const { sheet, styles, xfs } = inspect(bytes);
      const { doc, data, column } = sheet();
      expect(data['!ref']).toBe('A1:' + last + header);
      expect(doc.querySelectorAll('row')).toHaveLength(header);
      expect(doc.querySelector('pane')?.getAttribute('state')).toBe('frozen');
      expect(doc.querySelector('pane')?.getAttribute('ySplit')).toBe(
        String(header),
      );
      expect(
        doc
          .querySelector('selection[pane="bottomRight"]')
          ?.getAttribute('activeCell'),
      ).toBe('A' + (header + 1));
      expect(data['!rows']![header - 1].hpt).toBeGreaterThanOrEqual(24);
      expect(column(item)).toBe('@');
      expect(column(date)).toBe('yyyy-mm-dd');
      expect(column(qty)).toBe('#,##0.00####');
      expect(data['!cols']![XLSX.utils.decode_col(item)].wch).toBeGreaterThan(
        18,
      );
      const head = item + header;
      const xf =
        xfs[
          Number(doc.querySelector('c[r="' + head + '"]')!.getAttribute('s'))
        ];
      const font =
        styles.querySelector('fonts')!.children[
          Number(xf.getAttribute('fontId'))
        ];
      expect(font.querySelector('b')).not.toBeNull();
      expect(font.querySelector('color')?.getAttribute('rgb')).toBe('FFFFFFFF');
      expect(xf.querySelector('alignment')?.getAttribute('horizontal')).toBe(
        'center',
      );
      expect(data[head].s.patternType).toBe('solid');
      expect(data[head].s.fgColor.rgb).not.toBe(
        data[last + header].s.fgColor.rgb,
      );
      const guide = sheet(1).data;
      expect(guide[item + (header + 1)].z).toBe('@');
      expect(guide[date + (header + 1)]).toMatchObject({
        t: 'n',
        w: '2027-01-15',
      });
      expect(guide[qty + (header + 1)].v).toBe(10);
      expect(guide['!merges']?.map(XLSX.utils.encode_range)).toContain(
        'B' + (header + 3) + ':' + last + (header + 3),
      );
      if (kind === 'packaging') {
        expect(data['!merges']?.map(XLSX.utils.encode_range)).toEqual([
          'A1:C1',
          'D1:I1',
        ]);
        expect(guide['!merges']?.slice(0, 2)).toEqual(data['!merges']);
      }
      expect(() => inspectOrder(kind, bytes)).toThrow('没有可下单的明细');
    },
  );

  it('报价使用原生百分比，价格、金额、数量、交期互不混用', async () => {
    const [entry, sample] = quoteTemplate();
    const { sheet } = inspect(await excelBytes([entry, sample]));
    const { column } = sheet();
    expect(column('A')).toBe('@');
    expect(column('I')).toBe('#,##0.0000##');
    expect(column('K')).toBe('0.00##%');
    expect(column('L')).toBe('#,##0.00');
    expect(column('N')).toBe('#,##0');
    expect(sheet(1).data.K3).toMatchObject({ v: 0.13, w: '13.00%' });
    const template = sample.rows[2];
    const rows = [
      sample.rows[0],
      ...[13, 7, 0].map((rate) =>
        template.map((v, i) => (i === 10 ? rate : v)),
      ),
    ];
    const grid = asGrid('报价', await excelBytes([{ ...entry, rows }]));
    expect(grid.rows.map((r) => r[10])).toEqual([13, 7, 0]);
    expect(parseQuotes([grid])[0].price).toBeCloseTo(2.1583, 9);
    expect(template[10]).toBe(13);
  });

  it('原生百分比只换算一次，保留历史表格中的税率数值和字面量百分号', async () => {
    const file = await excelBytes([
      {
        name: '税率核对',
        columns: [
          { format: 'tax' },
          { format: 'points' },
          { format: 'general' },
        ],
        rows: [
          ['税率(%)', '税点', '税率'],
          [13, 13, 13],
        ],
      },
    ]);
    expect(asGrid('税率核对', file).rows).toEqual([[13, 13, 13]]);
  });

  it('管理模板为业务日、标识、金额和枚举设置正确的列属性', async () => {
    const [cost] = costFile(),
      [match] = matchTemplate(),
      [vendor, notes] = vendorSheets([]);
    const { sheet } = inspect(await excelBytes([cost, match, vendor, notes]));
    expect(sheet().column('Q')).toBe('0.00##%');
    expect(sheet().column('R')).toBe('@');
    expect(sheet().column('S')).toBe('#,##0.00');
    expect(sheet(1).column('V')).toBe('yyyy-mm-dd');
    expect(sheet(1).column('W')).toBe('@');
    expect(
      sheet(1).doc.querySelector('dataValidation[sqref^="B2:"] formula1')
        ?.textContent,
    ).toContain('采购订单');
    expect(
      sheet(2).doc.querySelector('dataValidation[sqref^="D2:"] formula1')
        ?.textContent,
    ).toContain('资质更新');
    expect(sheet(2).column('Q')).toBe('#,##0');
    expect(sheet(3).doc.querySelector('autoFilter')).toBeNull();
    expect(sheet(3).doc.querySelector('pane')).toBeNull();
  });

  it('业务工作簿和补充表按字段定义格式化，核对基准日单独设置', async () => {
    const { sheet } = inspect(await excelBytes(sourceSheets('replenishment')));
    expect(sheet().data.B2.z).toBe('yyyy-mm-dd');
    expect(sheet().data.B3.z).not.toBe('yyyy-mm-dd');
    expect(sheet(1).column('B')).toBe('@');
    expect(sheet(1).column('C')).toBe('yyyy-mm-dd');
    expect(sheet(1).column('H')).toBe('#,##0.00####');
    expect(sheet(2).column('D')).toBe('#,##0');
    expect(sheet(3).column('Q')).toBe('#,##0.0000##');
    for (const op of Object.keys(operations) as Operation[]) {
      for (const supplemental of [false, true]) {
        for (const input of sourceSheets(op, undefined, supplemental).slice(
          1,
        )) {
          expect(input.columns).toHaveLength(input.rows[0].length);
          expect(
            input.columns!.every((x) => x.format && x.format !== 'general'),
          ).toBe(true);
        }
      }
    }
    for (const scene of scenarios) {
      const [standard] = referenceTemplate(scene);
      expect(standard.columns, scene.name).toHaveLength(
        standard.rows[0].length,
      );
      expect(standard.columns![0].format).toBe('text');
      expect(
        standard.columns![standard.rows[0].indexOf('单号或编码')].format,
      ).toBe('text');
    }
  });

  it('多块写入保留文本、特殊字符、前导零、日期、空与零，公式外观的字符串仍是文本', async () => {
    const id = '000123456789012345678';
    const text = '=SUM(A1:A2) & <标签> "测试"\n _x000D_ 🍵';
    const body = Array.from({ length: 1200 }, (_, i) => [
      id,
      i,
      '2028-02-29',
      text,
      null,
      i === 0,
    ]);
    const { data } = inspect(
      await excelBytes([
        {
          name: '动态明细',
          headerRow: 2,
          rows: [
            ['说明'],
            ['单号', '数量', '日期', '备注', '留空', '选中'],
            ...body,
          ],
        },
      ]),
    ).sheet();
    expect(data['!autofilter']?.ref).toBe('A2:F1202');
    expect(data.B3.v).toBe(0);
    expect(data.F3.v).toBe(true);
    for (const row of [3, 603, 1202]) {
      expect(data['A' + row].v).toBe(id);
      expect(data['B' + row].v).toBe(row - 3);
      expect(data['C' + row].w).toBe('2028-02-29');
      expect(data['D' + row]).toMatchObject({ t: 's', v: text });
      expect(data['D' + row].f).toBeUndefined();
      expect(data['E' + row]).toBeUndefined();
    }
  });
});
