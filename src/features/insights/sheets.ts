import { order, label, type DataSet, type Line } from './lines';
import type { Sheet } from '../office/files';
import { catalog, insightTitle, type InsightSettings } from './registry';
import type { Stats } from './stats';
export function detailSheet(
  id: DataSet['id'],
  rows: Line[],
  name = '明细',
): Sheet {
  const keys = order.filter((k) =>
    rows.some((r) => r[k] != null && r[k] !== ''),
  );
  return {
    name,
    rows: [
      keys.map((k) => label(id, k)),
      ...rows.map((r) => keys.map((k) => r[k])),
    ],
  };
}
export function analysisSheets(
  data: DataSet,
  stats: Stats,
  options: InsightSettings,
): Sheet[] {
  const { id } = data;
  return [
    {
      name: '汇总',
      rows: [
        ['指标', '数值', '单位', '说明'],
        ...stats.metrics.map((m) => [m.name, m.value, m.unit, m.hint]),
      ],
    },
    {
      name: '分组',
      rows: [
        ['图表', '分组', '数值', '单位', '依据', '提示'],
        ...stats.plots.flatMap((p) =>
          p.points.map((v) => [
            p.name,
            v.label,
            v.value,
            p.unit,
            v.detail,
            v.warning ? '关注' : '',
          ]),
        ),
      ],
    },
    detailSheet(id, data.rows, '筛选明细'),
    {
      name: '口径',
      rows: [
        ['项目', '内容'],
        ['看板', insightTitle(options)],
        ['来源', data.source],
        [
          '数据状态',
          data.demo
            ? '虚构示例'
            : data.notes.length
              ? '待核实'
              : '已读取，尚需独立标准核对',
        ],
        ['来源行数', data.rows.length],
        ['范围', data.range.from + ' 至 ' + data.range.to],
        ['查询时间', new Date(data.at).toLocaleString()],
        ['筛选', options.text],
        ['采购员', options.buyer],
        ['阈值', options.threshold],
        [
          '涨幅是否含阈值',
          id === 'prices' ? (options.strictlyAbove ? '否' : '是') : '—',
        ],
        ['规则', catalog[id].rule],
        ['说明', stats.notes.join(' · ')],
      ],
    },
  ];
}
