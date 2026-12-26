import { extraChart } from './moreCharts';
import { ExtraSketch } from './ExtraSketch';
import type { ChartType } from './types';
import type { BoardTheme } from './themes';
import type { GuideStep } from './chartGuide';

const values = [46, 72, 37, 91, 61];
const xs = values.map((_, i) => 62 + 64 * i);
const points = values.map((n, i) => xs[i] + ',' + (178 - 1.62 * n)).join(' ');
const polar = (i: number, r: number) =>
  [
    180 + r * Math.sin((i * Math.PI * 2) / 5),
    100 - r * Math.cos((i * Math.PI * 2) / 5),
  ].join(',');
const radar = (r: number) => values.map((_, i) => polar(i, r)).join(' ');

// 示意图只使用固定几何图形，和查询结果分开。添加窗口中的缩略图也使用同一组图形。
export function ChartSketch({
  type,
  theme,
  active,
  mini = false,
  split = false,
}: {
  type: ChartType;
  theme: BoardTheme;
  active?: GuideStep;
  mini?: boolean;
  split?: boolean;
}) {
  const ink = theme.accent;
  const colors = [
    ink,
    theme.dark ? '#49bfea' : '#4586c4',
    theme.dark ? '#ffbe64' : '#f1ad57',
    theme.dark ? '#ad90ff' : '#8371c6',
    '#5ecab6',
  ];
  const horizontal = type === 'bar-horizontal';
  const heat = type === 'cell' || type === 'heatmap';
  const xRole = horizontal ? 'measure' : 'dimension';
  const yRole = horizontal
    ? 'dimension'
    : heat
      ? 'series'
      : type === 'histogram'
        ? undefined
        : 'measure';
  const stacked = type === 'bar-stacked' || type === 'area-stacked';
  const axis = (selected: boolean) => (selected ? ink : theme.textMuted);
  function marks() {
    switch (type) {
      case 'pie':
      case 'donut': {
        let start = 0;
        return [34, 26, 19, 13, 8].map((fraction, i) => {
          const offset = start;
          start += fraction;
          const r = type === 'pie' ? 45 : 66;
          return (
            <circle
              key={i}
              cx="180"
              cy="100"
              r={r}
              pathLength={100}
              fill="none"
              stroke={colors[i]}
              strokeWidth={type === 'pie' ? 90 : 46}
              strokeDasharray={`${fraction - 0.5} ${100.5 - fraction}`}
              strokeDashoffset={-offset}
              transform="rotate(-90 180 100)"
            />
          );
        });
      }
      case 'radial':
        return values.map((n, i) => (
          <circle
            key={i}
            cx="180"
            cy="100"
            fill="none"
            r={23 + i * 15}
            pathLength={100}
            stroke={colors[i]}
            strokeWidth="12"
            strokeDasharray={`${n} ${100 - n}`}
            transform="rotate(-90 180 100)"
          />
        ));
      case 'rose':
        return values.map((n, i) => (
          <circle
            key={i}
            cx="180"
            cy="100"
            fill="none"
            r={n / 2}
            strokeWidth={n}
            stroke={colors[i]}
            pathLength={100}
            strokeDasharray="19.6 80.4"
            transform={`rotate(${i * 72 - 90} 180 100)`}
          />
        ));
      case 'radar':
        return (
          <>
            {[30, 60, 90].map((r) => (
              <polygon
                key={r}
                points={radar(r)}
                stroke={theme.textMuted}
                strokeOpacity=".38"
                fill="none"
                strokeWidth={mini ? 4 : 1}
              />
            ))}
            <polygon
              points={values.map((n, i) => polar(i, n + 6)).join(' ')}
              stroke={ink}
              strokeWidth={mini ? 6 : 3}
              fillOpacity=".24"
            />
          </>
        );
      case 'liquid':
        return (
          <>
            <circle
              cx="180"
              cy="100"
              r="86"
              fillOpacity=".08"
              stroke={ink}
              strokeWidth="5"
            />
            <path
              d="M101 83 Q136 60 178 84 T259 83 A81 81 0 1 1 101 83"
              fillOpacity=".8"
            />
            <text
              x="180"
              y="131"
              fontSize="31"
              fontWeight="bold"
              fill={theme.accentText}
              textAnchor="middle"
            >
              60
            </text>
          </>
        );
      case 'gauge':
        return (
          <>
            <path
              d="M64 152 A116 116 0 0 1 296 152"
              fill="none"
              stroke={ink}
              strokeOpacity=".16"
              strokeWidth="32"
            />
            <path
              d="M64 152 A116 116 0 0 1 296 152"
              fill="none"
              stroke={ink}
              strokeWidth="32"
              pathLength="100"
              strokeDasharray="68 100"
            />
            <path d="M173 148 L231 68 L187 156 Z" />
            <circle cx="180" cy="150" r="10" />
          </>
        );
      case 'kpi':
        return (
          <>
            <text
              x="180"
              y="122"
              textAnchor="middle"
              fontSize={mini ? 92 : 58}
              letterSpacing="-2"
              fontWeight="650"
            >
              1,280
            </text>
            <path
              d="M101 152 H259"
              stroke={ink}
              strokeWidth="6"
              opacity=".25"
              strokeLinecap="round"
            />
          </>
        );
      default:
        return (
          <>
            {[0, 1, 2, 3, 4].map((i) => (
              <g key={i}>
                <path
                  d={
                    horizontal
                      ? `M${31 + i * 79} 16v162`
                      : `M30 ${178 - i * 40.5}H350`
                  }
                  stroke={theme.textMuted}
                  strokeOpacity=".22"
                  strokeDasharray="3 3"
                />
                {!mini && !heat && (
                  <text
                    fill={theme.textMuted}
                    fontSize="10"
                    x={horizontal ? 31 + i * 79 : 24}
                    y={horizontal ? 194 : 181 - i * 40.5}
                    textAnchor={horizontal ? 'middle' : 'end'}
                  >
                    {i * 25}
                  </text>
                )}
              </g>
            ))}
            <path
              d="M30 16V178"
              stroke={axis(active === yRole && !!yRole)}
              strokeWidth={active === yRole && yRole ? 3 : 1}
            />
            <path
              d="M30 178H350"
              stroke={axis(active === xRole)}
              strokeWidth={active === xRole ? 3 : 1}
            />
            {!mini &&
              type !== 'histogram' &&
              xs.map((x, i) => (
                <text
                  key={x}
                  x={horizontal ? 21 : x}
                  y={horizontal ? 36 + i * 32 : 194}
                  fontSize="10"
                  textAnchor="middle"
                  fill={theme.textMuted}
                >
                  {'ABCDE'[i]}
                </text>
              ))}
            {heat &&
              Array.from({ length: 20 }, (_, i) => (
                <rect
                  key={i}
                  x={33 + (i % 5) * 64}
                  y={19 + Math.floor(i / 5) * 40}
                  width="60"
                  height="36"
                  rx={type === 'heatmap' ? 8 : 1}
                  opacity={0.14 + ((i * 7) % 13) / 15}
                />
              ))}
            {type === 'histogram' &&
              [12, 26, 37, 64, 83, 97, 74, 44, 31, 15, 8].map((v, i) => (
                <rect
                  key={i}
                  x={32 + 28 * i}
                  y={178 - v * 1.6}
                  height={v * 1.6}
                  width={27}
                  opacity=".88"
                />
              ))}
            {type === 'boxplot' &&
              xs.map((x, i) => (
                <g
                  key={x}
                  transform={`translate(${x} ${112 - values[i] * 0.62})`}
                  stroke={ink}
                  strokeWidth="3"
                >
                  <path d="M-9 -40H9 M0 -40V53 M-9 53H9" />
                  <rect
                    x="-15"
                    y="-20"
                    width="30"
                    height="52"
                    fill={colors[4]}
                  />
                  <path d="M-15 4H15" />
                </g>
              ))}
            {(type === 'line' ||
              type === 'area' ||
              type === 'area-stacked' ||
              type === 'point') && (
              <>
                {type.startsWith('area') && (
                  <polygon points={`62,178 ${points} 318,178`} opacity=".23" />
                )}
                {type !== 'point' && (
                  <polyline
                    points={points}
                    stroke={ink}
                    strokeWidth={mini ? 9 : 3}
                    fill="none"
                    strokeLinejoin="round"
                  />
                )}
                {xs.map((x, i) => (
                  <circle
                    key={x}
                    cx={x}
                    cy={178 - values[i] * 1.62}
                    r={mini ? 9 : type === 'point' ? 6 : 4}
                  />
                ))}
                {(stacked || split || type === 'point') && (
                  <polyline
                    points="62,146 126,129 190,151 254,82 318,107"
                    stroke={colors[1]}
                    strokeWidth={type === 'point' ? 10 : mini ? 7 : 3}
                    strokeDasharray={type === 'point' ? '0 35' : undefined}
                    strokeLinecap="round"
                    fill={type === 'area-stacked' ? colors[1] : 'none'}
                    fillOpacity=".2"
                  />
                )}
              </>
            )}
            {type.startsWith('bar') &&
              values.map((v, i) => {
                const y = 178 - v * 1.62;
                const alt = values[(i + 2) % 5] * 0.7;
                if (horizontal)
                  return (
                    <g key={i}>
                      <rect
                        x="31"
                        y={24 + 32 * i}
                        width={v * 3.1}
                        height={split ? 9 : 18}
                        rx="3"
                      />
                      {split && (
                        <rect
                          x="31"
                          y={34 + 32 * i}
                          width={alt * 3.1}
                          height="9"
                          rx="2"
                          fill={colors[1]}
                        />
                      )}
                    </g>
                  );
                return (
                  <g key={i}>
                    <rect
                      x={xs[i] - 18}
                      y={y}
                      width={split && !stacked ? 17 : 36}
                      height={178 - y}
                      rx="3"
                      opacity={i === 3 ? 1 : 0.84}
                    />
                    {stacked && (
                      <rect
                        x={xs[i] - 18}
                        y={178 - v * 0.81}
                        width="36"
                        height={v * 0.81}
                        fill={colors[1]}
                      />
                    )}
                    {!stacked && split && (
                      <rect
                        x={xs[i] + 1}
                        y={178 - alt * 1.62}
                        width="17"
                        height={alt * 1.62}
                        fill={colors[1]}
                        rx="2"
                      />
                    )}
                  </g>
                );
              })}
          </>
        );
    }
  }
  return (
    <svg
      aria-hidden="true"
      className="h-full w-full"
      viewBox="0 0 360 200"
      fill={ink}
    >
      {extraChart(type) ? <ExtraSketch type={type} colors={colors} /> : marks()}
    </svg>
  );
}
