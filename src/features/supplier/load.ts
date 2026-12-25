import type { OrganizationScope } from '@/features/analysis/sourceRules';
import {
  approvedFilter,
  catalogKey,
  identityFields,
  supplierLabel,
} from './sourceFields';
import { sourceDay, sourceQuantity } from './sourceValues';
import { completeQuery, queryGuard } from '@/apis/kingdee/pagination';
import { kingdeeApi } from '@/apis/kingdee/api';
import { buildDateFilter, iterDateChunks } from '@/apis/kingdee/utils';
import { parseCatalog } from '@/features/analysis/catalog';
import { queryRange, type InspectLine } from '@/features/supplier/aggregate';
import {
  resolveInspectFields,
  type InspectFields,
} from '@/features/supplier/fields';

const FORM_ID = 'QM_InspectBill';

function isComplete(fields: Partial<InspectFields>): fields is InspectFields {
  return Boolean(
    fields.date &&
    fields.supplier &&
    fields.materialName &&
    fields.materialNumber &&
    fields.qualified &&
    fields.arrival &&
    fields.remark,
  );
}

function fieldKeyList(fields: InspectFields): string[] {
  const keys = [
    fields.date,
    fields.supplier,
    supplierNumberKey(fields.supplier),
    fields.materialName,
    fields.materialNumber,
    fields.qualified,
    fields.arrival,
    fields.remark,
    fields.unit ?? '',
    fields.entryId ?? '',
  ];
  return keys.filter(
    (key, index) => key.length > 0 && keys.indexOf(key) === index,
  );
}

function supplierNumberKey(nameKey: string): string {
  return nameKey.endsWith('.FName')
    ? `${nameKey.slice(0, -'.FName'.length)}.FNumber`
    : '';
}

function cellAt(row: unknown, key: string, index: number): unknown {
  if (Array.isArray(row)) {
    return row[index];
  }
  if (!row || typeof row !== 'object') {
    return undefined;
  }
  const record = row as Record<string, unknown>;
  const aliases = [key, key.replaceAll('.', '_')];
  for (const alias of aliases) {
    if (Object.prototype.hasOwnProperty.call(record, alias)) {
      return record[alias];
    }
  }
  let current: unknown = record;
  for (const part of key.split('.')) {
    if (!current || typeof current !== 'object' || Array.isArray(current)) {
      return undefined;
    }
    current = (current as Record<string, unknown>)[part];
  }
  return current;
}

function localizedText(value: unknown): string | null {
  if (!Array.isArray(value)) {
    return null;
  }
  const entries = value.filter(
    (item): item is { Key?: unknown; Value?: unknown } =>
      Boolean(item) && typeof item === 'object' && 'Value' in item,
  );
  const preferred = entries.find((item) => item.Key === 2052) ?? entries[0];
  if (!preferred) {
    return null;
  }
  return preferred.Value == null ? '' : String(preferred.Value);
}

function asText(value: unknown): string {
  if (value == null) {
    return '';
  }
  const localized = localizedText(value);
  if (localized != null) {
    return localized;
  }
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const name = record.FName ?? record.Name ?? record.FNumber ?? record.Number;
    return name == null ? '' : asText(name);
  }
  return String(value);
}

function toInspectLine(
  row: unknown,
  fields: InspectFields,
  keys: string[],
  orgKey?: string,
  unqualifiedKey?: string,
): InspectLine {
  const read = (key: string) => cellAt(row, key, keys.indexOf(key));
  const date = sourceDay(asText(read(fields.date)));
  const month = date.slice(0, 7);
  if (!month) throw new Error('检验数据不完整，日期无效。');
  const supplierName = asText(read(fields.supplier)).trim();
  const supplierNumber = asText(
    read(supplierNumberKey(fields.supplier)),
  ).trim();
  if (!supplierName && !supplierNumber)
    throw new Error('检验数据不完整，供应商缺失。');
  const qualifiedQty = sourceQuantity(read(fields.qualified), '检验合格');
  const arrivalQty = sourceQuantity(read(fields.arrival), '检验');
  if (qualifiedQty < 0 || arrivalQty < 0 || qualifiedQty > arrivalQty)
    throw new Error(
      '检验数据不完整，数量为负或合格数超过检验数，请核对金蝶分录。',
    );
  const orgId = orgKey ? asText(read(orgKey)).trim() : undefined;
  if (unqualifiedKey) {
    const rejected = sourceQuantity(read(unqualifiedKey), '检验不合格');
    if (rejected < 0 || Math.abs(qualifiedQty + rejected - arrivalQty) > 1e-7)
      throw new Error('合格数与不合格数之和不等于检验数量，请核对检验分录。');
  }
  return {
    date,
    orgId,
    supplierNumber,
    supplier: supplierLabel(supplierName, { supplierNumber, orgId }),
    materialNumber: asText(read(fields.materialNumber)).trim(),
    materialName: asText(read(fields.materialName)).trim(),
    month,
    qualifiedQty,
    arrivalQty,
    remark: asText(read(fields.remark)).trim(),
    ...(fields.unit ? { unit: asText(read(fields.unit)).trim() } : {}),
    ...(fields.entryId ? { entryId: asText(read(fields.entryId)).trim() } : {}),
    ...(keys.includes('FBillNo')
      ? { billNo: asText(read('FBillNo')).trim() }
      : {}),
  };
}

export async function loadInspectLines(
  today: Date,
  signal?: AbortSignal,
  scope?: OrganizationScope,
): Promise<InspectLine[]> {
  const guard = queryGuard(signal);
  const catalog = parseCatalog(
    FORM_ID,
    await kingdeeApi.queryMetadata(FORM_ID, signal),
  );
  guard();
  const { fields, missing } = resolveInspectFields(catalog);
  if (!isComplete(fields)) {
    throw new Error(`检验单缺少字段：${missing.join('、')}`);
  }

  const range = queryRange(today);
  const identity = identityFields(catalog);
  const rejected = catalogKey(catalog, 'FUnqualifiedQty');
  const keys = fieldKeyList(fields);
  for (const key of [
    'FID',
    catalogKey(catalog, 'FBillNo'),
    identity.orgId,
    rejected,
  ])
    if (key && !keys.includes(key)) keys.push(key);
  const fieldKeys = keys.join(',');
  const rows: unknown[] = [];
  const check = queryGuard(signal);
  for (const [from, to] of iterDateChunks(
    range.dateFrom,
    range.dateTo,
    'month',
  )) {
    check();
    rows.push(
      ...(await queryChunk(
        buildDateFilter(
          fields.date,
          from,
          to,
          approvedFilter(FORM_ID, identity.cancelStatus, scope),
        ),
        fieldKeys,
        signal,
      )),
    );
  }

  const day = [
    today.getFullYear(),
    String(today.getMonth() + 1).padStart(2, '0'),
    String(today.getDate()).padStart(2, '0'),
  ].join('-');
  return rows
    .map((row) => toInspectLine(row, fields, keys, identity.orgId, rejected))
    .filter((l) => !l.date || l.date <= day);
}

async function queryChunk(
  filterString: string,
  fieldKeys: string,
  signal?: AbortSignal,
): Promise<unknown[]> {
  return completeQuery(
    (p) => kingdeeApi.queryBill(p),
    FORM_ID,
    filterString,
    fieldKeys,
    signal,
  );
}
