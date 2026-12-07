import * as XLSX from 'xlsx';

export interface TemplateSheet {
  rows: unknown[][];
  merges?: XLSX.Range[];
}

export function workbookBytes(sheet: TemplateSheet): ArrayBuffer {
  const worksheet = XLSX.utils.aoa_to_sheet(sheet.rows);
  if (sheet.merges) {
    worksheet['!merges'] = sheet.merges;
  }
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Sheet1');
  const written = XLSX.write(workbook, { type: 'array', bookType: 'xlsx' }) as
    ArrayBuffer | Uint8Array;
  if (written instanceof ArrayBuffer) {
    return written;
  }
  return written.buffer.slice(
    written.byteOffset,
    written.byteOffset + written.byteLength,
  ) as ArrayBuffer;
}

export function downloadWorkbook(filename: string, sheet: TemplateSheet): void {
  const blob = new Blob([workbookBytes(sheet)], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  link.click();
  URL.revokeObjectURL(link.href);
}
