import type { Sheet } from '@/lib/excelLayout';
import {
  actionLabels,
  statusText,
  verifiedItem,
  type OrderBatch,
} from '../orders/batches';
import { ticketRow } from './ticket';
import {
  dayText,
  defaults,
  fields,
  isPriced,
  formatOrigin,
  money,
  num,
  scenarios,
} from './model';
import { calcPrice, priceTotals } from './pricing';

// 使用批次内冻结的价格、来源和汇率编码，不能用今天的资料替代历史单据。
export function batchTrace(batch: OrderBatch) {
  const t = batch.center;
  if (!t) throw new Error('旧版快捷批次不含下单快照');
  const d = t.draft;
  const { charges } = priceTotals(d.rows, defaults());
  const priced = isPriced(d.scenario);
  return batch.items.flatMap((item, i) =>
    item.lines.map((line, j) => {
      const r = ticketRow(t, line),
        p = calcPrice(r),
        bill = item.bills[0];
      const sources = t.sources[line.sourceRow - 1].map((index) => ({
        index: index + 1,
        row: d.rows[index],
        reference: t.reference[index],
        freight: charges.get(d.rows[index].id) ?? 0,
      }));
      const freight = money(sources.reduce((s, k) => s + k.freight, 0));
      const usage = !priced
        ? '仅供本机参考'
        : r.priceSource === '临时估价'
          ? '临时估价，不计金额'
          : batch.kind === 'purchase'
            ? '订单含税货款'
            : '申请估价';
      return {
        group: i + 1,
        line: j + 1,
        status: statusText(item),
        bill: bill?.billNo,
        id: bill?.billId,
        entry: item.entries?.[j],
        r,
        p,
        freight,
        sources,
        usage,
        erpCurrency: priced
          ? t.currencies.find((v) => v.currency === r.currency)?.erp ||
            r.currency
          : undefined,
        verified: verifiedItem(item) ? '已核实' : '待核实',
      };
    }),
  );
}
export function receiptSheets(batch: OrderBatch): Sheet[] {
  const t = batch.center;
  if (!t) throw new Error('此批次没有下单快照');
  const trace = batchTrace(batch),
    d = t.draft;
  const [label, , form] = scenarios[d.scenario];
  return [
    {
      name: '批次说明',
      role: 'guide',
      rows: [
        ['项目', '快照内容'],
        ['名称', d.title],
        ['场景', label],
        ['目标表单', form],
        ['单据类型', t.billType || '随表单'],
        ['批次编号', batch.id],
        ['经办人', batch.operator],
        ['组织内码', t.org],
        ['业务日', t.day],
        ['版本', d.rev],
        ['在线核验', t.checked],
        ['主管复核', t.approval?.id || '未要求'],
        ['采购依据', d.comment],
        ['数量', d.rows.length + ' 行原始需求，分单后 ' + trace.length + ' 行'],
        [
          '范围',
          '本机批次含未发送、失败和待核实明细。以单号、回读结果和处理状态为准。',
        ],
        [
          '金额口径',
          '按冻结单价、数量计算。运费仅用于本地预算。申请估价、临时估价及参考价均不能作为采购成交额。',
        ],
        ['版本标识', t.fingerprint],
      ],
    },
    {
      name: '批次明细',
      rows: [
        [
          '组号',
          '行号',
          '单据编号',
          '单据内码',
          '分录内码',
          '处理状态',
          '回读',
          '物料编码',
          '物料名称',
          '规格',
          '供应商编码',
          '采购员编码',
          '部门编码',
          '仓库编码',
          '交货日期',
          '数量',
          '单位编码',
          '币别',
          '金蝶币别编码',
          '口径',
          '含税单价',
          '未税单价',
          '税率',
          '含税金额',
          '分配运费',
          '价格来源',
          '价格依据',
          '定价说明',
          '来源行数',
        ],
        ...trace.map((v) => [
          v.group,
          v.line,
          v.bill,
          v.id,
          v.entry,
          v.status,
          v.verified,
          v.r.material,
          v.r.name,
          v.r.spec,
          v.r.supplier,
          v.r.buyer,
          v.r.department,
          v.r.warehouse,
          dayText(v.r.due),
          num(v.r.qty),
          v.r.unit,
          v.r.currency,
          v.erpCurrency,
          v.usage,
          v.p?.gross ??
            (v.r.priceSource === '临时估价' ? num(v.r.price) : undefined),
          v.p?.net,
          v.p?.tax,
          v.p?.amount,
          v.p ? v.freight : undefined,
          v.r.price ? v.r.priceSource : '',
          v.r.priceRef,
          v.r.priceNote,
          v.sources.length,
        ]),
      ],
      columns: Array.from({ length: 29 }, (_, i) =>
        i === 22 ? { format: 'tax' } : {},
      ),
    },
    {
      name: '原始分配',
      rows: [
        [
          '组号',
          '目标行号',
          '原始行号',
          '单据编号',
          '分录内码',
          '来源位置',
          '来源单号',
          '来源分录内码',
          '需求标识',
          '物料编码',
          '供应商编码',
          '数量',
          '单位编码',
          '币别',
          '上次含税单价',
          '分配运费',
          '优先级',
          '责任人',
          '业务说明',
          '备注',
          '修改字段',
        ],
        ...trace.flatMap((v) =>
          v.sources.map(({ row: r, index, reference, freight }) => [
            v.group,
            v.line,
            index,
            v.bill,
            v.entry,
            formatOrigin(r.origin),
            r.ref || r.origin.ref,
            r.entry || r.origin.entry,
            r.demand,
            r.material,
            r.supplier,
            num(r.qty),
            r.unit,
            r.currency,
            reference,
            freight,
            r.priority,
            r.assignee,
            r.reason,
            r.remark,
            r.edited.map((k) => fields[k]).join('、'),
          ]),
        ),
      ],
    },
    {
      name: '风险与复核',
      rows: [['序号', '已确认风险'], ...t.risks.map((r, i) => [i + 1, r])],
    },
    {
      name: '更正记录',
      rows: [
        ['时间', '经办人', '操作', '明细标识', '字段', '修改前', '修改后'],
        ...d.edits.map((v) => [
          v.at,
          v.actor,
          v.description,
          v.row,
          v.field,
          v.before,
          v.after,
        ]),
      ],
    },
    {
      name: '操作记录',
      rows: [
        ['组号', '操作编号', '开始时间', '结束时间', '操作', '结果', '说明'],
        ...batch.items.flatMap((v, i) =>
          v.attempts.map((a) => [
            i + 1,
            a.id,
            a.at,
            a.finishedAt,
            actionLabels[a.action],
            {
              done: '成功',
              sending: '处理中',
              failed: '失败',
              ready: '未发送',
              unknown: '待核实',
              replanned: '已转草稿',
            }[a.result],
            a.message,
          ]),
        ),
      ],
    },
  ];
}
