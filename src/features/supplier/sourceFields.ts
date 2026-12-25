import type { FieldCatalog } from '@/features/analysis/catalog';
import {
  orgFilter,
  sourceFor,
  type OrganizationScope,
} from '@/features/analysis/sourceRules';
import { compileFilters } from '@/features/analysis/model';

export interface SupplierIdentity {
  supplierNumber?: string;
  orgId?: string;
}
export interface SourceIdentityFields {
  supplier?: string;
  supplierNumber?: string;
  orgId?: string;
  currency?: string;
  cancelStatus?: string;
}
export function catalogKey(catalog: FieldCatalog, key: string) {
  return catalog.fields.find((f) => f.key.toUpperCase() === key.toUpperCase())
    ?.key;
}
export function identityFields(catalog: FieldCatalog): SourceIdentityFields {
  const source = sourceFor(catalog.formId);
  const org = source && catalogKey(catalog, source.purchase);
  const supplier = catalogKey(catalog, 'FSupplierId');
  const currency = catalogKey(catalog, 'FSettleCurrId');
  const cancel = catalogKey(catalog, 'FCancelStatus');
  return {
    ...(supplier
      ? { supplier: supplier + '.FName', supplierNumber: supplier + '.FNumber' }
      : {}),
    ...(org ? { orgId: org } : {}),
    ...(currency ? { currency: currency + '.FNumber' } : {}),
    ...(cancel ? { cancelStatus: cancel } : {}),
  };
}
export function supplierLabel(
  name: string,
  { supplierNumber, orgId }: SupplierIdentity,
) {
  if (!supplierNumber) return name;
  return (
    (name || '未命名供应商') +
    ' · ' +
    supplierNumber +
    (orgId ? ' / ' + orgId : '')
  );
}

type NamedSupplier = SupplierIdentity & { supplier?: string };

/** 同一批查询里名称可能发生变更。只在组织和供应商编码均一致时共用展示名。 */
export function supplierDirectory(...groups: NamedSupplier[][]) {
  const labels = new Map<string, string>();
  const id = ({ orgId, supplierNumber }: SupplierIdentity) =>
    orgId && orgId !== '0' && supplierNumber
      ? JSON.stringify([orgId, supplierNumber])
      : undefined;
  for (const rows of groups)
    for (const row of rows) {
      const key = id(row);
      if (key && row.supplier && !labels.has(key))
        labels.set(key, row.supplier);
    }
  return <T extends NamedSupplier>(row: T): T => {
    const key = id(row);
    const supplier = key && labels.get(key);
    return supplier && supplier !== row.supplier ? { ...row, supplier } : row;
  };
}

export function approvedFilter(
  formId: string,
  cancelStatus?: string,
  scope?: OrganizationScope,
) {
  return [
    "FDocumentStatus = 'C'",
    cancelStatus ? `${cancelStatus} = 'A'` : '',
    compileFilters(orgFilter(formId, scope)),
  ]
    .filter(Boolean)
    .join(' AND ');
}

export function sourceEntry(catalog: FieldCatalog, entity?: string) {
  const entry = catalog.fields.find(
    (f) => f.entity === entity && /(^|_)FEntryID$/i.test(f.key),
  );
  if (entry && /_FEntryID$/i.test(entry.key)) return entry.key;
  if (entity && entity.toUpperCase() !== 'FBILLHEAD')
    return entity + '_FEntryID';
  return sourceFor(catalog.formId)?.entry;
}
