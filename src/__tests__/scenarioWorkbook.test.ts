import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { excelBytes, type Sheet } from '@/features/office/files';
import { briefItem, briefSheets, packsFor } from '@/features/scenarios/briefs';
import { sceneById } from '@/features/scenarios/registry';
import { demoRun } from '@/features/scenarios/demo';
import { scenarioSheets } from '@/features/scenarios/output';
import { aggregate } from '@/features/scenarios/aggregate';

const day = '2026-12-24';
const range = { from: '2026-12-01', to: '2026-12-31' };
async function open(sheets: Sheet[]) {
  return XLSX.read(await excelBytes(sheets), {
    type: 'array',
    cellStyles: true,
  });
}

describe('业务工作簿的筛选表头与列宽', () => {
  it.each(['report', 'alerts', 'calendar'] as const)(
    '%s 的说明行不进入筛选，所有明细列都保留',
    async (mode) => {
      for (const pack of packsFor(mode)) {
        const data = pack.scenes.map((s) =>
          briefItem(s, demoRun({ id: s.id }, day), mode, range),
        );
        const sheets = briefSheets(data, pack.name, mode, range);
        const workbook = await open(sheets);
        expect(workbook.SheetNames).toEqual(sheets.map((s) => s.name));
        for (const [i, block] of sheets.entries()) {
          const ws = workbook.Sheets[block.name];
          const header = i === 0 ? 4 : 2;
          const width = block.rows[header - 1].length;
          expect(ws['!cols']).toHaveLength(width);
          expect(ws.A1.v).toBe(block.rows[0][0]);
          expect(ws['A' + header].v).toBe(block.rows[header - 1][0]);
          const end = XLSX.utils.encode_cell({
            c: width - 1,
            r: block.rows.length - 1,
          });
          expect(ws['!autofilter']?.ref).toBe(
            block.rows.length > header ? 'A' + header + ':' + end : undefined,
          );
        }
      }
    },
  );
  it('保留场景说明页的来源统计，分组与明细按首行筛选', async () => {
    const scene = sceneById('biz-fund-flow')!;
    const run = demoRun({ id: scene.id }, day);
    const options = {
      group: 'form',
      measure: 'metric' as const,
      partition: 'USD',
    };
    const sum = aggregate(scene, run.rows, options);
    const book = await open(scenarioSheets(scene, run, sum, options));
    const notes = book.Sheets['口径说明'];
    expect(notes['!autofilter']).toBeUndefined();
    expect(notes['!cols']).toHaveLength(3);
    expect(notes.C23.v).toBe('无子项或已作废');
    for (const name of book.SheetNames.slice(1)) {
      const ws = book.Sheets[name];
      expect(ws['!autofilter']?.ref).toBe(ws['!ref']);
    }
  });
  it('按较长的中文内容定列宽，限制长文本宽度', async () => {
    const wide = '应收款单据分期到期金额';
    const source: Sheet = {
      name: '分录',
      rows: [
        ['项目', '说明', '备注'],
        ['一', wide, '很长'.repeat(200)],
        ['二', '', ''],
      ],
    };
    const book = await open([source]);
    const ws = book.Sheets['分录'];
    expect(ws['!cols']![1].wch).toBeGreaterThanOrEqual(wide.length * 2);
    expect(ws['!cols']![2].wch).toBeLessThanOrEqual(61);
    expect(ws['!autofilter']?.ref).toBe('A1:C3');
    expect(ws.B2.v).toBe(wide);
    expect(ws.C2.v).toBe(source.rows[1][2]);
  });
  it('首行与明细列数不符时保留全部列，不自动套用残缺的筛选条件', async () => {
    const book = await open([
      {
        name: '多段说明',
        rows: [
          ['来源', '示例'],
          ['仓库', '物料', '数量'],
          ['甲', '乙', 3],
        ],
      },
    ]);
    const ws = book.Sheets['多段说明'];
    expect(ws['!cols']).toHaveLength(3);
    expect(ws['!autofilter']).toBeUndefined();
    expect(ws.C3.v).toBe(3);
  });
  it('没有明细时不把说明当成数据行，也不扩大筛选范围', async () => {
    const book = await open([
      {
        name: '只有表头',
        headerRow: 2,
        rows: [['来源说明'], ['编码', '品名', '数量']],
      },
      { name: '空表', rows: [] },
    ]);
    expect(book.Sheets['只有表头']['!cols']).toHaveLength(3);
    expect(book.Sheets['只有表头']['!autofilter']).toBeUndefined();
    expect(book.Sheets['空表']['!autofilter']).toBeUndefined();
  });
});
