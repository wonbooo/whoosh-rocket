import { readFileSync } from 'node:fs';
import { webcrypto } from 'node:crypto';
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import {
  accountTag,
  createBackup,
  parseBackup,
  prepareRestore,
  preserveChoices,
  applyRestore,
  type Bundle,
} from '@/features/office/backup';
import { emptyOffice } from '@/features/office/book';
import { createRecord, restoreOfficePair } from '@/lib/persistedRecord';
import {
  defaults,
  appearanceSchema,
  effectiveScene,
  themeValues,
  useAppearance,
  contrast,
  persistAppearance,
} from '@/theme/appearance';
import { additions, gallery, sceneIds } from '@/theme/gallery';
import {
  ALL_TEMPLATES,
  instantiateTemplate,
} from '@/features/analysis/templates';
import { boardExport } from '@/features/analysis/normalize';
import {
  encodeWorkspace,
  type AnalysisWorkspace,
} from '@/features/analysis/storage';
import {
  keepHistory,
  history,
  versionBoard,
  compareBoards,
} from '@/features/analysis/versions';
import { blankPivot } from '@/features/office/pivotSchema';
import {
  crossFilter,
  filtersFor,
  sliceDetail,
  priorDataset,
} from '@/features/analysis/drill';
import { fieldKeys } from '@/features/analysis/model';
import type { Dataset } from '@/features/analysis/types';

const identity = '["https://example.invalid","账套",1,"user"]';
function workspace(): AnalysisWorkspace {
  const items = ALL_TEMPLATES.map((t) => instantiateTemplate(t));
  return {
    dashboards: items.map((t) => t.dashboard),
    datasets: items.flatMap((t) => t.datasets),
    savedTemplates: [],
    hiddenTemplateIds: [],
  };
}
async function bundle(): Promise<Bundle> {
  return {
    format: 'whoosh-office',
    version: 1,
    appearance: defaults(),
    at: new Date().toISOString(),
    records: {
      scope: await accountTag(identity),
      office: emptyOffice(),
      workspace: workspace(),
    },
  };
}
const parse = (value: Bundle, id = identity) =>
  parseBackup(JSON.stringify(value), id);
