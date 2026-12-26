import { section, lines, qty, documents } from './definition';
import {
  compare,
  positive,
  inspect,
  verifyStock,
  verifyCount,
  postedCount,
  review,
  missing,
  numeric,
  result,
  expires,
} from './reviews';
const movement = section('movement'),
  transfer = section('transfer'),
  count = section('counting');
export const stockCases = [
  movement(
    'stock-check',
    '库存预留逐行核对',
    '以基本库存减预留复核来源可用量。逐行标出差异，不用试算数生成补货建议。',
    'stock',
    'status',
    'warehouse owner state item unit lot',
    lines,
    verifyStock,
  ),
  movement(
    'stock-sign',
    '负库存与零库存',
    '按仓库和库存状态查看负数、零库存及正数记录，分基本单位汇总。',
    'stock',
    'warehouse',
    'item lot owner state',
    qty('qty', '基本库存'),
    review('qty', (r) => {
      const n = numeric(r, 'qty');
      return n === null
        ? missing()
        : result(n < 0 ? '负库存' : n === 0 ? '零库存' : '正库存', n < 0);
    }),
  ),
  movement(
    'stock-lot',
    '批号与生产日期完整性',
    '检查有效期早于生产日期、未来生产或缺批号的记录。按物料实际管理要求复核。',
    'stock',
    'status',
    'item warehouse owner state qty unit',
    lines,
    review('made until lot', (r, today) => {
      if (r.made && r.until && r.made > r.until)
        return result('生产晚于到期', true);
      if (r.made && r.made > today) return result('未来生产日期', true);
      if (!r.lot) return result('缺批号', true);
      return !r.made ? result('缺生产日', true) : result('已登记');
    }),
  ),
  movement(
    'issue-plan',
    '出库申请执行余额',
    '对照申请和累计出库的基本单位数量。余额需结合退回及关闭状态核实。',
    'issueRequest',
    'warehouse',
    'item closed shop',
    qty('calculated', '申请减累计出库'),
    compare('qty', 'out', '申请量有余额', '累计超过申请', '申请减累计出库'),
  ),
  movement(
    'misc-in',
    '其他入库来源',
    '按收货仓查看其他入库的实收数量、来源编号和预计到库日。',
    'miscIn',
    'warehouse',
    'item lot businessType due',
    qty('qty', '实收数量'),
    inspect('source', '有源单', '无源单编号'),
  ),
  movement(
    'misc-out',
    '其他出库原因',
    '按出库原因归集发货仓、物料与批号，复核没有登记出库原因的行。',
    'miscOut',
    'reason',
    'warehouse item lot source businessType',
    qty('qty', '实发数量'),
    inspect('reason', '已填原因', '缺原因'),
  ),
  movement(
    'conversion',
    '库存形态转换',
    '按仓库与物料查看单据转换行。转换前后分录不能直接解释为净增加。',
    'stockChange',
    'warehouse',
    'item unit lot state qty',
    documents,
    inspect(
      'warehouse item unit qty',
      '关键项已填',
      '仓库、物料、数量或单位待核',
    ),
  ),
  movement(
    'status-change',
    '库存状态转换',
    '按库存状态和仓库查看转换记录，逐条核对批号及转换数量。',
    'statusChange',
    'state',
    'warehouse item lot unit qty',
    documents,
    inspect(
      'warehouse item state unit qty',
      '关键项已填',
      '状态、仓库、物料或数量信息待核',
    ),
  ),
  movement(
    'stock-lock',
    '锁库明细',
    '检查当前组织的锁库数量和批号。与即时库存的预留量分开查看。',
    'locked',
    'warehouse',
    'item lot',
    qty('qty', '锁库量'),
    positive('qty', '有锁库量', '零锁库'),
  ),
  transfer(
    'direct',
    '直接调拨线路',
    '按调入库存组织查询，从调出仓库追到调入仓库，核对同仓和缺失仓库。',
    'direct',
    'origin',
    'destination outOrg item lot source',
    qty('qty', '调拨数量'),
    review('origin destination', (r) =>
      !r.origin || !r.destination
        ? missing()
        : r.origin === r.destination
          ? result('同仓待核', true)
          : result('跨仓调拨'),
    ),
  ),
  transfer(
    'transfer-apply',
    '调拨申请规模',
    '按申请组织和申请日期查看调出仓库、申请物料和申请数量。',
    'moveRequest',
    'warehouse',
    'item',
    qty('qty', '申请数量'),
    inspect('warehouse item unit', '关键项已填', '调出仓库、物料或单位待核'),
  ),
  transfer(
    'transfer-out',
    '调出与调入关联差额',
    '用调出数量减调入关联量，另列途损关联数量。请回单确认实际在途量。',
    'moveOut',
    'destination',
    'origin item lot source loss',
    qty('calculated', '调出减调入关联'),
    compare('qty', 'joined', '调出有未关联量', '关联量偏多', '调出减调入关联'),
  ),
  transfer(
    'transfer-in',
    '调入与途损',
    '按调入仓库查看分步调入量和途损数量，追到调出仓、批号与源单。',
    'moveIn',
    'destination',
    'origin item lot source qty',
    qty('loss', '途损数量'),
    positive('loss', '有途损', '无途损'),
  ),
  transfer(
    'transfer-lot',
    '调拨批次效期',
    '在直接调拨和分步式调入中按批号复核效期。仅统计调拨记录。',
    ['direct', 'moveIn'],
    'status',
    'origin destination item lot qty unit',
    lines,
    expires(),
  ),
  transfer(
    'assemble',
    '组装拆卸主件',
    '按单据类型和仓库核对主件物料及数量，子项另列。',
    'assemble',
    'businessType',
    'warehouse item lot',
    qty('qty', '主件数量'),
    inspect('warehouse item unit', '关键项已填', '主件、仓库或单位待核'),
  ),
  transfer(
    'components',
    '组装拆卸子件',
    '按子件分录核对组件和所属主件，只对相同子件单位统计数量。',
    'component',
    'parent',
    'item warehouse businessType',
    qty('qty', '子件数量'),
    inspect(
      'parent item warehouse unit',
      '关键项已填',
      '主件、子件、仓库或单位待核',
    ),
  ),
  count(
    'count-difference',
    '账实差异核对',
    '先逐行比较实盘与账存，再检查该差额是否等于盘盈减盘亏。',
    'count',
    'status',
    'warehouse item state lot plan unit',
    lines,
    verifyCount,
  ),
  count(
    'count-batches',
    '批次盘点偏差',
    '按仓库和批号核对实盘数量差异，按差异绝对值统计核对工作量。',
    'count',
    'warehouse',
    'item state lot plan',
    qty('calculated', '绝对差异量'),
    review(
      'book actual',
      (r) => {
        const a = numeric(r, 'actual'),
          b = numeric(r, 'book');
        if (a === null || b === null) return missing();
        return result(
          a === b ? '账实相符' : '存在差异',
          a !== b,
          Math.abs(a - b),
        );
      },
      '差异绝对值',
    ),
  ),
  count(
    'gain',
    '盘盈单复核',
    '比较实盘减账存与盘盈单数量，按盘盈入账单据逐条复核。',
    'gain',
    'warehouse',
    'item lot',
    qty('qty', '盘盈数量'),
    postedCount(true),
  ),
  count(
    'loss',
    '盘亏单复核',
    '比较账存减实盘与盘亏单数量，按盘亏单据逐条复核。',
    'loss',
    'warehouse',
    'item lot',
    qty('qty', '盘亏数量'),
    postedCount(false),
  ),
  count(
    'count-adjust',
    '盘盈盘亏方向对照',
    '将盘盈记为正方向，盘亏记为负方向。按物料和单位比较净调整，不再叠加盘点作业记录。',
    ['gain', 'loss'],
    'item',
    'warehouse lot qty',
    qty('calculated', '净调整量'),
    review(
      'qty',
      (r, _d, _h, s) => {
        const n = numeric(r, 'qty');
        return n === null
          ? missing()
          : n < 0
            ? result('反向数量另核', true, null)
            : result(
                s === 'gain' ? '盘盈方向' : '盘亏方向',
                false,
                s === 'gain' ? n : -n,
              );
      },
      '方向数量',
    ),
  ),
];
