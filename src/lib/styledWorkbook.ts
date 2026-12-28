import { strFromU8, strToU8, unzipSync, Zip, ZipDeflate } from 'fflate';
import { practiceNotice } from './practiceExcel';
import * as XLSX from 'xlsx';
import {
  layoutOf,
  textWidth,
  type Cell,
  type Layout,
  type Sheet,
} from './excelLayout';
import { MAX_SHEET_ROWS } from './excelLimits';
import { colors, excelFont, styles, styleSheet, xmlText } from './excelStyles';

const { encode_col } = XLSX.utils;

// 只转换完整的业务日，避免本地时区和 Excel 虚构的 1900-02-29 导致偏移。
function dateNumber(value: string) {
  const parts = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(value);
  if (!parts) return;
  const [, year, month, day] = parts.map(Number);
  const time = Date.UTC(year, month - 1, day);
  const date = new Date(time);
  if (
    year < 1900 ||
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() + 1 !== month ||
    date.getUTCDate() !== day
  )
    return;
  return (
    (time - Date.UTC(1899, 11, 31)) / 86400000 +
    (time >= Date.UTC(1900, 2, 1) ? 1 : 0)
  );
}

function prepare(sheet: Sheet) {
  if (sheet.rows.length > 1048576) throw new Error('结果过大，请按月拆分导出');
  const size = sheet.rows.reduce((n, row) => Math.max(n, row.length), 0);
  if (size > 16384) throw new Error('列数超过 Excel 上限，请拆分导出');
  const layout = layoutOf(sheet, size);
  const ws: XLSX.WorkSheet = {};
  if (size) {
    const { columns, header, end, filter } = layout;
    const last = encode_col(size - 1);
    // 只让 SheetJS 生成工作簿结构。明细分块写入 ZIP，不构造百万个 CellObject。
    ws['!ref'] = 'A1:' + last + sheet.rows.length;
    ws['!data'] = Array(sheet.rows.length).fill([]);
    ws['!cols'] = columns.map(({ width }) => ({ wch: width }));
    if (filter) ws['!autofilter'] = { ref: 'A' + header + ':' + last + end };
    const merges = [...(sheet.merges ?? [])];
    for (let r = end; r < sheet.rows.length && size > 2; r++)
      merges.push({ s: { r, c: 1 }, e: { r, c: size - 1 } });
    if (merges.length) ws['!merges'] = merges;
  }
  return { ws, layout };
}

function views({ header, frozen }: Layout) {
  let pane = '';
  if (header) {
    const row = header + 1;
    const corner = encode_col(frozen) + row;
    const x = frozen ? `xSplit="${frozen}" ` : '';
    // Excel 同时冻结行列时以右下窗格为主。两侧使用相同的首个录入格。
    const active = frozen ? 'bottomRight' : 'bottomLeft';
    const selection = (side: string) =>
      `<selection pane="${side}" activeCell="A${row}" sqref="A${row}"/>`;
    pane =
      `<pane ${x}ySplit="${header}" topLeftCell="${corner}" activePane="${active}" state="frozen"/>` +
      (frozen ? '<selection pane="topRight"/>' + selection('bottomLeft') : '') +
      selection(active);
  }
  return (
    `<sheetViews><sheetView workbookViewId="0">${pane}</sheetView></sheetViews>` +
    '<sheetFormatPr defaultRowHeight="20" customHeight="1"/>'
  );
}

function inputRules(layout: Layout, sheet: Sheet) {
  const { columns, header } = layout;
  if (!columns.length || sheet.role !== 'input') return '';
  const last = encode_col(columns.length - 1);
  const start = header + 1;
  const stripe =
    `<conditionalFormatting sqref="A${start}:${last}${MAX_SHEET_ROWS}">` +
    `<cfRule type="expression" dxfId="0" priority="1"><formula>MOD(ROW()-${start},2)=1</formula>` +
    '</cfRule></conditionalFormatting>';
  const validations: string[] = [];
  for (const [i, column] of columns.entries()) {
    const { choices, hint, title } = column;
    if (!choices?.length && !hint) continue;
    const col = encode_col(i);
    const area = `${col}${start}:${col}${MAX_SHEET_ROWS}`;
    // 只提示，不替代业务预检，也允许程序支持的其他状态码。
    const prompt = hint
      ? ` showInputMessage="1" promptTitle="${xmlText(title.slice(0, 32))}" prompt="${xmlText(hint)}"`
      : '';
    const list = choices?.join(',');
    const selection = list ? `<formula1>"${xmlText(list)}"</formula1>` : '';
    validations.push(
      `<dataValidation type="${list ? 'list' : 'none'}" allowBlank="1"${prompt} sqref="${area}">` +
        selection +
        '</dataValidation>',
    );
  }
  return validations.length
    ? stripe +
        `<dataValidations count="${validations.length}">${validations.join('')}</dataValidations>`
    : stripe;
}

