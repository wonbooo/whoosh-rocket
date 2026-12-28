import type { ExcelFormat } from './excelLayout';

export const excelFont = 'Microsoft YaHei';
export const colors = {
  navy: '233B50',
  blue: '336B87',
  teal: '176B72',
  mist: 'F0F6FA',
  label: 'DDEBF3',
  rule: 'D7E3EC',
};

export function xmlText(text: string) {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

const formats: Record<ExcelFormat, number | string> = {
  general: 0,
  text: 49,
  date: 'yyyy-mm-dd',
  integer: 3,
  amount: 4,
  quantity: '#,##0.00####',
  price: '#,##0.0000##',
  tax: '0.00##%',
  points: '0.00"%"',
};

const font = (color: string, bold = false, size = 10) =>
  `<font>${bold ? '<b/>' : ''}<sz val="${size}"/><color rgb="FF${color}"/>` +
  `<name val="${excelFont}"/><family val="2"/></font>`;
const fill = (color: string) =>
  `<fill><patternFill patternType="solid"><fgColor rgb="FF${color}"/>` +
  '<bgColor indexed="64"/></patternFill></fill>';
const border = (color: string) =>
  `<border><left/><right style="thin"><color rgb="FF${color}"/></right>` +
  `<top/><bottom style="thin"><color rgb="FF${color}"/></bottom><diagonal/></border>`;
const section = (name: string, items: string[]) =>
  `<${name} count="${items.length}">${items.join('')}</${name}>`;

// 固定的共享样式表。数据行复用索引，避免为每个单元格创建独立样式。
const numberFormats: string[] = [];
const formatIds = new Map<ExcelFormat, number>();
for (const key of Object.keys(formats) as ExcelFormat[]) {
  const code = formats[key];
  if (typeof code === 'number') formatIds.set(key, code);
  else {
    const id = 164 + numberFormats.length;
    numberFormats.push(
      '<numFmt numFmtId="' + id + '" formatCode="' + xmlText(code) + '"/>',
    );
    formatIds.set(key, id);
  }
}
const xfs: string[] = [];
function style(
  fontId: number,
  fillId: number,
  borderId: number,
  align: 'general' | 'center' | 'left' | 'right',
  wrap = false,
  format: ExcelFormat = 'general',
) {
  const id = xfs.length;
  const numFmtId = formatIds.get(format);
  xfs.push(
    `<xf xfId="0" numFmtId="${numFmtId}" fontId="${fontId}" fillId="${fillId}" borderId="${borderId}" ` +
      'applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">' +
      `<alignment vertical="center" horizontal="${align}"${wrap ? ' wrapText="1"' : ''}/></xf>`,
  );
  return id;
}
function body(font: number, fill: number) {
  const result = {} as Record<ExcelFormat, number>;
  for (const key of formatIds.keys()) {
    const align =
      key === 'text'
        ? 'left'
        : key === 'general'
          ? 'general'
          : key === 'date'
            ? 'center'
            : 'right';
    result[key] = style(
      font,
      fill,
      2,
      align,
      key === 'text' || key === 'general',
      key,
    );
  }
  return result;
}
export const styles = {
  normal: style(0, 0, 0, 'general'),
  header: style(1, 2, 1, 'center', true),
  optional: style(1, 3, 1, 'center', true),
  group: style(2, 2, 1, 'center', true),
  detail: style(2, 4, 1, 'center', true),
  label: style(3, 6, 2, 'left', true),
  note: style(0, 5, 2, 'general', true),
  data: body(0, 0),
  alternate: body(0, 5),
  entry: body(4, 0),
  highlight: body(4, 7),
};

export const styleSheet =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
  section('numFmts', numberFormats) +
  section('fonts', [
    font('203747'),
    font('FFFFFF', true),
    font('FFFFFF', true, 11),
    font(colors.navy, true),
    font('154E81'),
  ]) +
  section('fills', [
    '<fill><patternFill patternType="none"/></fill>',
    '<fill><patternFill patternType="gray125"/></fill>',
    fill(colors.navy),
    fill(colors.blue),
    fill(colors.teal),
    fill(colors.mist),
    fill(colors.label),
    fill('FFF1C9'),
  ]) +
  section('borders', [
    '<border><left/><right/><top/><bottom/><diagonal/></border>',
    border('FFFFFF'),
    border(colors.rule),
  ]) +
  '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
  section('cellXfs', xfs) +
  '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
  '<dxfs count="1"><dxf><fill><patternFill><bgColor rgb="FF' +
  colors.mist +
  '"/></patternFill></fill></dxf></dxfs></styleSheet>';
