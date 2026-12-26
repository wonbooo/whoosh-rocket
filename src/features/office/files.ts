import { saveFile } from '@/lib/saveFile';
import { assertGeneration, useKingdeeStore } from '@/store/useKingdeeStore';
export type Cell = string | number | boolean | undefined | null;
export type Sheet = {
  name: string;
  rows: Cell[][];
  /** Excel 表头行号，从 1 起。默认第 1 行，说明页可用 null 关闭筛选。 */
  headerRow?: number | null;
};
export function cleanName(name: string) {
  return (
    name
      .replace(/[\\/:*?"<>|]/g, '_')
      .slice(0, 105)
      .trim() || '导出'
  );
}
export function download(
  name: string,
  data: Blob,
  expected = useKingdeeStore.getState().generation,
) {
  assertGeneration(expected);
  return saveFile(name, data, () => assertGeneration(expected));
}
function columnWidth(value: Cell, header: boolean) {
  // 留出单元格边距及筛选箭头的位置。避免对长备注扫描整个字符串。
  let width = header ? 6 : 3;
  for (const ch of String(value ?? '')) {
    width += ch.charCodeAt(0) > 255 ? 2 : 1;
    if (width >= 60) return 60;
  }
  return width;
}
export async function excelBytes(sheets: Sheet[]) {
  const x = await import('xlsx'),
    book = x.utils.book_new();
  if (!sheets.length) throw new Error('没有可导出的工作表');
  for (const block of sheets) {
    if (block.rows.length > 1048576)
      throw new Error('结果过大，请按月拆分导出');
    const ws = x.utils.aoa_to_sheet(block.rows);
    if (ws['!ref']) {
      const range = x.utils.decode_range(ws['!ref']);
      const index = block.headerRow === null ? -1 : (block.headerRow ?? 1) - 1;
      const header = block.rows[index];
      // 场景报表会在表格前加说明。列数取实际范围，列宽只采样前 60 行。
      const widths = Array<number>(range.e.c + 1).fill(14);
      const sample = block.rows.slice(0, 60);
      if (header && index >= sample.length) sample.push(header);
      for (const row of sample) {
        row.forEach((cell, col) => {
          if (col < widths.length)
            widths[col] = Math.max(
              widths[col],
              columnWidth(cell, row === header),
            );
        });
      }
      ws['!cols'] = widths.map((wch) => ({ wch }));
      if (header?.length && range.e.r > index) {
        ws['!autofilter'] = {
          ref: x.utils.encode_range({
            s: { r: index, c: 0 },
            e: { r: range.e.r, c: Math.min(header.length - 1, range.e.c) },
          }),
        };
      }
    }
    x.utils.book_append_sheet(
      book,
      ws,
      cleanName(block.name).replace(/[[\]]/g, '_').slice(0, 30),
      true,
    );
  }
  return x.write(book, {
    bookType: 'xlsx',
    type: 'array',
    compression: true,
  }) as ArrayBuffer;
}
export async function saveSheets(title: string, sheets: Sheet[]) {
  const s = useKingdeeStore.getState().generation;
  const bytes = await excelBytes(sheets);
  return download(
    cleanName(title) + '.xlsx',
    new Blob([bytes], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
    s,
  );
}
export function textFile(filename: string, text: string, type = 'text/plain') {
  return download(
    filename,
    new Blob([text], { type: type + ';charset=utf-8' }),
  );
}
export async function copyText(text: string) {
  if (!navigator.clipboard) throw new Error('剪贴板不可用，请手动选择文本复制');
  await navigator.clipboard.writeText(text);
}
function blobOf(canvas: HTMLCanvasElement, mime: string) {
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (v) => (v ? resolve(v) : reject(new Error('图片转换失败'))),
      mime,
      0.93,
    ),
  );
}
// 用浏览器已排版的中文画面分页，PDF 无需嵌入字体或调用系统打印机。
export async function canvasPdf(view: HTMLCanvasElement) {
  const pieces: BlobPart[] = [],
    offsets: number[] = [];
  const ascii = (s: string) => new TextEncoder().encode(s);
  let size = 0;
  function write(s: string | Blob) {
    const part = typeof s === 'string' ? new Blob([ascii(s)]) : s;
    pieces.push(part);
    size += part.size;
  }
  function begin(i: number) {
    offsets[i] = size;
    write(i + ' 0 obj\n');
  }
  const width = 595,
    height = 842,
    w = width - 44,
    h = height - 44;
  // Fit a short trailing strip into preceding pages without clipping or stretching.
  const nominalHeight = Math.max(1, Math.floor((h * view.width) / w));
  const pages = Math.max(1, Math.ceil(view.height / nominalHeight - 0.1));
  const pageHeight = Math.max(nominalHeight, Math.ceil(view.height / pages));
  const printedWidth = Math.min(w, (h * view.width) / pageHeight);
  const left = (width - printedWidth) / 2;
  write('%PDF-1.4\n');
  begin(1);
  write('<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
  begin(2);
  write(
    '<< /Type /Pages /Kids [' +
      Array.from({ length: pages }, (_, i) => 3 + i * 3 + ' 0 R').join(' ') +
      '] /Count ' +
      pages +
      ' >>\nendobj\n',
  );
  const c = document.createElement('canvas');
  c.width = view.width;
  for (let i = 0; i < pages; i++) {
    const n = 3 + i * 3;
    c.height = Math.min(pageHeight, view.height - i * pageHeight);
    const g = c.getContext('2d');
    if (!g) throw new Error('无法生成 PDF');
    g.drawImage(view, 0, -i * pageHeight);
    const img = await blobOf(c, 'image/jpeg'),
      out = (c.height * printedWidth) / c.width;
    begin(n);
    write(
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' +
        width +
        ' ' +
        height +
        '] /Resources << /XObject << /A ' +
        (n + 1) +
        ' 0 R >> >> /Contents ' +
        (n + 2) +
        ' 0 R >>\nendobj\n',
    );
    begin(n + 1);
    write(
      '<< /Type /XObject /Subtype /Image /Width ' +
        c.width +
        ' /Height ' +
        c.height +
        ' /BitsPerComponent 8 /ColorSpace /DeviceRGB /Filter /DCTDecode /Length ' +
        img.size +
        ' >>\nstream\n',
    );
    write(img);
    write('\nendstream\nendobj\n');
    const commands =
      'q ' +
      printedWidth +
      ' 0 0 ' +
      out +
      ' ' +
      left +
      ' ' +
      (height - 22 - out) +
      ' cm /A Do Q\n';
    begin(n + 2);
    write(
      '<< /Length ' +
        commands.length +
        ' >>\nstream\n' +
        commands +
        'endstream\nendobj\n',
    );
  }
  const start = size;
  write('xref\n0 ' + offsets.length + '\n0000000000 65535 f \n');
  for (const o of offsets.slice(1))
    write(String(o).padStart(10, '0') + ' 00000 n \n');
  write(
    'trailer\n<< /Size ' +
      offsets.length +
      ' /Root 1 0 R >>\nstartxref\n' +
      start +
      '\n%%EOF\n',
  );
  return new Blob(pieces, { type: 'application/pdf' });
}
// Chromium serializes color-mix() and wide-gamut colours as color(srgb ...).
// html2canvas 1.x expects legacy rgb() values. Convert only the export clone.
function rasterColors(doc: Document, root: HTMLElement) {
  const canvas = doc.createElement('canvas');
  canvas.width = canvas.height = 1;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context || !doc.defaultView) return;
  const cache = new Map<string, string>();
  const rgb = (color: string) => {
    const value = cache.get(color);
    if (value) return value;
    context.clearRect(0, 0, 1, 1);
    context.fillStyle = color;
    context.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data;
    const result = 'rgba(' + [r, g, b, a / 255].join(',') + ')';
    cache.set(color, result);
    return result;
  };
  const style = doc.createElement('style');
  style.textContent =
    '*,*::before,*::after { animation: none !important; transition: none !important; }' +
    'details:not([open]) > :not(summary) { display: none !important; }' +
    'summary { display: block !important; list-style: none !important; }';
  doc.head.appendChild(style);
  const props = [
    'background-color',
    'background-image',
    'color',
    'border-top-color',
    'border-bottom-color',
    'border-left-color',
    'border-right-color',
    'text-decoration-color',
    // An inherited SVG stroke can keep color(srgb ...) after color is replaced.
    // html2canvas parses it even when the stroke width is zero.
    '-webkit-text-stroke-color',
    'box-shadow',
    'text-shadow',
  ];
  const updates: [HTMLElement | SVGElement, string, string][] = [];
  // The renderer also reads the page background outside the target element.
  for (const node of [
    doc.documentElement,
    doc.body,
    root,
    ...root.querySelectorAll<HTMLElement | SVGElement>('*'),
  ]) {
    if (!node.style) continue;
    const computed = doc.defaultView.getComputedStyle(node);
    for (const prop of props) {
      const value = computed.getPropertyValue(prop);
      const mapped = value.replace(
        /\b(?:color|oklab|oklch|lch|lab|hwb)\([^()]*\)/gi,
        rgb,
      );
      if (mapped !== value) updates.push([node, prop, mapped]);
    }
  }
  for (const [node, prop, value] of updates)
    node.style.setProperty(prop, value, 'important');
}
export async function snapshot(
  title: string,
  el: HTMLElement | null,
  kind: 'png' | 'pdf',
) {
  if (!el) throw new Error('未找到要导出的区域');
  const s = useKingdeeStore.getState().generation;
  const { default: render } = await import('html2canvas');
  assertGeneration(s);
  if (
    el.querySelector(
      '[data-chart-state="loading"], [data-sheet-state="loading"]',
    )
  )
    throw new Error('图表或表格还在加载，请绘制完成后再导出。');
  if (
    el.querySelector('[data-chart-state="failed"], [data-sheet-state="failed"]')
  )
    throw new Error('有图表或表格未成功显示，请检查提示或切换视图后重试。');
  const width = Math.max(el.scrollWidth, el.clientWidth),
    height = Math.max(el.scrollHeight, el.clientHeight);
  const scale = Math.min(
    1.8,
    15000 / height,
    10000 / width,
    Math.sqrt(28000000 / (width * height)),
  );
  if (!Number.isFinite(scale) || scale < 0.55)
    throw new Error('画面过大，请缩小数据范围');
  const backgroundColor =
    getComputedStyle(document.documentElement)
      .getPropertyValue('--scene-bg')
      .trim() || '#fff';
  const c = await render(el, {
    logging: false,
    scale,
    width,
    // Use the clone's laid-out height after controls and private elements are removed.
    backgroundColor,
    onclone: rasterColors,
    ignoreElements: (e) =>
      e.hasAttribute('data-no-export') ||
      e.matches('input[type=password], [data-private], .wo-world'),
  });
  assertGeneration(s);
  return download(
    cleanName(title) + '.' + kind,
    kind === 'pdf' ? await canvasPdf(c) : await blobOf(c, 'image/png'),
    s,
  );
}