// 固定类型的值不经过公式解析。保留空白、换行和字面量 _xHHHH_。
function cellXml(address: string, style: number, value: NonNullable<Cell>) {
  const prefix = `<c r="${address}" s="${style}"`;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error(address + ' 包含无效数值');
    return prefix + '><v>' + value + '</v></c>';
  }
  if (typeof value === 'boolean')
    return prefix + ' t="b"><v>' + Number(value) + '</v></c>';
  if (value.length > 32767)
    throw new Error(address + ' 内容超过 Excel 单元格长度上限');
  const plain = value
    .replace(/_x[\da-f]{4}_/gi, (s) => '_x005F_' + s.slice(1))
    .replace(/[\p{Cc}\uFFFE\uFFFF]/gu, (ch) =>
      ch === '\n' || ch === '\t'
        ? ch
        : '_x' + ch.charCodeAt(0).toString(16).padStart(4, '0') + '_',
    );
  return (
    prefix +
    ' t="inlineStr"><is><t xml:space="preserve">' +
    xmlText(plain) +
    '</t></is></c>'
  );
}

function rowsToZip(part: ZipDeflate, sheet: Sheet, layout: Layout) {
  const { header, columns, end, filter } = layout;
  const input = sheet.role === 'input';
  const guide = !header || sheet.role === 'guide';
  const footerWidth = columns.slice(1).reduce((sum, x) => sum + x.width, 0);
  const letters = columns.map((_, c) => encode_col(c));
  const groupEnd = sheet.merges?.find((m) => !m.s.r && !m.s.c)?.e.c;
  let block = '<sheetData>';
  for (let r = 0; r < sheet.rows.length; r++) {
    const row = r + 1;
    const heading = row === header;
    const group = row < header && groupEnd != null;
    const note = !heading && (guide || row < header || row > end);
    const body = input
      ? styles.entry
      : (row - header) % 2
        ? styles.data
        : styles.alternate;
    let lines = 1;
    let cells = '';
    for (let c = 0; c < sheet.rows[r].length; c++) {
      let value = sheet.rows[r][c];
      if (value == null) continue;
      const address = letters[c] + row;
      const column = columns[c];
      const slot = sheet.inputs?.[address];
      const format = slot?.format ?? column.format;
      let style = body[format];
      if (heading)
        style = column.required === false ? styles.optional : styles.header;
      else if (group) style = c <= groupEnd ? styles.group : styles.detail;
      else if (note && !slot) style = c === 0 ? styles.label : styles.note;
      else {
        if (slot) style = styles.highlight[format];
        if (format === 'date' && typeof value === 'string')
          value = dateNumber(value) ?? value;
        if (format === 'tax' && typeof value === 'number') value /= 100;
      }
      if (
        typeof value === 'string' &&
        (note || value.length > 6 || value.includes('\n'))
      ) {
        const width = row > end && c === 1 ? footerWidth : column.width;
        const available = Math.max(5, width - (heading && filter ? 6 : 2));
        const count = value
          .split(/\r?\n/)
          .reduce(
            (n, line) =>
              n + Math.max(1, Math.ceil(textWidth(line, 1500) / available)),
            0,
          );
        lines = Math.max(lines, count);
      }
      cells += cellXml(address, style, value);
    }
    const height = (heading ? 28 : note ? 26 : 20) + 16 * (lines - 1);
    const attr =
      height === 20
        ? ''
        : ' ht="' + Math.min(405, height) + '" customHeight="1"';
    block += '<row r="' + row + '"' + attr + '>' + cells + '</row>';
    if (block.length > 128 * 1024) {
      part.push(strToU8(block));
      block = '';
    }
  }
  part.push(strToU8(block + '</sheetData>'));
}

