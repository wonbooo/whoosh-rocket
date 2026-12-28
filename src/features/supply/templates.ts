import { columns, tables, type Topic } from './catalog';
import { sheet } from './records';
import type { Sheet } from '../office/files';

const instruction: Record<Topic, string> = {
  stock:
    '可用数量不能大于账面数量减预留量。先核对库存日期、货主、单位和状态，再填写耗用核对自、在途核对至。未确认覆盖期的分组会暂停试算。',
  usage:
    '按实际业务日填写。仅在覆盖期内确实没有耗用时才允许日期空缺。异常日标记为“是”，该日不计入移动日均。',
  demand:
    '只填写还需要的净需求量。订单、分录和交期用于关联在途与交付风险。多个来源有重叠时请先剔除重复需求。',
  orders:
    '同一组织内按采购订单号和分录编号识别。交期填写最初约定日期。只有全部到齐才填写实际到齐日。最近系统交期与原单分录价税合计按最新原单填写。价格与数量必须是相同计量单位。',
  quotes:
    '每行填写一家供应商的一档含税报价，运费按整批填写。回填报价一律按待核导入，通过复核后才能参与分配。合同报价需填可用余额数量。',
  invitations:
    '每个供方、物料和轮次分别录入。请区分回报截止日与要求到货日。同一轮不同供方的需求量和单位应一致。',
  promises:
    '承诺按原单的组织、单号、分录编号匹配。更新承诺时增加序次，保留之前的记录。日期为收到承诺的时间。',
  changes:
    '填写变更原因和调整后的值。分批填写“2027-01-05=40,2027-01-08=60”，合计应等于未交量。只登记外部变更。',
  transfer:
    '按组织、货主、调出和调入仓库维护路线。整批运费只算一次，单位运费按实际数量计算。容量上限留空代表不限制。',
  substitutes:
    '每单位需要替代量按原物料 1 单位折算。技术与质量都通过，且在有效期内时才参与建议。',
  disposal:
    '按任务登记停采、调拨、退供或其他处置。已处理数量不得大于计划量，释放金额按所填币别记录。',
  performance:
    '每月按供应商和物料登记检验与服务表现，合格数量不能超过检验数量。没有考核样本时请勿填零分。',
  remedy:
    '一个整改任务使用一个编号。注明责任人、期限、处理进度与复查依据，改善后的评分在复查后填写。',
  ledger:
    '按我方凭证分录填写。退货、折让、扣款、红票、退款和冲减都填正数，由类型决定金额方向。税额不能超过价税合计。',
  statement:
    '请供应商按凭证逐行回填，退货与冲减填正数。保留原单号和分录编号，重复凭证会单独标记，不能自动抵消。',
  cases:
    '以跟进编号区分同一凭证的多轮沟通。写明金额或数量差异、责任人、截止日和已核实的依据。',
  knowledge:
    '记录适用的物料、供方和主题，便于在业务处理中查找。不要填入账号口令或访问令牌。',
  targets:
    '一个采购员在同一月份和币别下填写一项目标。准时率填写 0 到 100 的百分点。',
  balances:
    '按相同组织、币别、项目、对象和单位填写相邻月份的余额。缺少任一月份时不计算变化。',
  standards:
    '引用独立报表，在指标字典中复制准确的指标名称。核对区间、组织、币别、筛选条件和业务日期，保留核对人及原表依据。',
  accounts:
    '仅填写获授权的汇总快照。一个账套别名、组织、月份和币别对应一行。请注明授权和报表来源，不填连接地址或凭据。',
  print:
    '每家供应商维护一份模板。显示列用逗号隔开，列名需与打印设计页一致。标志附件编号来自本机附件与知识库。',
  watch:
    '关注物料库存、采购价格或报价时填写物料编码，关注订单状态时填写采购单号。报价为当前工作区共享价，组织填关注方。更新资料后在变动订阅中手工比较。',
};

export function template(topic: Topic): Sheet[] {
  const spec = tables[topic],
    fields = columns(topic),
    keys = spec.key as readonly string[];
  const ids = keys
    .map((k) => fields.find((t) => t.key === k)?.title)
    .filter(Boolean);
  const rule = (c: (typeof fields)[number]) => {
    if (c.choices) return '选择其一 · ' + c.choices.join('、');
    if (c.type === 'd') return '日期 · YYYY-MM-DD';
    if (c.type === 'm') return '自然月 · YYYY-MM';
    if (c.title.endsWith('百分点')) return '百分点 · 13% 填 13';
    if (/评分|得分/.test(c.title)) return '0 到 100 分';
    if (c.type === 'i') return '非负整数';
    if (c.type === 'p') return '大于零，最多 8 位小数';
    if (['税额', '价税合计', '运费', '标准金额'].includes(c.title))
      return (c.type === 's' ? '可为负数' : '非负金额') + '，最多 2 位小数';
    if (c.numeric) return '非负数，最多 8 位小数';
    return /编码|号|货主|供应商|仓库|组织|单位/.test(c.title)
      ? '文本，保留前导零'
      : '文本';
  };
  return [
    sheet(topic),
    {
      name: '填写说明',
      role: 'guide',
      headerRow: 4,
      columns: [{ width: 27 }, { width: 14 }, { width: 18 }, { width: 60 }],
      merges: [0, 1, 2].map((r) => ({ s: { r, c: 0 }, e: { r, c: 3 } })),
      rows: [
        [spec.title + ' · 填写说明'],
        [
          '在第一张表中填写，保留第一行表头。' +
            (ids.length
              ? '以下字段合在一起不能重复 · ' + ids.join('、')
              : '允许重复行，请在导入预览中核对。'),
        ],
        [instruction[topic]],
        ['列名', '是否必填', '用于去重', '输入要求'],
        ...fields.map((c) => [
          c.title,
          c.required ? '必填' : '选填',
          keys.includes(c.key) ? '是' : '',
          rule(c),
        ]),
      ],
    },
  ];
}
