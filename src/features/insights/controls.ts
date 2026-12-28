import type { Line } from './lines';
import type { Subject } from './registry';
import { distance } from './dates';

const clean = (x: number) => Number(x.toPrecision(14));
const stageLabel: Record<string, string> = {
  '1': '计划',
  '2': '计划确认',
  '3': '下达',
  '5': '完工',
};
const pickingLabel: Record<string, string> = {
  '1': '未领料',
  '2': '部分领料',
  '3': '全部领料',
  '4': '超额领料',
};

export function stockConstraint(
  qty?: number,
  locked?: number,
  available?: number,
  state?: string,
) {
  if (qty != null && locked != null && locked > qty) return '预留超过账面';
  if (
    [qty, locked, available].some(
      (v) => v != null && (!Number.isFinite(v) || v < 0),
    )
  )
    return '库存或预留需核实';
  if (
    (available ?? 0) > 1e-7 &&
    /^(冻结|待检|不合格|禁用|不可用|隔离|报废)/.test(state?.trim() ?? '')
  )
    return '限制状态下仍有可用量';
  return '';
}
export function inventoryValues(row: Line) {
  const book =
    row.qty == null || row.reserved == null
      ? undefined
      : row.qty - row.reserved;
  const delta =
    book == null || row.available == null
      ? undefined
      : clean(book - row.available);
  const issue =
    delta == null || !Number.isFinite(delta)
      ? '缺少库存核对字段'
      : Math.abs(delta) > 1e-7
        ? '来源可用量与账面减预留不一致'
        : stockConstraint(row.qty, row.reserved, row.available, row.stockState);
  return { book: book == null ? undefined : clean(book), delta, issue };
}

export function inventoryCheck(row: Line) {
  return inventoryValues(row).issue;
}

export function stockGroup(
  rows: Line[],
  threshold: number | undefined,
  estimate: boolean,
) {
  const total = (k: 'qty' | 'available' | 'reserved') =>
    rows.some((r) => r[k] == null)
      ? undefined
      : clean(rows.reduce((a, r) => a + r[k]!, 0));
  const qty = total('qty'),
    available = total('available'),
    reserved = total('reserved');
  const states = Array.from(
    new Set(rows.map((r) => r.stockState).filter(Boolean)),
  ).join('、');
  const unreliable = rows.some((r) => !!inventoryCheck(r));
  const base = estimate
    ? qty == null ||
      reserved == null ||
      rows.some(
        (r) => !!stockConstraint(r.qty, r.reserved, r.available, r.stockState),
      )
      ? undefined
      : clean(qty - reserved)
    : unreliable
      ? undefined
      : available;
  const balance =
    base == null || threshold == null
      ? undefined
      : Math.max(0, clean(threshold - base));
  const status =
    base == null
      ? '可用量待核对'
      : threshold == null
        ? '待配置'
        : (estimate ? '试算 · ' : '') + (balance! > 0 ? '需补货' : '充足');
  return {
    qty,
    available,
    reserved,
    threshold,
    balance,
    status,
    stockState: states || undefined,
  };
}

// 口径冲突只标记，不能用本地推算覆盖来源字段。
export function discrepancy(id: Subject, r: Line) {
  if (id === 'stock') return inventoryCheck(r);
  if (id === 'payable' || id === 'receivable') {
    if (r.scheduled == null || r.settled == null || r.amount == null)
      return '分期核对字段不全';
    if (Math.abs(r.scheduled - r.settled - r.amount) >= 0.005)
      return '分期金额减已核销与未核销余额不符';
  }
  if (id === 'packages' || id === 'subcontract' || id === 'feeding') {
    if (r.stocked == null || r.qty == null || r.balance == null)
      return '入库核对字段不全';
    if (Math.abs(r.qty - r.stocked - r.balance) > 1e-7)
      return '数量减已入库与未入库不符';
  }
  if (
    id === 'requests' &&
    r.ordered != null &&
    r.balance != null &&
    r.qty != null
  ) {
    if (Math.abs(r.qty - r.ordered - r.balance) > 1e-7)
      return '申请减订单与剩余量不符';
    if (r.inProcess != null && Math.abs(r.ordered - r.inProcess) > 1e-7)
      return '订单量与关联量不同';
  }
  if (
    id === 'quality' &&
    r.good != null &&
    r.bad != null &&
    r.inspected != null &&
    Math.abs(r.good + r.bad - r.inspected) > 1e-7
  )
    return '合格与不合格合计不等于检验量';
  return '';
}

export function businessLine(
  id: Subject,
  r: Line,
  today: string,
): Line | undefined {
  const check = discrepancy(id, r);
  switch (id) {
    case 'subcontract':
    case 'feeding': {
      const code = r.stage ?? '';
      if (code === '6' || code === '7' || (id === 'feeding' && code === '5'))
        return;
      const stage = stageLabel[code];
      if (!stage)
        throw new Error('无法识别委外业务状态，请核对对应分录的状态字段');
      const picking =
        id === 'feeding'
          ? (pickingLabel[r.picking ?? ''] ?? '领料状态待核对')
          : undefined;
      if (
        id === 'subcontract' &&
        code === '5' &&
        r.balance != null &&
        r.balance <= 0 &&
        !check
      )
        return;
      const status = check
        ? '数量待核对'
        : id === 'feeding'
          ? picking
          : code === '5'
            ? '完工待入库'
            : (r.balance ?? 0) <= 0
              ? '已入库待完工'
              : '未完工';
      return { ...r, stage, picking, status };
    }
    case 'packages': {
      const flag = r.stage?.toLowerCase();
      const stage =
        flag == null
          ? undefined
          : ['true', '1'].includes(flag)
            ? '已标记提交'
            : ['false', '0'].includes(flag)
              ? '未标记提交'
              : '需核对';
      return {
        ...r,
        stage,
        status: check
          ? '数量待核对'
          : (r.inProcess ?? 0) > 0
            ? '入库中'
            : (r.stocked ?? 0) > 0
              ? '部分入库'
              : '待入库',
      };
    }
    case 'requests':
      return {
        ...r,
        status: check
          ? '转单待核对'
          : (r.ordered ?? 0) > 0
            ? '部分转单'
            : '未转单',
      };
    case 'receipts': {
      const balance = clean(r.qty! - r.stocked!);
      if (balance <= 0) return;
      return {
        ...r,
        balance,
        duration: Math.max(0, distance(today, r.date)),
        status:
          r.returned || r.bad
            ? '退拒待核对'
            : r.stocked
              ? '部分入库'
              : '待入库',
      };
    }
    case 'expiry': {
      const duration = distance(r.due!, today);
      return {
        ...r,
        duration,
        status:
          duration < 0
            ? '已过期'
            : duration === 0
              ? '今天到期'
              : duration < 7
                ? '七天内到期'
                : duration < 30
                  ? '三十天内到期'
                  : '后续到期',
      };
    }
    case 'receivable':
    case 'payable':
      return {
        ...r,
        status: check
          ? '分期待核对'
          : r.due! < today
            ? '已逾期'
            : r.due === today
              ? '今天到期'
              : '未到期',
      };
    default:
      return r;
  }
}
