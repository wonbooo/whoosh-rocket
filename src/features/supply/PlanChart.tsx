import { useCallback } from 'react';
import { ChartCanvas, type ChartSetup } from '../analysis/ChartCanvas';
import type { Plan } from './planning';
export default function PlanChart({ p }: { p: Plan }) {
  const setup = useCallback<ChartSetup>(
    (chart) => {
      const data = p.timeline.flatMap((t) => [
        { date: t.date, series: '预计结余', value: t.left },
        { date: t.date, series: '安全库存', value: p.safety },
        { date: t.date, series: '已排在途', value: t.received },
      ]);
      chart
        .line()
        .data(data)
        .encode('x', 'date')
        .encode('y', 'value')
        .encode('color', 'series')
        .scale('color', { range: ['#0e9d89', '#ea8032', '#4373cf'] })
        .style('lineWidth', 2.4)
        .axis('x', { title: false, labelAutoHide: true })
        .axis('y', { title: false });
    },
    [p],
  );
  return (
    <div style={{ height: 285 }}>
      <ChartCanvas
        setup={setup}
        fillHeight
        label="逐日预计结余、安全库存和在途到货"
      />
    </div>
  );
}