function writeSheet(
  part: ZipDeflate,
  bytes: Uint8Array,
  sheet: Sheet,
  layout: Layout,
) {
  const { columns } = layout;
  if (!columns.length) return part.push(bytes, true);
  const tab =
    sheet.role === 'input'
      ? colors.teal
      : sheet.role === 'guide'
        ? colors.blue
        : colors.navy;
  const width = columns.reduce((sum, c) => sum + c.width, 0);
  // 常规表使用 A4，宽表使用 A3 并允许横向分页，避免把数十列压在一页上。
  const paper = width > 170 ? 8 : 9;
  const across = Math.ceil(width / 275);
  const print =
    '<pageMargins left="0.3" right="0.3" top="0.5" bottom="0.5" header="0.2" footer="0.2"/>' +
    `<pageSetup paperSize="${paper}" orientation="landscape" fitToWidth="${across}" fitToHeight="0"/>` +
    (sheet.practice
      ? '<headerFooter><oddHeader>&amp;C' +
        practiceNotice +
        '</oddHeader></headerFooter>'
      : '');
  const body = sheet.role === 'input' ? styles.entry : styles.data;

  // 只修改本模块刚生成的空白工作表，不处理用户上传的 XML。
  // 列样式让尚无单元格的空白行也继承格式，无需预先写入任何空行。
  const [before, after] = strFromU8(bytes)
    .replace(
      '<dimension ',
      `<sheetPr><tabColor rgb="FF${tab}"/><pageSetUpPr fitToPage="1"/></sheetPr><dimension `,
    )
    .replace(/<sheetViews>.*?<\/sheetViews>/, views(layout))
    .replace(
      /<col min="(\d+)"/g,
      (tag, n: string) =>
        tag + ' style="' + body[columns[Number(n) - 1].format] + '"',
    )
    .replace(
      /<ignoredErrors>|<\/worksheet>/,
      (tag) => inputRules(layout, sheet) + print + tag,
    )
    .split('<sheetData/>');
  if (!before || !after) throw new Error('无法识别空白工作表结构');
  part.push(strToU8(before));
  rowsToZip(part, sheet, layout);
  part.push(strToU8(after), true);
}

export function styledWorkbook(
  sheets: Sheet[],
  progress?: (p: number) => void,
): ArrayBuffer {
  if (!sheets.length) throw new Error('没有可导出的工作表');
  const book = XLSX.utils.book_new();
  if (sheets.some((t) => t.practice)) {
    book.Custprops = { WhooshPractice: 'training-v1' };
    book.Props = { Subject: practiceNotice };
  }
  const layouts = sheets.map((sheet, i) => {
    progress?.(5 + (30 * i) / sheets.length);
    const { ws, layout } = prepare(sheet);
    XLSX.utils.book_append_sheet(book, ws, sheet.name, true);
    return layout;
  });
  book.Workbook = {
    Names: layouts.flatMap(({ header, columns }, i) => {
      if (!header || !columns.length) return [];
      const name = book.SheetNames[i].replaceAll("'", "''");
      return [
        {
          Name: '_xlnm.Print_Titles',
          Sheet: i,
          Ref: "'" + name + "'!$1:$" + header,
        },
      ];
    }),
  };
  progress?.(38);
  const raw = XLSX.write(book, {
    type: 'array',
    bookType: 'xlsx',
    compression: false,
  });
  progress?.(57);
  const files = unzipSync(new Uint8Array(raw));
  files['xl/styles.xml'] = strToU8(styleSheet);
  const theme = 'xl/theme/theme1.xml';
  files[theme] = strToU8(
    strFromU8(files[theme]).replace(
      /(<a:latin|<a:font script="Hans") typeface="[^"]*"/g,
      `$1 typeface="${excelFont}"`,
    ),
  );
  const chunks: Uint8Array[] = [];
  let length = 0;
  const zip = new Zip((error, bytes) => {
    if (error) throw error;
    chunks.push(bytes);
    length += bytes.byteLength;
  });
  for (const [name, data] of Object.entries(files)) {
    const part = new ZipDeflate(name, { level: 3 });
    zip.add(part);
    const match = /^xl\/worksheets\/sheet(\d+)\.xml$/.exec(name);
    if (!match) part.push(data, true);
    else {
      const index = Number(match[1]) - 1;
      progress?.(63 + (25 * index) / sheets.length);
      writeSheet(part, data, sheets[index], layouts[index]);
    }
  }
  progress?.(91);
  zip.end();
  const output = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    output.set(chunk, offset);
    offset += chunk.length;
  }
  return output.buffer;
}
