import { z } from 'zod';
import { kingdeeApi } from '@/apis/kingdee/api';
import { queryGuard } from '@/apis/kingdee/pagination';
import { freshReads } from '@/apis/kingdee/readPool';
import { useKingdeeStore } from '@/store/useKingdeeStore';
import { criticalFields, compatibleForm } from '../procurement/live';
import { scenarios as purchasing } from '../procurement/model';
import { businessForms, mappingProblems } from '../scenarios/run';
import { sources } from '../scenarios/sources';
import { subjects, catalog, type Subject } from '../insights/registry';
import { profiles, resolveFields, caption } from '../insights/sources';
import { parseCatalog } from '../analysis/catalog';
import type { Sheet } from './files';
import { useOffice } from './book';

const masters: Record<string, [string, string, string[]]> = {
  BD_MATERIAL: [
    '物料',
    'FUseOrgId',
    [
      'FBaseUnitId',
      'FPurchaseUnitId',
      'FPurchasePriceUnitId',
      'FStockId',
      'FSpecification',
      'FIsPurchase',
      'FBARCODE',
    ],
  ],
  BD_Supplier: [
    '供应商',
    'FUseOrgId',
    ['F_PRZG_XKEndDate', 'F_PRZG_HTEndDate'],
  ],
  BD_STOCK: ['仓库', 'FUseOrgId', []],
  BD_Department: ['部门', 'FUseOrgId', []],
  BD_UNIT: ['计量单位', '', []],
  BD_Currency: ['币别', '', []],
  BD_BUYER: ['采购员', 'FBIZORGID', ['FDEPTID', 'FISUSE']],
  ORG_Organizations: ['组织', 'FORGID', []],
};
const organization: Record<string, string> = {
  PUR_PurchaseOrder: 'FPurchaseOrgId',
  PUR_Requisition: 'FApplicationOrgId',
  PRZG_RKSQD: 'F_PRZG_KCZZ',
  SUB_SUBREQORDER: 'FSubOrgId',
  SUB_FeedMtrl: 'FSubOrgId',
  STK_TRANSFERAPPLY: 'FAPPORGID',
};
type Spec = {
  form: string;
  label: string;
  org: string;
  ids: Subject[];
  scene?: (typeof businessForms)[number];
  purchase: string;
  master: string;
  fields: string[];
};
export function compatibilityForms(
  mapping: Record<string, Record<string, string>> = {},
) {
  const table = new Map<string, Spec>();
  function add(form: string, label: string, org = '') {
    const id = form.toLowerCase();
    let info = table.get(id);
    if (!info) {
      info = {
        form,
        label,
        org,
        ids: [],
        purchase: '',
        master: '',
        fields: [],
      };
      table.set(id, info);
    }
    return info;
  }
  for (const [form, list] of Object.entries(criticalFields)) {
    const title =
      Object.values(purchasing).find((t) => t[2] === form)?.[0] ?? form;
    Object.assign(add(form, title, organization[form]), {
      purchase: form,
      fields: list,
    });
  }
  for (const [form, [label, org, extra]] of Object.entries(masters)) {
    Object.assign(add(form, label, org), {
      master: form,
      fields: [
        'FNumber',
        'FName',
        'FDocumentStatus',
        'FForbidStatus',
        ...extra,
      ],
    });
  }
  for (const spec of businessForms) {
    const org = sources[spec.ids[0]].org;
    const v = add(spec.form, spec.label, org);
    v.scene = spec;
    if (!v.org) v.org = org;
  }
  for (const id of subjects) {
    const p = profiles[id];
    if (!p) continue;
    const form = mapping[id]?.form || p.form;
    if (!/^[a-zA-Z_][a-zA-Z0-9_]{0,99}$/.test(form)) continue;
    add(form, catalog[id].source).ids.push(id);
  }
  return [...table.values()];
}
export const status = [
  '已验证组织',
  '缺少映射',
  '仅字段检查',
  '无可见样本',
  '权限受限',
  '组织不符',
  '未能核实',
] as const;
const cell = z.string().max(500);
export const checkResult = z
  .object({
    form: cell,
    label: cell,
    time: cell,
    scope: cell,
    state: z.enum(status),
    count: z.number().int().nonnegative(),
    issues: z.array(cell).max(2000),
    tips: z.array(cell).max(2000),
    features: z.array(cell).max(2000),
  })
  .strict();
export type Compatibility = z.infer<typeof checkResult>;
export const savedCheck = z.array(checkResult).max(500);

