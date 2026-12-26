import { sceneGrid } from '../scenarios/pivot';
import { readScenario } from '../scenarios/run';
import type { Grid } from './workbooks';
import type { Pivot, SourceSpec } from './pivotSchema';
import { readData } from '../insights/read';
import { dataGrid, joinGrids, makePivot } from './pivot';
export async function readGrid(source: SourceSpec, signal: AbortSignal) {
  if (source.kind === 'excel') throw new Error('需手动选择 Excel');
  if (source.kind === 'scenario')
    return sceneGrid(await readScenario(source.options, signal));
  const data = await readData(source.options, signal);
  return {
    grid: dataGrid(data),
    notes: [data.range.from + ' 至 ' + data.range.to, ...data.notes].join(
      ' · ',
    ),
  };
}
export function buildPivot(o: Pivot, a: Grid, b?: Grid) {
  const joined = o.right && b ? joinGrids(a, b, o.keys) : undefined;
  if (o.right && !joined) throw new Error('请读取关联表');
  const grid = joined?.grid ?? a;
  return { grid, joined };
}
export async function readPivot(o: Pivot, signal: AbortSignal) {
  const a = await readGrid(o.left, signal);
  const b = o.right ? await readGrid(o.right, signal) : undefined;
  const { grid, joined } = buildPivot(o, a.grid, b?.grid);
  return {
    grid,
    notes: [
      a.notes,
      b?.notes,
      joined && '主表未匹配 ' + joined.unmatched + ' 行',
    ]
      .filter(Boolean)
      .join(' · '),
    matrix: makePivot(grid, o, joined?.repeated),
  };
}
