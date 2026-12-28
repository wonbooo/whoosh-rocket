import { practiceBook } from './practiceExcel';
import * as XLSX from 'xlsx';
import { MAX_FILE_BYTES, MAX_SHEET_ROWS } from './excelLimits';
const MAX_COLS = 160;
export function sheetRange(sheet: XLSX.WorkSheet) {
  if (!sheet?.['!ref']) throw new Error('Excel 为空。');
  const range = XLSX.utils.decode_range(sheet['!fullref'] || sheet['!ref']);
  if (
    range.e.r >= MAX_SHEET_ROWS ||
    range.e.c >= MAX_COLS ||
    (range.e.r + 1) * (range.e.c + 1) > 2000000
  ) {
    throw new Error(
      '工作表过大，请限制在 50,000 行、160 列和 200 万个单元格内。',
    );
  }
  return range;
}
export function readFirstSheet(data: ArrayBuffer | Uint8Array) {
  if (data.byteLength > MAX_FILE_BYTES)
    throw new Error('文件超过 16 MB，请拆分后上传。');
  let workbook: XLSX.WorkBook;
  try {
    workbook = XLSX.read(data, {
      type: 'array',
      cellDates: false,
      cellText: true,
      cellNF: true,
      sheetRows: MAX_SHEET_ROWS + 1,
      sheets: 0,
      cellHTML: false,
    });
  } catch {
    throw new Error('无法读取 Excel。');
  }
  const name = workbook.SheetNames[0];
  const sheet = workbook.Sheets[name];
  sheetRange(sheet);
  return {
    sheet,
    name,
    date1904: !!workbook.Workbook?.WBProps?.date1904,
    sheetCount: workbook.SheetNames.length,
    demo: practiceBook(workbook),
  };
}
