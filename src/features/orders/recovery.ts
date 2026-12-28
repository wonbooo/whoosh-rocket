import {
  actionLabels,
  pendingVerification,
  stageLabels,
  statusText,
  type BatchItem,
  type OrderBatch,
} from './batches';
import { batchLabels } from './types';
import type { Sheet } from '../office/files';
export const buckets = [
  '待核实',
  '待回读',
  '明确失败',
  '处理中',
  '未发送',
  '已核对',
  '转新草稿',
] as const;
export function recoveryStage(i: BatchItem): (typeof buckets)[number] {
  if (i.status === 'sending') return '处理中';
  if (i.status === 'unknown') return '待核实';
  if (pendingVerification(i)) return '待回读';
  if (i.status === 'failed') return '明确失败';
  if (i.status === 'ready') return '未发送';
  if (i.status === 'replanned') return '转新草稿';
  return '已核对';
}
function next(i: BatchItem) {
  switch (recoveryStage(i)) {
    case '待核实':
      return i.action === 'push'
        ? '核对源单和所有下推目标单号，严禁重复下推'
        : '按原单回读并逐行对照，查不到单据也不能据此判定失败';
    case '待回读':
      return '对照组织、供应商、仓库、数量与交期后再继续';
    case '明确失败':
      return '核对失败原因与本次操作，在原批次处理明确失败的分组';
    case '处理中':
      return '等待回执，避免重复操作';
    case '未发送':
      return '回原批次复核，确认是否仍需执行';
    case '转新草稿':
      return '已转入新草稿，原分组已停止';
    case '已核对':
      return i.stage === 'pushed' ? '已登记目标单号' : '查看回读信息和后续进度';
  }
}
export function recoveryRows(batches: OrderBatch[]) {
  return batches
    .flatMap((batch) =>
      batch.items.map((item, index) => {
        const last = item.attempts.at(-1);
        const time = last?.finishedAt || last?.at || batch.createdAt;
        return {
          item,
          batch,
          index,
          time,
          stage: recoveryStage(item),
          action: actionLabels[item.action],
          state: statusText(item),
          tip: next(item),
          link:
            '/batches/' +
            encodeURIComponent(batch.id) +
            '?group=' +
            (index + 1),
          supplier: item.lines[0].supplier,
          numbers: [...item.bills, ...(item.candidates ?? [])]
            .map((v) => v.billNo || v.billId)
            .concat(item.targetBills ?? [])
            .join('、'),
        };
      }),
    )
    .sort(
      (a, b) =>
        buckets.indexOf(a.stage) - buckets.indexOf(b.stage) ||
        a.time.localeCompare(b.time),
    );
}
export type Recovery = ReturnType<typeof recoveryRows>[number];
export function recoverySheets(items: Recovery[]): Sheet[] {
  return [
    {
      name: '回执核对清单',
      rows: [
        [
          '批次',
          '分组',
          '业务',
          '文件',
          '经办',
          '最后操作',
          '供应商',
          '状态',
          '操作',
          '单号或候选',
          '行数',
          '处理建议',
          '回执说明',
        ],
        ...items.map((r) => [
          r.batch.id,
          r.index + 1,
          batchLabels[r.batch.kind].form,
          r.batch.filename,
          r.batch.operator,
          r.time,
          r.supplier,
          r.state,
          r.action,
          r.numbers,
          r.item.lines.length,
          r.tip,
          r.item.message,
        ]),
      ],
    },
    {
      name: '分组明细',
      rows: [
        ['批次', '分组', '源行', '物料编码', '数量', '单位', '仓库', '阶段'],
        ...items.flatMap((r) =>
          r.item.lines.map((v) => [
            r.batch.id,
            r.index + 1,
            v.sourceRow,
            v.materialNumber,
            v.qty,
            v.unit,
            v.warehouse,
            stageLabels[r.item.stage],
          ]),
        ),
      ],
    },
    {
      name: '尝试记录',
      rows: [
        ['批次', '分组', '请求编号', '开始', '结束', '操作', '结果', '说明'],
        ...items.flatMap((r) =>
          r.item.attempts.map((v) => [
            r.batch.id,
            r.index + 1,
            v.id,
            v.at,
            v.finishedAt,
            actionLabels[v.action],
            v.result,
            v.message,
          ]),
        ),
      ],
    },
  ];
}
