export const operations = {
  availability: [
    '库存可用量分析',
    '逐条核对库存、预留和限制数量，定位需要回到金蝶确认的差异。',
  ],
  replenishment: [
    '智能补货建议',
    '根据消耗、在途、安全库存和采购周期测算缺口。结果仅供计划讨论。',
  ],
  aging: [
    '库龄与呆滞库存',
    '用期初和出入库流水还原先进先出剩余层，识别长期未动用的库存。',
  ],
  warehouse: ['3D 仓库', '按仓库和货位浏览库存分布，点选货架查看物料与异常。'],
  procurement: [
    '采购全链路',
    '从采购订单出发，核对申请、收料、入库、退料、应付和付款。',
  ],
  supplierRisk: [
    '供应商异常诊断',
    '汇集交期、检验、退料和采购价格的异常，按供应商追溯原单。',
  ],
  deviations: [
    '采购价格异常',
    '将实际含税成交价与同品历史、有效报价和合同价分别比较。',
  ],
  network: [
    '业务关系图谱',
    '选择供应商、物料或采购订单，展开对应交易和异常明细。',
  ],
} as const;
export type Operation = keyof typeof operations;
export function operationId(value: string): Operation | undefined {
  return Object.keys(operations).find((k) => k === value) as
    Operation | undefined;
}
export const family = (id: Operation) =>
  id === 'procurement'
    ? 'chain'
    : ['availability', 'replenishment', 'aging', 'warehouse'].includes(id)
      ? 'inventory'
      : 'trade';
export type Family = ReturnType<typeof family>;
