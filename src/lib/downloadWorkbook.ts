import { saveFile } from './saveFile';
import type { Sheet } from './excelLayout';
import { styledWorkbook } from './styledWorkbook';

export interface TemplateSheet extends Omit<Sheet, 'name' | 'role'> {
  examples?: Sheet['rows'];
  exampleNotes?: number;
}

export function workbookBytes(sheet: TemplateSheet): ArrayBuffer {
  const { examples, exampleNotes, ...table } = sheet;
  const headerRow = table.headerRow ?? (table.merges?.length ? 2 : 1);
  const sheets: Sheet[] = [
    {
      ...table,
      name: 'Sheet1',
      headerRow,
      role: examples ? 'input' : undefined,
    },
  ];
  if (examples) {
    sheets.push({
      ...table,
      name: '填写示例（不导入）',
      role: 'example',
      headerRow,
      rows: examples,
      footerRows: exampleNotes,
    });
  }
  return styledWorkbook(sheets);
}

export function downloadWorkbook(filename: string, sheet: TemplateSheet) {
  const blob = new Blob([workbookBytes(sheet)], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  return saveFile(filename, blob);
}
