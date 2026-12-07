import * as XLSX from 'xlsx';
import { AFTERSALE_COLUMNS } from '@/features/aftersale/parseExcel';
import { SUBCONTRACT_COLUMNS } from '@/features/subcontract/parseExcel';
import { parsePackagingWorkbook } from '@/features/packaging/parseExcel';
import { workbookBytes } from '@/lib/downloadWorkbook';

function headersOf(bytes: ArrayBuffer, row: number): string[] {
  const workbook = XLSX.read(new Uint8Array(bytes), { type: 'array' });
  const sheet = workbook.Sheets[workbook.SheetNames[0] ?? ''];
  const range = XLSX.utils.decode_range(sheet?.['!ref'] ?? 'A1');
  const headers: string[] = [];
  for (let column = range.s.c; column <= range.e.c; column += 1) {
    const cell = sheet?.[XLSX.utils.encode_cell({ r: row, c: column })] as
      { v?: unknown } | undefined;
    headers.push(String(cell?.v ?? ''));
  }
  return headers;
}

describe('order templates', () => {
  it('builds the subcontract template from the columns the parser reads', () => {
    const bytes = workbookBytes({
      rows: [Object.values(SUBCONTRACT_COLUMNS)],
    });
    expect(headersOf(bytes, 0)).toEqual([
      '物料名称',
      '物料编码',
      '数量',
      '计划完工时间',
      '供应商',
      '采购员',
      '仓库',
    ]);
  });

  it('builds the aftersale template from the columns the parser reads', () => {
    const bytes = workbookBytes({ rows: [Object.values(AFTERSALE_COLUMNS)] });
    expect(headersOf(bytes, 0)).toEqual([
      '物料编码',
      '申请数量',
      '到货日期',
      '建议供应商',
      '采购员',
      '仓库',
    ]);
  });

  it('builds the packaging template with the two header rows and merged groups', () => {
    const bytes = workbookBytes({
      rows: [
        ['基础信息', '', '', '明细信息', '', '', '', '', ''],
        [
          '供应商',
          '采购员',
          '货主',
          '物料编码',
          '收货仓库',
          '申请数量',
          '货主',
          '预计入库时间',
          '保管者',
        ],
        ['CP1', 'buyer', 'CP1', 'M-1', 'CK1', 1, 'CP1', '2026/09/29', 'keeper'],
      ],
      merges: [
        { s: { r: 0, c: 0 }, e: { r: 0, c: 2 } },
        { s: { r: 0, c: 3 }, e: { r: 0, c: 8 } },
      ],
    });
    expect(headersOf(bytes, 0)[0]).toBe('基础信息');
    expect(headersOf(bytes, 0)[3]).toBe('明细信息');
    const groups = parsePackagingWorkbook(bytes);
    expect(groups).toHaveLength(1);
    expect(groups[0]?.details[0]?.materialNumber).toBe('M-1');
  });
});
