import { freshReads } from '@/apis/kingdee/readPool';
import { businessDay } from '@/lib/businessDate';
import { z } from 'zod';
import {
  businessLineKey,
  orderGuard,
  verifyProtection,
} from '../team/orderGuard';
import { sendTeam } from '../team/client';
import { kingdeeApi } from '@/apis/kingdee/api';
import { assertGeneration, useKingdeeStore } from '@/store/useKingdeeStore';
import { parseCatalog } from '../analysis/catalog';
import { useOffice } from '../office/book';
import { summarizeVendors } from '../management/vendors';
import {
  checkDirectory,
  asDay,
  asNumber,
  chunks,
  distinct,
  oneOf,
  optional,
  poForRows,
  query,
  readStock,
  session,
} from './read';
import {
  isPriced,
  scenarios,
  shift,
  type Draft,
  type Offer,
  type Row,
  type Settings,
} from './model';
import { emptyEvidence, type Vendor, type Evidence } from './evidence';
import { vendorOffers } from './pricing';
import { sourceQty } from './sources';
import { currencyCode } from './risk';

export const criticalFields: Record<string, string[]> = {
  PUR_PurchaseOrder: [
    'FBillTypeID',
    'FDate',
    'FPurchaseOrgId',
    'FSupplierId',
    'FPurchaserId',
    'FPurchaseDeptId',
    'FSettleCurrId',
    'FIsIncludedTax',
    'FMaterialId',
    'FQty',
    'FUnitId',
    'FPriceUnitId',
    'FEntryTaxRate',
    'FTaxPrice',
    'FDeliveryDate',
    'FRequireOrgId',
    'FReceiveOrgId',
    'F_PRZG_Warehouse',
  ],
  PUR_Requisition: [
    'FBillTypeID',
    'FRequestType',
    'FApplicationDate',
    'FApplicationOrgId',
    'FApplicationDeptId',
    'FCurrencyId',
    'FExchangeTypeId',
    'FMaterialId',
    'FReqQty',
    'FArrivalDate',
    'FSuggestSupplierId',
    'FStockId',
    'FUnitId',
    'FPriceUnitId',
    'FPurchaserId',
    'FPurchaseOrgId',
    'FRequireOrgId',
    'FReceiveOrgId',
    'FEvaluatePrice',
    'FTAXPRICE',
    'FTAXRATE',
  ],
  PRZG_RKSQD: [
    'F_PRZG_KCZZ',
    'F_PRZG_SQRQ',
    'F_PRZG_GYS',
    'F_PRZG_CGY',
    'F_PRZG_HZ',
    'F_PRZG_HZ1',
    'F_PRZG_WLBM',
    'F_PRZG_SHCK',
    'F_PRZG_YJRKRQ',
    'F_PRZG_SQSL',
    'F_PRZG_DW',
    'F_PRZG_BGZ1',
  ],
  SUB_SUBREQORDER: [
    'FBillType',
    'FDate',
    'FSubOrgId',
    'FMaterialId',
    'FUnitID',
    'FQty',
    'FSupplierId',
    'FPlanFinishDate',
    'FStockID',
    'FStockInOrgId',
    'FRequestOrgId',
    'F_PRZG_procure',
  ],
  SUB_FeedMtrl: [
    'FSubOrgId',
    'FMaterialId',
    'FAPPQty',
    'FUnitID',
    'FStockId',
    'FSrcBillNo',
  ],
  PUR_MRAPP: [
    'FMRQTY',
    'FPOORDERENTRYID',
    'FStockId',
    'FRMREASON',
    'FORDERNO',
    'FMATERIALID',
  ],
  PUR_POChange: [
    'FOFEntryId',
    'FOFBillNo',
    'FMaterialId',
    'FChangeReason',
    'FNDeliveryDate',
  ],
  STK_TRANSFERAPPLY: [
    'FAPPORGID',
    'FStockId',
    'FStockInId',
    'FStockOrgId',
    'FStockOrgInId',
    'FQty',
  ],
};
export function compatibleForm(id: string, raw: unknown, rows: Row[] = []) {
  const catalog = parseCatalog(id, raw);
  const fields = new Map(catalog.fields.map((v) => [v.key.toLowerCase(), v]));
  const entity =
    id === 'PUR_PurchaseOrder'
      ? 'FPOOrderEntry'
      : id === 'SUB_SUBREQORDER'
        ? 'FTreeEntity'
        : id === 'PUR_POChange'
          ? ''
          : 'FEntity';
  if (
    id === 'PRZG_RKSQD' &&
    rows.some((r) => r.department) &&
    !fields.has('f_przg_bm')
  )
    return false;
  return (
    !!criticalFields[id]?.every((k) => fields.has(k.toLowerCase())) &&
    (!entity ||
      catalog.fields.some(
        (f) => f.entity.toLowerCase() === entity.toLowerCase(),
      )) &&
    (id !== 'PUR_PurchaseOrder' ||
      (fields.get('fsettlecurrid')?.entity === 'FPOOrderFinance' &&
        fields.get('f_przg_warehouse')?.lookupFormId?.toLowerCase() ===
          'bd_stock'))
  );
}
export async function readOffers(
  rows: Row[],
  day: string,
  signal: AbortSignal,
  contract: boolean,
): Promise<Offer[]> {
  const { org } = session();
  const material = distinct(rows.map((r) => r.material));
  const common = {
    id: 'FID',
    supplier: 'FSupplierId.FNumber',
    material: 'FMaterialId.FNumber',
    spec: 'FMaterialId.FSpecification',
    unit: 'FUnitId.FNumber',
    price: 'FTaxPrice',
  };
  if (contract) {
    const values = await chunks(material, (codes) =>
      query(
        'PUR_Contract',
        {
          ...common,
          org: 'FPurchaseOrgId',
          ref: 'FBillNo',
          entry: 'FContractEntry_FEntryID',
          version: 'FVersionNo',
          from: 'FBeginDate',
          until: 'FEndDate',
          currency: 'FSettleCurrId.FNumber',
          qty: 'FQty',
          used: 'FOrderQty',
          linked: 'FOrderJoinQty',
          tax: 'FEntryTaxRate',
          priceUnit: 'FPriceUnitId.FNumber',
        },
        "FDocumentStatus = 'C' AND FCancelStatus = 'A' AND FCloseStatus = 'A' AND FPurchaseOrgId = " +
          org +
          " AND FBeginDate < '" +
          shift(day, 1) +
          "' AND FEndDate >= '" +
          day +
          "' AND " +
          oneOf('FMaterialId.FNumber', codes),
        signal,
      ),
    );
    return values.flatMap((v) => {
      const capacity =
        asNumber(v.qty) - Math.max(asNumber(v.used), asNumber(v.linked));
      if (
        v.unit !== v.priceUnit ||
        capacity <= 0 ||
        !asDay(v.from) ||
        !asDay(v.until) ||
        !(optional(v.price)! > 0)
      )
        return [];
      return [
        {
          id: 'contract/' + v.id + '/' + v.entry,
          source: '合同',
          ref: v.ref,
          material: v.material,
          spec: v.spec,
          unit: v.unit,
          supplier: v.supplier,
          currency: v.currency,
          from: asDay(v.from),
          until: asDay(v.until),
          minimum: 0,
          capacity,
          price: asNumber(v.price),
          basis: '含税',
          tax: optional(v.tax),
          freight: 0,
          approved: true,
          evidence: '合同版本 ' + v.version + ' · 分录 ' + v.entry,
        } as Offer,
      ];
    });
  }
  const values = await chunks(material, (codes) =>
    query(
      'PUR_PriceCategory',
      {
        ...common,
        org: 'FUseOrgId',
        ref: 'FNumber',
        entry: 'FPriceListEntry_FEntryID',
        from: 'FEntryEffectiveDate',
        until: 'FEntryExpiryDate',
        currency: 'FCurrencyID.FNumber',
        minimum: 'FFROMQTY',
        maximum: 'FToQty',
        tax: 'FTaxRate',
        audit: 'FRowAuditStatus',
        disabled: 'FDisableStatus',
      },
      "FDocumentStatus = 'C' AND FForbidStatus = 'A' AND FUseOrgId = " +
        org +
        " AND FEntryEffectiveDate < '" +
        shift(day, 1) +
        "' AND FEntryExpiryDate >= '" +
        day +
        "' AND " +
        oneOf('FMaterialId.FNumber', codes),
      signal,
    ),
  );
  return values.flatMap((v) => {
    const minimum = optional(v.minimum) ?? 0,
      maximum = optional(v.maximum);
    if (
      v.audit !== 'C' ||
      v.disabled !== 'A' ||
      !asDay(v.from) ||
      !asDay(v.until) ||
      !maximum ||
      maximum < minimum ||
      !(optional(v.price)! > 0)
    )
      return [];
    return [
      {
        id: 'list/' + v.id + '/' + v.entry,
        source: '金蝶价目',
        ref: v.ref,
        material: v.material,
        spec: v.spec,
        unit: v.unit,
        supplier: v.supplier,
        currency: v.currency,
        from: asDay(v.from),
        until: asDay(v.until),
        minimum,
        maximum,
        price: asNumber(v.price),
        basis: '含税',
        tax: optional(v.tax),
        freight: 0,
        approved: true,
        evidence: '价目表分录 ' + v.entry,
      } as Offer,
    ];
  });
}
async function vendorRisk(
  d: Draft,
  e: Evidence,
  signal: AbortSignal,
  settings: Settings,
) {
  const vendors = distinct(d.rows.map((r) => r.supplier));
  if (!vendors.length) return;
  const office = useOffice.getState();
  if (!office.ready || office.error) throw new Error('办公记录未就绪');
  const events = (office.book.supplierEvents ?? []).filter(
    (v) => !v.demo && vendors.includes(v.vendor),
  );
  const profiles = summarizeVendors(events, e.day);
  e.offers.push(...vendorOffers(events, e.day, settings));
  const quality = await chunks(vendors, (codes) =>
    query(
      'QM_InspectBill',
      {
        org: 'FSourceOrgId',
        id: 'FID',
        entry: 'FEntity_FEntryID',
        supplier: 'FSupplierId.FNumber',
        qty: 'FInspectQty',
        good: 'FQualifiedQty',
        bad: 'FUnqualifiedQty',
        unit: 'FUnitID.FNumber',
      },
      'FSourceOrgId = ' +
        e.org +
        " AND FDocumentStatus = 'C' AND FCancelStatus = 'A' AND FDate >= '" +
        shift(e.day, -89) +
        "' AND FDate < '" +
        shift(e.day, 1) +
        "' AND " +
        oneOf('FSupplierId.FNumber', codes),
      signal,
    ),
  ).catch(() => {
    signal.throwIfAborted();
    e.missing.push('近 90 天检验记录未核实');
    return [];
  });
  e.vendors = vendors.map((supplier): Vendor => {
    const p = profiles.find((t) => t.code === supplier);
    const q = quality.filter((v) => v.supplier === supplier);
    const sum = q.reduce((n, t) => n + asNumber(t.qty), 0);
    const measured =
      sum > 0 &&
      distinct(q.map((v) => v.unit)).length === 1 &&
      q.every(
        (t) =>
          t.unit &&
          asNumber(t.qty) > 0 &&
          asNumber(t.good) >= 0 &&
          asNumber(t.bad) >= 0 &&
          Math.abs(asNumber(t.good) + asNumber(t.bad) - asNumber(t.qty)) < 1e-6,
      );
    return {
      supplier,
      status: p?.approval ?? '未登记准入',
      eligible:
        p?.approval === '准入通过' &&
        !p.expired &&
        !p.reasons.length &&
        p.filled === 4,
      quality: measured
        ? q.reduce((n, t) => n + asNumber(t.good), 0) / sum
        : undefined,
      onTime: p?.kept ?? undefined,
      alerts: p?.reasons ?? [],
    };
  });
}
export async function billTypes(signal: AbortSignal) {
  const { org } = session();
  const result = await query(
    'PUR_PurchaseOrder',
    {
      org: 'FPurchaseOrgId',
      code: 'FBillTypeID.FNumber',
      name: 'FBillTypeID.FName',
    },
    'FPurchaseOrgId = ' +
      org +
      " AND FCancelStatus = 'A' AND FDocumentStatus = 'C'",
    signal,
    500,
    true,
  );
  return [
    ...new Map(
      result
        .filter((v) => v.code)
        .map((v) => [v.code, { code: v.code, name: v.name }]),
    ).values(),
  ];
}
export async function collectEvidence(
  d: Draft,
  settings: Settings,
  signal: AbortSignal,
  progress?: (text: string) => void,
  batch?: string,
) {
  const { org, generation } = session();
  const day = businessDay();
  freshReads(signal);
  const result = emptyEvidence(day, org);
  const form = scenarios[d.scenario][2];
  const priced = isPriced(d.scenario);
  const attempt = async (label: string, fn: () => Promise<void>) => {
    signal.throwIfAborted();
    assertGeneration(generation);
    progress?.(label);
    try {
      await fn();
    } catch {
      signal.throwIfAborted();
      assertGeneration(generation);
      result.missing.push(label + '未能完整查询，不能视为已通过');
    }
    signal.throwIfAborted();
    assertGeneration(generation);
  };
  await attempt('核对表单', async () => {
    if (
      compatibleForm(form, await kingdeeApi.queryMetadata(form, signal), d.rows)
    )
      result.forms.push(form);
  });
  if (scenarios[d.scenario][1] === 'purchase')
    await attempt('采购订单类型', async () => {
      result.types = await billTypes(signal);
    });
  await attempt('核对物料与组织资料', async () => {
    const v = await checkDirectory(d.rows, settings, org, signal, priced);
    result.masters = v.result;
    result.missing.push(...v.missing);
  });
  const vendors = distinct(d.rows.map((r) => r.supplier));
  if (vendors.length)
    await attempt('供方证照', async () => {
      const data = await chunks(vendors, (v) =>
        query(
          'BD_Supplier',
          {
            org: 'FUseOrgId',
            code: 'FNumber',
            license: 'F_PRZG_XKEndDate',
            contract: 'F_PRZG_HTEndDate',
          },
          'FUseOrgId = ' + org + ' AND ' + oneOf('FNumber', v),
          signal,
        ),
      );
      for (const p of result.masters.supplier ?? []) {
        const record = data.find((v) => v.code === p.code);
        if (record) {
          p.license = asDay(record.license);
          p.contract = asDay(record.contract);
        }
      }
    });
  await attempt('即时库存', async () => {
    result.stock = await readStock(
      d.rows.map((r) => r.material),
      signal,
    );
  });
  await attempt('采购在途与历史', async () => {
    result.purchases = await poForRows(d.rows, signal, d.scenario, day);
    const comparable = result.purchases.filter(
      (p) =>
        p.approved &&
        p.priceUnit === p.unit &&
        p.date <= day &&
        p.date >= shift(day, -89) &&
        p.amount > 0 &&
        p.qty > 0,
    );
    for (const item of comparable) {
      const p = {
        ...item,
        currency:
          settings.currencies.find((c) => c.erp === item.currency)?.currency ||
          item.currency,
      };
      result.history.push(p);
      if (
        item.gross &&
        item.qty > 0 &&
        Math.abs(item.amount - item.gross * item.qty) < 0.011
      )
        result.offers.push({
          id: 'history/' + item.id + '/' + item.entry,
          source: '历史成交',
          ref: item.ref,
          material: item.material,
          spec: item.spec,
          unit: item.unit,
          supplier: item.supplier,
          currency: p.currency,
          from: item.date,
          until: '',
          minimum: 0,
          price: item.gross,
          basis: '含税',
          tax: item.tax,
          freight: 0,
          approved: true,
          evidence: '成交日 ' + item.date + '，分录 ' + item.entry,
        });
    }
  });
  if (priced)
    for (const contract of [true, false])
      await attempt(contract ? '采购合同' : '采购价目表', async () => {
        const offers = await readOffers(d.rows, day, signal, contract);
        for (const o of offers) {
          const alias = d.rows.find(
            (r) => currencyCode(settings, r.currency) === o.currency,
          )?.currency;
          result.offers.push({ ...o, currency: alias || o.currency });
        }
      });
  {
    const [{ supplyLoad }, { activeBids, asOffer }, { activeRules }] =
      await Promise.all([
        import('../supply/store'),
        import('../supply/allocation'),
        import('../supply/rules'),
      ]);
    const book = await supplyLoad();
    const relevant = new Set(d.rows.map((v) => v.material));
    const user = useKingdeeStore.getState();
    result.rules = activeRules(
      book.rules,
      org,
      user.userName || user.username,
      day,
    );
    if (priced)
      result.offers.push(
        ...activeBids(book, day)
          .filter((v) => relevant.has(v.item))
          .map(asOffer),
      );
    result.defects = book.data.performance
      .filter((t) => t.month === day.slice(0, 7) && relevant.has(t.item))
      .map((v) => ({
        supplier: v.supplier,
        material: v.item,
        count: v.defects,
      }));
  }
  await attempt('供方履约与质量', () =>
    vendorRisk(d, result, signal, settings),
  );
  if (['sales', 'production', 'extra'].includes(d.scenario))
    await attempt('原始需求', async () => {
      result.sources = await sourceQty(
        d.scenario,
        distinct(d.rows.map((r) => r.ref)),
        signal,
      );
    });
  if (d.rows.some((r) => r.origin.kind === '售后'))
    await attempt('售后月表', async () => {
      const { readComplaints } = await import('./claims');
      const expected = new Set(
        d.rows
          .filter((r) => r.origin.kind === '售后')
          .map((r) => r.origin.group),
      );
      result.claims = (await readComplaints()).flatMap((v) =>
        v.group && expected.has(v.group) ? [v.group] : [],
      );
    });
  const protection = await orderGuard();
  assertGeneration(generation);
  verifyProtection(protection);
  if (protection) {
    const values = await Promise.all(
      d.rows
        .filter((r) => asDay(r.due))
        .map(async (r) => ({
          id: r.id,
          summary: await businessLineKey({
            ...r,
            owner: d.scenario === 'packaging' ? r.owner : '',
          }),
        })),
    );
    if (values.length) {
      assertGeneration(generation);
      verifyProtection(protection);
      const r = z
        .object({
          matches: z.array(
            z.object({
              summary: z.string(),
              count: z.number().int().positive(),
              pending: z.boolean(),
            }),
          ),
        })
        .parse(
          await sendTeam('orderCoverage', {
            lines: distinct(values.map((v) => v.summary)),
            batch,
          }),
        );
      const matches = new Map(r.matches.map((v) => [v.summary, v]));
      result.team = values.flatMap((t) =>
        matches.has(t.summary)
          ? [{ id: t.id, ...matches.get(t.summary)! }]
          : [],
      );
    }
  }
  assertGeneration(generation);
  signal.throwIfAborted();
  result.at = new Date().toISOString();
  return result;
}
