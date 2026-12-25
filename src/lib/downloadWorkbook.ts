import * as XLSX from 'xlsx';

export interface TemplateSheet {
  rows: unknown[][];
  merges?: XLSX.Range[];
  examples?: unknown[][];
}

export function workbookBytes(sheet: TemplateSheet): ArrayBuffer {
  const worksheet = XLSX.utils.aoa_to_sheet(sheet.rows);
  if (sheet.merges) {
    worksheet['!merges'] = sheet.merges;
  }
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Sheet1');
  if (sheet.examples) {
    const guide = XLSX.utils.aoa_to_sheet(sheet.examples);
    guide['!cols'] = Array.from({ length: 10 }, () => ({ wch: 18 }));
    XLSX.utils.book_append_sheet(workbook, guide, '填写示例（不导入）');
  }
  worksheet['!cols'] = Array.from(
    { length: sheet.rows[0]?.length || 1 },
    () => ({ wch: 18 }),
  );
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
