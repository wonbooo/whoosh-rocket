import { downloadWorkbook, type TemplateSheet } from '@/lib/downloadWorkbook';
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
      '请只在第一张表填写。编码按文本录入，数量为正数，日期用年/月/日，请将示例日期改为实际日期。',
    ],
  ];
  if (kind === 'packaging') {
    return {
      ...PACKAGING_TEMPLATE,
      examples: [
        ...PACKAGING_TEMPLATE.rows,
        ['S001', 'P01', 'H001', 'M001', 'W01', 10, 'H001', date, 'K01'],
        ['', '', '', 'M002', 'W01', 20, 'H001', date, 'K01'],
        ...guide,
        [
          '货主说明',
          '基础货主用于确定供应商与采购员，明细货主逐行填写。多个候选请在预检时核对。',
        ],
      ],
    };
  } else {
    const headers = Object.values(
      kind === 'aftersale' ? AFTERSALE_COLUMNS : SUBCONTRACT_COLUMNS,
    );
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
      examples: [headers, ...samples, ...guide],
    };
  }
}
