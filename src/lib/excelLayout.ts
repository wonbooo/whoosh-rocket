import type { Range } from 'xlsx';

export type Cell = string | number | boolean | undefined | null;
export type ExcelFormat =
  | 'general'
  | 'text'
  | 'date'
  | 'integer'
  | 'quantity'
  | 'price'
  | 'amount'
  /** 业务数据使用百分点，如 13。写入 Excel 原生百分比时换算成 0.13。 */
  | 'tax'
  /** 统计报表已乘以 100，显示百分号并保留原值。 */
  | 'points';

export interface ExcelColumn {
  format?: ExcelFormat;
  required?: boolean;
  width?: number;
  hint?: string;
  choices?: readonly string[];
}

export interface Sheet {
  name: string;
  rows: Cell[][];
  /** 从 1 起。没有表头的键值说明页使用 null。 */
  headerRow?: number | null;
  role?: 'input' | 'example' | 'guide';
  practice?: boolean;
  columns?: ExcelColumn[];
  merges?: Range[];
  /** 表末的说明行不参与数据格式和筛选，正文从 B 列合并至末列。 */
  footerRows?: number;
  /** 混合说明页中的单独录入格，例如核对基准日。 */
  inputs?: Record<string, ExcelColumn>;
}

// 模板按业务字段显式指定类型。其余明细导出仅为有明确含义的列套格式。
export function columnFormat(title: string): ExcelFormat {
  if (
    /(编码|代码|编号|单号|内码|条码|批号|货号|凭证号|标识|手机|电话|账号|帐号|证件号|^id$)$/i.test(
      title,
    )
  )
    return 'text';
  if (
    /(日期|到期日|快照日|生效日|截止日|交货日|到货日|入库日|基准日|开始日|结束日|计划完工时间|预计入库时间)$/.test(
      title,
    )
  )
    return 'date';
  if (
    /(单价|均价|单位成本|成交价|报价|合同价|基准价|限价|成本价|零售价)$/.test(
      title,
    )
  )
    return 'price';
  if (
    /(金额|税额|余额|差额|总额|总价|运费|包装费|加工费|应收|应付|已核销|未核销|价税合计|税费|税费合计|利润|折扣额|现金折扣|折扣汇总|保证金|手续费|制造费用|价税差异|成本合计|实收|实付|实际预付|预付款)$/.test(
      title,
    )
  )
    return 'amount';
  if (
    /(数量|用量|起订量|到货量|合格量|收料量|入库量|出库量|库存量|冻结量|待检量|库存净变化)$/.test(
      title,
    )
  )
    return 'quantity';
  if (
    /(天数|行数|记录数|笔数|次数|行号|源行|序号|附件数|交期[（(]天[）)])$/.test(
      title,
    )
  )
    return 'integer';
  return 'general';
}

export function inputColumns(
  headers: string[],
  required: readonly string[],
  options: Record<string, ExcelColumn> = {},
): ExcelColumn[] {
  return headers.map((title) => {
    const format = columnFormat(title);
    return {
      format: format === 'general' ? 'text' : format,
      required: required.includes(title),
      ...options[title],
    };
  });
}

const normalWidths: Record<ExcelFormat, number> = {
  general: 14,
  text: 15,
  date: 17,
  quantity: 18,
  integer: 13,
  price: 19,
  amount: 19,
  tax: 14,
  points: 14,
};

export function textWidth(value: unknown, limit = 60) {
  let width = 0;
  for (const ch of String(value ?? '')) {
    width += ch.charCodeAt(0) > 255 ? 2 : 1;
    if (width >= limit) return limit;
  }
  return width;
}

export function layoutOf(sheet: Sheet, size: number) {
  const { rows, role } = sheet;
  const header = sheet.headerRow === null ? 0 : (sheet.headerRow ?? 1);
  const titles = rows[header - 1];
  const end = rows.length - (sheet.footerRows ?? 0);
  const filter =
    !!header &&
    titles?.length === size &&
    end > header &&
    (role === undefined || role === 'input') &&
    !sheet.merges?.length;
  const columns = Array.from({ length: size }, (_, i) => {
    const spec = sheet.columns?.[i];
    const title = String(titles?.[i] ?? '').trim();
    const format = spec?.format ?? columnFormat(title);
    const min = /(单号|编码|内码|编号|标识|凭证号|条码|批号|账号|证件号)/.test(
      title,
    )
      ? 24
      : /(名称|规格|原因|依据|说明|备注)/.test(title)
        ? 22
        : normalWidths[format];
    const width = Math.max(
      spec?.width ?? min,
      textWidth(title) + (filter ? 7 : 4),
    );
    return { ...spec, format, title, width };
  });
  // 保留大报表的限量采样。分组表头和页尾说明都不参与单列宽度计算。
  for (let r = 0; r < Math.min(60, end); r++) {
    if (r + 1 === header || (sheet.merges && r + 1 < header)) continue;
    rows[r]?.forEach((v, c) => {
      const col = columns[c];
      if (col && col.width < 60 && v != null) {
        const extra = typeof v === 'number' ? 8 : 3;
        col.width = Math.max(col.width, Math.min(60, textWidth(v) + extra));
      }
    });
  }
  const frozen =
    !titles || role === 'guide' || role === 'example' || size < 6
      ? 0
      : (sheet.merges?.find((m) => m.s.r === 0 && m.s.c === 0)?.e.c ?? 0) + 1;
  return { header, columns, end, frozen, filter };
}

export type Layout = ReturnType<typeof layoutOf>;
