import type { Sheet } from './excelLayout';
const prefix = '演练·';
export const practiceNotice = '演练文件 · 禁止用于真实业务';
export function practiceTitle(title: string, demo: boolean) {
  return demo && !title.startsWith(prefix) ? prefix + title : title;
}
export function practiceSheets(sheets: Sheet[], demo: boolean) {
  return demo
    ? sheets.map((sheet) => ({
        ...sheet,
        name: practiceTitle(sheet.name, true),
        practice: true,
      }))
    : sheets;
}
// 演练提示同时写到页签、文件属性和打印页眉，改文件名后仍可识别。
export function practiceBook(book: {
  SheetNames: string[];
  Custprops?: object;
  Props?: { Subject?: string };
}) {
  return (
    book.SheetNames.some((s) => s.startsWith(prefix)) ||
    (book.Custprops as Record<string, unknown> | undefined)?.WhooshPractice ===
      'training-v1' ||
    book.Props?.Subject === practiceNotice
  );
}
