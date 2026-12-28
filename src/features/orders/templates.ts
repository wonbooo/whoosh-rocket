import { downloadWorkbook, type TemplateSheet } from '@/lib/downloadWorkbook';
import { inputColumns } from '@/lib/excelLayout';
import { AFTERSALE_COLUMNS, SUBCONTRACT_COLUMNS } from './preflight';
import { orderLabels, type OrderKind } from './types';

const PACKAGING_TEMPLATE = {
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
  ],
  merges: [
    { s: { r: 0, c: 0 }, e: { r: 0, c: 2 } },
    { s: { r: 0, c: 3 }, e: { r: 0, c: 8 } },
  ],
};

export function downloadOrderTemplate(kind: OrderKind) {
  return downloadWorkbook(
    orderLabels[kind].form + '模板.xlsx',
    orderTemplate(kind),
  );
}

export function orderTemplate(kind: OrderKind): TemplateSheet {
  const date = '2027/01/15';
  const guide = [
    [
      '模板版本 2',
      '只填第一张表，深蓝列必填。编码保留前导零，数量填正数，日期按实际填写。',
    ],
  ];
  if (kind === 'packaging') {
    return {
      ...PACKAGING_TEMPLATE,
      headerRow: 2,
      columns: inputColumns(
        PACKAGING_TEMPLATE.rows[1],
        ['供应商', '货主', '物料编码', '申请数量', '预计入库时间'],
        {
          供应商: { width: 19 },
          货主: { hint: '供应商和基础货主每组填一次，明细货主逐行填写。' },
          申请数量: { hint: '填写大于 0 的数量，可以有小数。' },
          预计入库时间: { hint: '填写实际入库日，例如 2027-01-15。' },
        },
      ),
      exampleNotes: 2,
      examples: [
        ...PACKAGING_TEMPLATE.rows,
        ['S001', 'P01', 'H001', 'M001', 'W01', 10, 'H001', date, 'K01'],
        ['', '', '', 'M002', 'W01', 20, 'H001', date, 'K01'],
        ...guide,
        [
          '货主说明',
          '每组只需填写一次供应商和基础货主。明细货主逐行填写，对应多个供应商或采购员时请在预检中确认。',
        ],
      ],
    };
  } else {
    const fields =
      kind === 'aftersale' ? AFTERSALE_COLUMNS : SUBCONTRACT_COLUMNS;
    const headers = Object.values(fields);
    const samples = [1, 2].map((i) => [
      ...(kind === 'subcontract' ? ['样例物料' + i] : []),
      'M00' + i,
      10 * i,
      date,
      'S001',
      'P01',
      'W01',
    ]);
    return {
      rows: [headers],
      columns: inputColumns(
        headers,
        [fields.material, fields.qty, fields.date, fields.supplier],
        {
          [fields.supplier]: { width: 19 },
          [fields.qty]: { hint: '填写大于 0 的数量，可以有小数。' },
          [fields.date]: { hint: '填写实际日期，例如 2027-01-15。' },
        },
      ),
      exampleNotes: 1,
      examples: [headers, ...samples, ...guide],
    };
  }
}