function issueType(e: unknown): Compatibility['state'] {
  return e instanceof Error && /权限|未授权|无权|禁止访问|403/.test(e.message)
    ? '权限受限'
    : '未能核实';
}
export async function checkCompatibility(
  spec: Spec,
  signal: AbortSignal,
): Promise<Compatibility> {
  const org = useKingdeeStore.getState().orgId;
  if (!org || !Number.isSafeInteger(org) || org < 1)
    throw Error('连接后请选择有效的当前组织');
  const guard = queryGuard(signal);
  guard();
  const mapping = useOffice.getState().book.mapping;
  const shape = compatibilityForms(mapping).find((v) => v.form === spec.form);
  if (!shape) throw Error('检查范围或字段配置已改变');
  spec = shape;
  const result: Compatibility = {
    form: spec.form,
    label: spec.label,
    time: new Date().toISOString(),
    scope: spec.org,
    state: '仅字段检查',
    count: 0,
    issues: [],
    tips: [],
    features: [
      ...new Set([
        ...(spec.scene?.scenes.map((s) => s.name) ?? []),
        ...spec.ids.map((id) => catalog[id].name),
        ...(spec.purchase
          ? Object.values(purchasing)
              .filter((t) => t[2] === spec.purchase)
              .map((v) => v[0])
          : []),
      ]),
    ],
  };
  const { issues, tips } = result;
  let raw: unknown;
  try {
    raw = await kingdeeApi.queryMetadata(spec.form, freshReads(signal));
    guard();
  } catch (e) {
    guard();
    result.state = issueType(e);
    tips.push('确认表单已启用、允许读取元数据，检查网络和当前角色');
    return result;
  }
  const meta = parseCatalog(spec.form, raw);
  result.count = meta.fields.length;
  if (!result.count) {
    result.state = '未能核实';
    tips.push('元数据为空，检查表单编码、已启用模块与权限');
    return result;
  }
  const keys = new Set(meta.fields.map((f) => f.key.toLowerCase()));
  const missing = spec.fields.filter((k) => !keys.has(k.toLowerCase()));
  if (missing.length) issues.push('缺字段 · ' + missing.join('、'));
  if (spec.purchase && !missing.length && !compatibleForm(spec.purchase, raw))
    issues.push('下单分录实体或仓库与币别引用不匹配');
  if (spec.scene)
    for (const scene of spec.scene.scenes)
      for (const v of mappingProblems(scene, spec.scene.ids, meta, org))
        issues.push(v.name + ' · ' + v.reason);
  for (const id of spec.ids) {
    try {
      const resolved = resolveFields(id, meta, mapping[id] ?? {}, profiles[id]);
      for (const k of resolved.missing)
        issues.push(catalog[id].name + ' · 需要映射' + caption(id, k));
      if (resolved.probes.length)
        tips.push(
          catalog[id].name +
            ' · 需用实际查询验证 ' +
            resolved.probes.map((k) => caption(id, k)).join('、'),
        );
      if (resolved.optional.length)
        tips.push(
          catalog[id].name +
            ' · 可选字段未映射 ' +
            resolved.optional.map((k) => caption(id, k)).join('、'),
        );
    } catch {
      issues.push(catalog[id].name + ' · 字段与分录层级不匹配');
    }
  }
  if (spec.org && !keys.has(spec.org.toLowerCase()))
    issues.push('缺少组织字段 ' + spec.org);
  if (issues.length) {
    result.state = '缺少映射';
    tips.push('先核对字段映射和自定义字段，修正后重新检查');
  }
  if (!spec.org || !keys.has(spec.org.toLowerCase())) return result;
  try {
    const page = await kingdeeApi.queryBill<unknown[]>({
      formId: spec.form,
      fieldKeys: spec.org,
      filterString: spec.org + ' = ' + org,
      topCount: 1,
      startRow: 0,
      limit: 1,
      signal,
    });
    guard();
    if (
      page.rows.some(
        (v) =>
          !Array.isArray(v) || v.length !== 1 || String(v[0]) !== String(org),
      )
    ) {
      result.state = '组织不符';
      issues.push('组织字段结果与当前连接不符，暂停使用该表单');
    } else if (!issues.length)
      result.state = page.rows.length ? '已验证组织' : '无可见样本';
  } catch (e) {
    guard();
    result.state = issueType(e);
    tips.push('核对本组织的数据范围与查询授权');
  }
  return result;
}
export function comparison(v: Compatibility, base: Compatibility[]) {
  const prior = base.find((t) => t.form === v.form);
  if (!prior) return '首次';
  const diff = v.issues.filter((s) => !prior.issues.includes(s)).length,
    fixed = prior.issues.filter((s) => !v.issues.includes(s)).length;
  return (
    [
      prior.state !== v.state ? prior.state + ' → ' + v.state : '',
      diff ? '新增 ' + diff + ' 项' : '',
      fixed ? '不再出现 ' + fixed + ' 项' : '',
      prior.count !== v.count ? '字段数 ' + prior.count + ' → ' + v.count : '',
    ]
      .filter(Boolean)
      .join(' · ') || '无变化'
  );
}
export function compatibilitySheets(
  items: Compatibility[],
  base: Compatibility[],
): Sheet[] {
  return [
    {
      name: '账套兼容性',
      rows: [
        [
          '表单',
          '表单编码',
          '检测时间',
          '组织字段',
          '结果',
          '字段数',
          '对比上次',
          '受影响模块',
        ],
        ...items.map((t) => [
          t.label,
          t.form,
          t.time,
          t.scope,
          t.state,
          t.count,
          comparison(t, base),
          t.features.join('、'),
        ]),
      ],
    },
    {
      name: '差异及建议',
      rows: [
        ['表单编码', '分类', '说明'],
        ...items.flatMap((t) => [
          ...t.issues.map((v) => [t.form, '差异', v]),
          ...t.tips.map((v) => [t.form, '建议', v]),
        ]),
      ],
    },
    {
      name: '使用说明',
      role: 'guide',
      headerRow: null,
      rows: [
        ['范围', '仅读取字段定义和当前组织字段，最多一行样本。'],
        ['已验证组织', '不证明其他字段全量可读或具有制单权限。'],
        ['无可见样本', '组织内无数据、权限或数据范围均可能导致空结果。'],
      ],
    },
  ];
}
