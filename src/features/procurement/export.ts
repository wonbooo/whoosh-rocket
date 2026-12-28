import { inputColumns, type ExcelColumn, type Sheet } from '@/lib/excelLayout';
import { businessDay } from '@/lib/businessDate';
import { calcPrice } from './pricing';
import { fieldGuide } from './fieldGuide';
import { amountOf } from './plan';
import {
  fields,
  formatOrigin,
  isPriced,
  num,
  options,
  scenarios,
  shift,
  visibleFields,
  dayText,
  row,
  type Draft,
  type Field,
  type Row,
  type Scenario,
} from './model';
import { dateFields, numberFields } from './text';
import type { Inspection } from './risk';

const hints: Partial<Record<Field, string>> = {
  unit: '填写金蝶单位编码。与目标单位不同需先核实换算关系。',
  qty: '正数，最多 8 位小数。',
  tax: '请填百分比，例如 13%。免税请填 0%。',
  currency: '使用金蝶币别编码，或在下单设置配置对应关系。',
  price: '正单价最多 8 位小数，未税价需同时填写税率。',
  freight: '最多 2 位小数，整笔运费只填一次，单列纳入预算。',
  priceNote: '手工或临时定价请填写依据。',
  available: '请填写已核实的实际采购缺口。未领或未交数量并非采购缺口。',
  ref: '来源单号和分录用于核对原单，请保留前导零。',
  entry: '请填写金蝶分录内码。',
  supplierItem: '需先维护本供应商的内部物料对应关系。',
  reason: '加急、退料、补发、调拨和变更请注明原因。',
};
export function mandatory(scene: Scenario): Field[] {
  const values: Field[] = ['material', 'qty', 'unit', 'due', 'warehouse'];
  if (scene !== 'transfer') values.push('supplier');
  else values.push('destination');
  if (scene === 'packaging') values.push('owner', 'ownerType');
  if (scenarios[scene][1] === 'purchase') values.push('buyer');
  if (isPriced(scene))
    values.push('currency', 'price', 'tax', 'basis', 'priceSource');
  if (['restock', 'sales', 'production'].includes(scene))
    values.push('available');
  if (
    ['extra', 'returns', 'reship', 'change', 'sales', 'production'].includes(
      scene,
    )
  )
    values.push('ref');
  if (['extra', 'returns', 'change', 'sales', 'production'].includes(scene))
    values.push('entry');
  if (
    ['extra', 'returns', 'change', 'reship', 'urgent', 'transfer'].includes(
      scene,
    )
  )
    values.push('reason');
  if (scene === 'change')
    values.push(
      'originalPrice',
      'originalDate',
      'originalQty',
      'price',
      'currency',
    );
  if (scene === 'urgent') values.push('assignee');
  if (scene === 'contract') values.push('priceRef');
  return values;
}
export function templateSheet(scene: Scenario, values: Row[] = []): Sheet {
  const cols = visibleFields(scene),
    headers = cols.map((k) => fields[k]),
    required = mandatory(scene);
  const spec: Record<string, ExcelColumn> = {};
  for (const k of cols)
    spec[fields[k]] = {
      hint: hints[k] ?? fieldGuide[k],
      choices: options[k],
      format: dateFields.includes(k)
        ? 'date'
        : k === 'tax'
          ? 'tax'
          : k === 'freight'
            ? 'amount'
            : k === 'lead'
              ? 'integer'
              : k === 'price' || k === 'originalPrice'
                ? 'price'
                : numberFields.includes(k)
                  ? 'quantity'
                  : 'text',
    };
  return {
    name: scenarios[scene][0],
    role: 'input',
    columns: inputColumns(
      headers,
      required.map((k) => fields[k]),
      spec,
    ),
    rows: [
      headers,
      ...values.map((v) =>
        cols.map((k) =>
          dateFields.includes(k)
            ? dayText(v[k]) || v[k]
            : numberFields.includes(k)
              ? (num(v[k]) ?? v[k])
              : v[k],
        ),
      ),
    ],
  };
}
export function orderSheets(scene: Scenario, day = businessDay()): Sheet[] {
  const [name, kind, form, description] = scenarios[scene];
  const example = row({
    material: '000123',
    name: '演示包材',
    unit: 'PCS',
    qty: '100',
    due: shift(day, 7),
    buyer: 'B001',
    warehouse: 'W01',
    destination: 'W02',
    supplier: 'S001',
    price: '10.2',
    tax: '13',
    currency: 'CNY',
    freight: '15',
    priceNote: '采购员复核的本次示例报价',
    reason: '示例用途',
    owner: '001',
    ownerType: '组织',
    priority: scene === 'urgent' ? '紧急' : '普通',
    assignee: '经办人',
    originalDate: shift(day, 3),
    originalQty: '80',
    originalPrice: '10',
    ref: 'DEMO-001',
    entry: '100001',
    available: '100',
    priceSource: scene === 'contract' ? '合同' : '手工',
    priceRef: scene === 'contract' ? 'DEMO-HT' : '',
    from: day,
    until: shift(day, 30),
  });
  return [
    templateSheet(scene),
    { ...templateSheet(scene, [example]), name: '填写示例', role: 'example' },
    {
      name: '填写说明',
      role: 'guide',
      rows: [
        ['项目', name],
        ['应用范围', description],
        [
          '对应表单',
          form +
            (kind ? ' · 仅在应用中核验确认后创建' : ' · 仅生成线下申请文件'),
        ],
        [
          '填写方式',
          '仅填第一张工作表，深蓝为必填。请保留文本编码，日期填真实日期，公式请粘贴为值。',
        ],
        [
          '交期与分单',
          '分批交货按不同交期分行，分配给不同供应商时填写各自数量，交货明细合计需等于需求。',
        ],
        [
          '计价口径',
          '税率填 Excel 百分比。币别与单位需匹配金蝶。合同和报价需在预检时再次匹配，手工定价须写明理由。',
        ],
        [
          '数量口径',
          '起订量、包装倍数和已核缺口与下单单位须一致。销售和生产的未交、未领数量要再核实库存和在途。',
        ],
        [
          '资料权限',
          '原始单据和分录提供核对依据。下单中心不自动发送审批或跟单通知。',
        ],
      ],
    },
  ];
}
export function draftSheets(d: Draft, check: Inspection): Sheet[] {
  const [label, kind, form] = scenarios[d.scenario];
  const source = new Map(d.rows.map((r, i) => [r.id, i + 2]));
  return [
    templateSheet(d.scenario, d.rows),
    {
      name: '申请说明',
      role: 'guide',
      rows: [
        ['申请事项', d.title],
        ['单据', label + ' / ' + form],
        [
          '当前状态',
          check.blocked.length
            ? '存在阻止项，仅供修正'
            : kind
              ? '待核实创建，未自动发送'
              : '线下复核申请，未写入金蝶',
        ],
        ['业务说明', d.comment],
        ['生成时间', d.updated],
        ['草稿版本', d.rev],
      ],
    },
    {
      name: '分单汇总',
      rows: [
        [
          '组号',
          '表头',
          '拆分序号',
          '明细行数',
          '币别',
          '含税金额',
          '运费',
          '未计价行数',
        ],
        ...check.plan.map((g, i) => {
          const p = amountOf(g.entries, check.totals.charges);
          return [
            i + 1,
            g.title,
            g.part + ' / ' + g.count,
            g.entries.length,
            g.entries[0].row.currency,
            p.goods,
            p.freight,
            p.unpriced,
          ];
        }),
      ],
    },
    {
      name: '来源分配',
      rows: [
        [
          '组号',
          '目标行号',
          '原始行号',
          '来源类型',
          '来源文件',
          '工作表',
          '源行',
          '来源单号',
          '来源分录',
          '需求标识',
          '物料编码',
          '数量',
          '单位编码',
          '含税单价',
          '币别',
          '分配运费',
          '修改项',
        ],
        ...check.plan.flatMap((g, i) =>
          g.entries.flatMap((e, j) =>
            e.sources.map((r) => [
              i + 1,
              j + 1,
              source.get(r.id),
              r.origin.kind,
              r.origin.file,
              r.origin.sheet,
              r.origin.row,
              r.ref || r.origin.ref,
              r.entry || r.origin.entry,
              r.demand,
              r.material,
              num(r.qty),
              r.unit,
              calcPrice(r)?.gross,
              r.currency,
              check.totals.charges.get(r.id),
              r.edited.map((f) => fields[f]).join('、'),
            ]),
          ),
        ),
      ],
    },
    {
      name: '预检问题',
      rows: [
        ['级别', '明细行号', '列名', '问题', '来源'],
        ...check.issues.map((v) => [
          v.level,
          source.get(v.row),
          v.field === '单据' ? v.field : fields[v.field],
          v.message,
          v.row && source.has(v.row)
            ? formatOrigin(d.rows[source.get(v.row)! - 2].origin)
            : '',
        ]),
      ].slice(0, 50000),
    },
    {
      name: '更正记录',
      rows: [
        ['时间', '经办人', '操作', '明细行号', '字段', '修改前', '修改后'],
        ...d.edits.map((v) => [
          v.at,
          v.actor,
          v.description,
          source.get(v.row) ?? v.row,
          v.field,
          v.before,
          v.after,
        ]),
      ],
    },
  ];
}