beforeEach(() => {
  vi.stubGlobal('crypto', webcrypto);
  localStorage.clear();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
});
describe('备份恢复', () => {
  it('仅外观支持离线和迁移，不带登录、AI 或业务数据', async () => {
    persistAppearance(defaults(true));
    const b = await createBackup(false);
    expect(Object.keys(b).sort()).toEqual([
      'appearance',
      'at',
      'format',
      'version',
    ]);
    expect((await parse(b, '')).appearance.id).toBe('default');
    const file = {
      size: 20,
      text: async () => JSON.stringify({ ...b, appearance: defaults() }),
    } as File;
    const p = await prepareRestore(file);
    await applyRestore(p, true);
    expect(useAppearance.getState().saved.id).toBe('paper');
    await expect(createBackup(true)).rejects.toThrow();
  });
  it('校验全套模板、透视设置与映射后可重读，剔除额外字段', async () => {
    const b = await bundle();
    const r = b.records!;
    r.workspace.dashboards.push({
      name: '本机透视',
      id: 'pivot',
      widgets: [],
      filters: [],
      pivot: blankPivot(),
    });
    r.office.mapping.arrivals = { item: 'FMaterialId.FNumber' };
    Object.assign(r.office, { credentials: 'fake', webhook: 'fake' });
    const p = await parse(b);
    expect(p.records?.workspace.dashboards).toHaveLength(
      ALL_TEMPLATES.length + 1,
    );
    expect(p.records?.workspace.dashboards.at(-1)?.pivot).toEqual(blankPivot());
    expect(JSON.stringify(p)).not.toMatch(
      /credentials|webhook|fake|example.invalid/,
    );
  });
  it('拒绝跨身份、失效的字段和悬空数据集引用', async () => {
    const b = await bundle();
    await expect(parse(b, identity + '!')).rejects.toThrow('账号不匹配');
    b.records!.office.mapping.arrivals = { org: 'X or 1' };
    await expect(parse(b)).rejects.toThrow('映射');
    b.records!.office.mapping = {};
    b.records!.workspace.datasets = [];
    await expect(parse(b)).rejects.toThrow('数据集');
    await expect(parseBackup('{}', identity)).rejects.toThrow('备份格式');
    await expect(parseBackup('bad json', identity)).rejects.toThrow('JSON');
  });
  it('恢复时保留当前设备对外通知、扫描及报告运行选择', () => {
    const incoming = emptyOffice(),
      current = emptyOffice();
    Object.assign(incoming.prefs, {
      speech: true,
      pet: true,
      desktop: true,
      onStart: true,
      refreshMinutes: 10,
      price: 33,
    });
    incoming.schedule = ['日报'];
    incoming.hidden = [
      '/work/ask',
      '/work/settings',
      '/',
      'http://untrusted.invalid',
    ];
    current.schedule = ['月报'];
    const out = preserveChoices(incoming, current);
    expect(out.prefs).toEqual({ ...current.prefs, price: 33 });
    expect(out.schedule).toEqual(['月报']);
    expect(out.hidden).toEqual(['/work/ask']);
    expect(incoming.prefs.pet).toBe(true);
  });
  it('两个配置同时成功或保留全部旧值', async () => {
    const a = createRecord('analysis@' + identity),
      b = createRecord('procurement-office@' + identity);
    const left = { expected: null, value: 'A' },
      right = { expected: null, value: 'B' };
    expect(await restoreOfficePair(identity, left, right)).toBe(true);
    expect(
      await restoreOfficePair(
        identity,
        { expected: 'A', value: 'next' },
        right,
      ),
    ).toBe(false);
    expect(a.get('workspace-v2')).toBe('A');
    const base = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
      this: Storage,
      key,
      val,
    ) {
      if (key.endsWith('office-v1')) throw new Error('模拟空间不足');
      return base.call(this, key, val);
    });
    await expect(
      restoreOfficePair(
        identity,
        { expected: 'A', value: 'next' },
        { expected: 'B', value: 'other' },
      ),
    ).rejects.toThrow('空间不足');
    expect(a.get('workspace-v2')).toBe('A');
    expect(b.get('office-v1')).toBe('B');
  });
});
describe('看板版本与下钻', () => {
  it('保留变更前的定义，回滚和副本的数据集独立，其余看板不受影响', () => {
    const prev = workspace(),
      next = structuredClone(prev);
    const d = next.dashboards[0];
    d.name = '已重命名';
    const prior = history(encodeWorkspace(next, prev));
    expect(prior).toHaveLength(1);
    expect(
      compareBoards(prior[0].board, boardExport(d, next.datasets)).length,
    ).toBeGreaterThan(0);
    const originalIds = new Set(prev.datasets.map((v) => v.id));
    const restored = versionBoard(next, d.id, prior[0].board).state;
    expect(restored.dashboards[0].name).toBe(prev.dashboards[0].name);
    expect(
      restored.dashboards[0].widgets.every(
        (w) => !originalIds.has(w.datasetId),
      ),
    ).toBe(true);
    expect(restored.dashboards[1]).toEqual(prev.dashboards[1]);
    expect(
      versionBoard(next, d.id, prior[0].board, true).state.dashboards,
    ).toHaveLength(ALL_TEMPLATES.length + 1);
  });
  it('只保存实际变化，按每个看板 20 条限制，删除后可恢复为副本', () => {
    const data = workspace(),
      prev = { ...data, dashboards: [data.dashboards.at(-1)!], datasets: [] },
      next = { ...prev, dashboards: [] };
    expect(keepHistory(null, prev, prev)).toEqual([]);
    const old = keepHistory(null, prev, next);
    const revisions = keepHistory(
      JSON.stringify({ history: Array(40).fill(old[0]) }),
      prev,
      next,
    );
    expect(revisions).toHaveLength(20);
    expect(() => versionBoard(next, old[0].id, old[0].board)).toThrow('移除');
    expect(
      versionBoard(next, old[0].id, old[0].board, true).state.dashboards[0]
        .insight,
    ).toEqual(prev.dashboards[0].insight);
  });
  const base = (): Dataset => ({
    ...workspace().datasets[0],
    name: '示例',
    formId: 'CUSTOM',
    dimension: { field: 'FCategory', display: 'value' },
    columns: [],
    series: null,
    seriesCases: [],
    measure: { field: 'FAmount', display: 'value' },
    aggregation: 'sum',
    filters: [],
    chartType: 'bar',
  });
  it('按同一聚合结果提取明细和原单号，未匹配时无下钻记录', () => {
    const d = base();
    const fields = fieldKeys(d).split(',').concat('FBillNo');
    const rows = [
      ['甲', 30, 'PO-1'],
      ['乙', 10, 'PO-2'],
      ['甲', 40, 'PO-3'],
    ];
    const r = sliceDetail(d, fields, rows, { dimension: '甲' }, new Date());
    expect(r.data.map((c) => c[2])).toEqual(['PO-1', 'PO-3']);
    expect(r.values.rows.find((c) => c.dimension === '甲')?.value).toBe(70);
    expect(filtersFor(r.linked, d)).toEqual([
      { field: 'FCategory', operator: 'eq', value: '甲' },
    ]);
    expect(filtersFor(r.linked, { ...d, formId: 'OTHER' })).toEqual([]);
    expect(() =>
      sliceDetail(d, fields, [[]], { dimension: '甲' }, new Date()),
    ).toThrow('字段');
  });
  it('同名供应商跨表联动必须同时带组织和编码', () => {
    const d = {
      ...base(),
      formId: 'PUR_PurchaseOrder',
      dimension: { field: 'FSupplierId', display: 'name' as const },
    };
    expect(
      crossFilter(d, '海棠', ['FSupplierId.FNumber'], ['S1']),
    ).toBeUndefined();
    const link = crossFilter(
      d,
      '海棠',
      ['FSupplierId.FNumber', 'FPurchaseOrgId'],
      ['S1', '2'],
    );
    expect(filtersFor(link, { ...base(), formId: 'PUR_ReceiveBill' })).toEqual([
      { field: 'FSupplierId.FNumber', operator: 'eq', value: 'S1' },
      { field: 'FPurOrgId', operator: 'eq', value: '2' },
    ]);
  });
  it('筛选日期支持环比同比，缺少日期时拒绝误导性比较', () => {
    const d = base(),
      today = new Date('2024-03-31T12:00:00');
    expect(() => priorDataset(d, false, today)).toThrow('日期');
    d.filters = [
      {
        field: 'FDate',
        operator: 'eq',
        value: 'thisMonth',
        valueMode: 'relativeDate',
      },
    ];
    expect(priorDataset(d, false, today).filters.map((f) => f.value)).toEqual([
      '2024-01-31',
      '2024-03-01',
    ]);
    expect(priorDataset(d, true, today).filters.map((f) => f.value)).toEqual([
      '2023-02-28',
      '2023-04-01',
    ]);
  });
});
describe('外观计划', () => {
  it('48 套可选风格，主题均有独立编号、图表配色和高对比度正文', () => {
    expect(new Set(sceneIds).size).toBe(48);
    for (const scene of gallery) {
      const values = themeValues(scene, { ...defaults(), accent: scene.panel });
      expect(values.accent).toBe(scene.accent);
      expect(values.colors.length).toBeGreaterThanOrEqual(6);
      expect(contrast(scene.panel, scene.ink)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(values.accent, values.onAccent)).toBeGreaterThanOrEqual(
        4.5,
      );
    }
  });
  it('新增 30 个主题全部具有离线预览，收藏和切换时可用', () => {
    expect(additions).toHaveLength(30);
    expect(new Set(gallery.map((t) => t.name)).size).toBe(gallery.length);
    const favorites = additions.map((s) => s.id);
    expect(
      appearanceSchema.parse({ ...defaults(), favorites }).favorites,
    ).toEqual(favorites);
    for (const theme of gallery) {
      if (theme.id === 'paper') continue;
      const file = readFileSync('public/scenes/' + theme.id + '.webp');
      expect(file.toString('ascii', 0, 4)).toBe('RIFF');
      expect(file.toString('ascii', 8, 12)).toBe('WEBP');
      expect(file.readUInt32LE(4) + 8).toBe(file.length);
      expect(file.length).toBeGreaterThan(1000);
    }
  });
  it('局部设置优先于系统、每日及定时换肤，支持跨午夜', () => {
    const o = defaults();
    o.mode = 'time';
    o.sunrise = 21;
    o.sunset = 7;
    const t = new Date(2026, 11, 26, 22);
    expect(effectiveScene(o, '/', t)).toBe('paper');
    t.setHours(7);
    expect(effectiveScene(o, '/', t)).toBe('default');
    o.mode = 'system';
    expect(effectiveScene(o, '/', t, true)).toBe(o.night);
    o.overrides = { '/work': 'ink', '/work/trace': 'orbit' };
    expect(effectiveScene(o, '/work/trace/purchase', t)).toBe('orbit');
    expect(effectiveScene(o, '/work/ask', t)).toBe('ink');
    o.mode = 'daily';
    o.favorites = ['port', 'jelly'];
    const v = effectiveScene(o, '/', t);
    expect(o.favorites).toContain(v);
    expect(effectiveScene(o, '/', new Date(2026, 11, 27))).not.toBe(v);
    expect(() => appearanceSchema.parse({ ...o, sunrise: 7 })).toThrow();
  });
});
