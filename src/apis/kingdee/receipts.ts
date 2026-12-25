import { responseStatuses } from './utils';
export interface CreatedBill {
  key: string;
  billNo: string;
  billId: string;
  supplier: string;
}
export function toKingdeeDate(ymd: string): string {
  return ymd.replaceAll('/', '-');
}

export function readSaveOutcome(data: unknown) {
  const statuses = [...responseStatuses(data)];
  // 转换成功可能只生成草稿。不能把转换内码和最终保存单号拼起来。
  const conversions = [...responseStatuses(data, 'ConvertResponseStatus')];
  const numbers: string[] = [],
    ids: string[] = [],
    messages: string[] = [];
  let success = statuses.length > 0;
  for (const status of statuses) {
    if (status.IsSuccess !== true) success = false;
    for (const entity of status.SuccessEntitys ?? []) {
      const number = String(entity.Number ?? '').trim(),
        id = String(entity.Id ?? '').trim();
      if (!number && !id) continue;
      // 保留空位，不能对两列分别过滤后按下标拼接。
      numbers.push(number);
      ids.push(id);
    }
    for (const error of status.Errors ?? []) {
      success = false;
      messages.push(
        [error.FieldName, error.Message || '操作失败']
          .filter(Boolean)
          .join(' '),
      );
    }
  }
  for (const conversion of conversions) {
    if (conversion.IsSuccess !== true || conversion.Errors?.length) {
      success = false;
      messages.push(
        ...(conversion.Errors ?? []).map((e) => e.Message || '转换失败'),
      );
    }
  }
  const mixed =
    !success &&
    (numbers.length > 0 ||
      [...statuses, ...conversions].some(
        (s) => s.IsSuccess === true || s.SuccessEntitys?.length,
      ));
  const message = success
    ? ''
    : (mixed ? '部分成功，需核实原单。' : '') +
      (messages.join('，') ||
        (statuses.length ? '操作失败' : '金蝶未返回保存结果'));
  return { success, numbers, ids, message };
}

export function isCertainRejection(data: unknown) {
  const statuses = [...responseStatuses(data)];
  return (
    statuses.length > 0 &&
    [...statuses, ...responseStatuses(data, 'ConvertResponseStatus')].every(
      (s) => s.IsSuccess === false && !s.SuccessEntitys?.length,
    )
  );
}
export function conversionCandidates(
  data: unknown,
  supplier: string,
): CreatedBill[] {
  return [...responseStatuses(data, 'ConvertResponseStatus')].flatMap(
    (status, i) =>
      (status.SuccessEntitys ?? [])
        .map((entity, j) => ({
          key: 'conversion-' + i + '-' + j,
          billId: String(entity.Id ?? '').trim(),
          billNo: String(entity.Number ?? '').trim(),
          supplier,
        }))
        .filter((b) => b.billId || b.billNo),
  );
}
export interface PlaceOrderGroupResult {
  supplier: string;
  billNos: string[];
  billIds: string[];
}

export interface PlaceOrderResult {
  succeeded: PlaceOrderGroupResult[];
  failed: {
    supplier: string;
    message: string;
    unknown?: boolean;
    candidates?: CreatedBill[];
  }[];
}

export type SaveFn = (model: Record<string, unknown>) => Promise<unknown>;
export async function saveGroups<T>(
  groups: { supplier: string; rows: T[] }[],
  build: (rows: T[]) => Record<string, unknown>,
  save: SaveFn,
): Promise<PlaceOrderResult> {
  const succeeded: PlaceOrderResult['succeeded'] = [],
    failed: PlaceOrderResult['failed'] = [];
  // 所有表头与明细先校验，再开始联网。
  const plans = groups.map((g) => ({
    supplier: g.supplier,
    model: build(g.rows),
  }));
  for (const { supplier, model } of plans) {
    try {
      const data = await save(model);
      const outcome = readSaveOutcome(data);
      if (outcome.success && outcome.numbers.length) {
        succeeded.push({
          supplier,
          billNos: outcome.numbers,
          billIds: outcome.ids,
        });
      } else {
        const candidates = [
          ...flattenCreatedBills([
            { supplier, billNos: outcome.numbers, billIds: outcome.ids },
          ]),
          ...conversionCandidates(data, supplier),
        ];
        failed.push({
          supplier,
          message: outcome.message || '缺少单据标识，请核实',
          unknown: !isCertainRejection(data),
          ...(candidates.length ? { candidates } : {}),
        });
      }
    } catch (error) {
      failed.push({
        supplier,
        message: error instanceof Error ? error.message : '下单结果未知',
        unknown: true,
      });
    }
  }
  return { succeeded, failed };
}
export function flattenCreatedBills(
  succeeded: PlaceOrderGroupResult[],
): CreatedBill[] {
  const bills: CreatedBill[] = [];
  for (const group of succeeded) {
    const count = Math.max(group.billNos.length, group.billIds.length);
    for (let index = 0; index < count; index += 1) {
      const billNo = group.billNos[index] ?? '';
      const billId = group.billIds[index] ?? '';
      if (!billNo && !billId) {
        continue;
      }
      bills.push({
        key: `${group.supplier}-${billNo || billId}-${index}`,
        billNo,
        billId,
        supplier: group.supplier,
      });
    }
  }
  return bills;
}

export type BillAction = 'submit' | 'audit' | 'push';

export interface BillOperators {
  submit: (numbers: string, ids: string) => Promise<unknown>;
  audit: (numbers: string, ids: string) => Promise<unknown>;
  push: (numbers: string, ids: string) => Promise<unknown>;
}

export async function operateBills(
  action: BillAction,
  bills: CreatedBill[],
  operators: BillOperators,
) {
  if (bills.length === 0) {
    return { success: false, message: '请先勾选订单' };
  }
  if (
    bills.some(
      (b) => (!b.billNo && !b.billId) || /[,\r\n]/.test(b.billNo + b.billId),
    ) ||
    (bills.some((b) => !b.billId) && bills.some((b) => !b.billNo)) ||
    [bills.map((b) => b.billNo), bills.map((b) => b.billId)].some(
      (list) =>
        new Set(list.filter(Boolean)).size !== list.filter(Boolean).length,
    )
  ) {
    return {
      success: false,
      message: '单号或内码重复、缺失或有歧义，请逐单核对',
    };
  }
  const numbers = bills.every((b) => b.billNo)
    ? bills.map((b) => b.billNo).join(',')
    : '';
  const ids = bills.every((b) => b.billId)
    ? bills.map((b) => b.billId).join(',')
    : '';
  const data = await operators[action](numbers, ids);
  const outcome = readSaveOutcome(data);
  const candidates =
    action === 'push'
      ? [
          ...flattenCreatedBills([
            {
              supplier: bills[0].supplier,
              billNos: outcome.numbers,
              billIds: outcome.ids,
            },
          ]),
          ...conversionCandidates(data, bills[0].supplier),
        ]
      : [];
  if (
    action !== 'push' &&
    outcome.success &&
    outcome.numbers.some((no, index) => {
      const id = outcome.ids[index];
      return !bills.some(
        (b) =>
          (!no || !b.billNo || b.billNo === no) &&
          (!id || !b.billId || b.billId === id) &&
          ((no && no === b.billNo) || (id && id === b.billId)),
      );
    })
  )
    return {
      ...outcome,
      success: false,
      unknown: true,
      message: '操作回执与原单标识不一致，请核实结果',
    };
  return {
    ...outcome,
    candidates,
    unknown: !outcome.success && !isCertainRejection(data),
  };
}
