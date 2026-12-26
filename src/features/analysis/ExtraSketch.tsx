import type { ExtraChart } from './moreCharts';

const levels = [74, 119, 84, 156, 115];
const x = (i: number) => 44 + 68 * i;
const y = (i: number) => 185 - levels[i];
export function ExtraSketch({
  type,
  colors: c,
}: {
  type: ExtraChart;
  colors: string[];
}) {
  function line(d: string, color = c[0], fill = 'none') {
    return (
      <path
        d={d}
        stroke={color}
        strokeWidth={8}
        fill={fill}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    );
  }
  function dots(radius = 9) {
    return levels.map((v, i) => (
      <circle
        key={i}
        fill={c[i % 2]}
        cx={x(i)}
        cy={y(i)}
        r={radius || v * 0.2}
      />
    ));
  }
  function arc(radius: number, width: number, angles: number[], offset = -90) {
    let total = 0;
    return angles.map((n, i) => {
      const start = total;
      total += n;
      return (
        <circle
          cx={180}
          cy={98}
          key={i}
          r={radius}
          pathLength={100}
          strokeWidth={width}
          fill="none"
          stroke={c[i % c.length]}
          strokeDasharray={n - 0.45 + ' ' + (100.45 - n)}
          strokeDashoffset={-start}
          transform={'rotate(' + offset + ' 180 98)'}
        />
      );
    });
  }
  function bars() {
    return levels.map((n, i) => (
      <rect
        key={i}
        x={x(i) - 24}
        y={y(i)}
        width={48}
        height={n}
        rx={5}
        opacity=".55"
      />
    ));
  }
  switch (type) {
    case 'smooth-line':
    case 'smooth-area':
      return (
        <>
          {type === 'smooth-area' && (
            <path opacity=".25" d="M22 151 Q75 15 152 100 T334 22 V185H22Z" />
          )}
          {line('M22 151 Q75 15 152 100 T334 22')}
        </>
      );
    case 'line-points':
      return (
        <>
          {line('M44 111L112 66 180 101 248 29 316 70')}
          {dots(13)}
        </>
      );
    case 'step-line':
    case 'ecdf':
      return line(
        type === 'step-line'
          ? 'M22 143H97V72H158V115H239V35H330'
          : 'M22 178H88V145H129V100H212V56H255V25H330',
      );
    case 'radar-area':
      return (
        <>
          <path
            d="M180 9L284 82 252 183 110 183 77 82Z"
            fillOpacity=".15"
            stroke={c[0]}
            strokeWidth="4"
          />
          <path
            d="M180 25L257 90 247 171 140 138 78 82Z"
            fill={c[1]}
            fillOpacity=".4"
            stroke={c[1]}
            strokeWidth="6"
          />
        </>
      );
    case 'lollipop':
      return (
        <>
          {levels.map((n, i) => (
            <rect key={i} x={x(i) - 4} y={y(i)} width="8" height={n} />
          ))}
          {dots(17)}
        </>
      );
    case 'bubble':
      return <>{dots(0)}</>;
    case 'moving-average':
    case 'mean-bar':
    case 'cumulative':
      return (
        <>
          {bars()}
          {line(
            type === 'mean-bar'
              ? 'M14 92H345'
              : type === 'moving-average'
                ? 'M30 136Q98 89 161 95 T329 51'
                : 'M27 176L97 147 166 124 239 58 330 20',
            c[1],
          )}
        </>
      );
    case 'waterfall':
      return (
        <>
          {[
            [145, 38, 0],
            [81, 64, 0],
            [81, 27, 2],
            [49, 59, 0],
            [19, 30, 0],
          ].map(([a, b, n], i) => (
            <rect
              key={i}
              x={x(i) - 29}
              y={a}
              width="58"
              height={b}
              fill={c[n]}
              rx="5"
            />
          ))}
        </>
      );
    case 'pareto':
      return (
        <>
          {levels.map((_, i) => (
            <rect
              key={i}
              x={x(i) - 26}
              y={61 + 24 * i}
              width="52"
              height={123 - 24 * i}
              opacity=".67"
            />
          ))}
          {line('M44 132L112 80 180 54 248 33 316 20', c[2])}
        </>
      );
    case 'diverging':
    case 'deviation':
      return (
        <g
          transform={
            type === 'diverging'
              ? 'translate(330 0)scale(1.5 .56)rotate(90)'
              : ''
          }
        >
          {[-75, -47, -22, 46, 79].map((n, i) => (
            <rect
              key={i}
              x={x(i) - 25}
              y={n < 0 ? 97 : 97 - n}
              height={Math.abs(n)}
              width="50"
              rx={4}
              fill={c[n < 0 ? 2 : 0]}
            />
          ))}
        </g>
      );
    case 'funnel':
    case 'pyramid':
      return (
        <g transform={type === 'pyramid' ? 'rotate(180 180 100)' : ''}>
          {[
            'M30 17H331L273 66H87Z',
            'M92 73H267L222 119H138Z',
            type === 'funnel'
              ? 'M140 126H220V175H140Z'
              : 'M140 126H220L180 177Z',
          ].map((d, i) => (
            <path key={i} d={d} fill={c[i]} />
          ))}
        </g>
      );
    case 'semi-donut':
      return (
        <g transform="translate(-78 22) scale(1.43)">
          {arc(75, 42, [22, 12, 16], 180)}
        </g>
      );
    case 'treemap':
      return (
        <>
          <rect x="18" y="18" width="168" height="165" rx="6" />
          <rect x="195" y="18" width="146" height="72" rx="6" fill={c[2]} />
          <rect x="195" y="98" width="146" height="85" rx="6" fill={c[1]} />
        </>
      );
    case 'pack':
      return (
        <>
          {[
            [110, 98, 87],
            [261, 63, 53],
            [244, 152, 38],
            [317, 132, 29],
          ].map(([cx, cy, r], i) => (
            <circle key={i} cx={cx} cy={cy} r={r} fill={c[i]} />
          ))}
        </>
      );
    case 'word-cloud':
      return (
        <g fontWeight="700">
          <text x="57" y="130" fontSize="87">
            物料
          </text>
          <text x="116" y="48" fontSize="44" fill={c[2]}>
            单号
          </text>
          <text x="214" y="161" fontSize="58" fill={c[1]}>
            仓库
          </text>
        </g>
      );
    case 'waffle':
      return (
        <>
          {Array.from({ length: 36 }, (_, i) => (
            <rect
              key={i}
              x={62 + 30 * (i % 8)}
              y={18 + 35 * Math.floor(i / 8)}
              width="24"
              height="28"
              rx={4}
              fill={i < 18 ? c[0] : i < 26 ? c[1] : c[2]}
            />
          ))}
        </>
      );
    case 'percent-bar':
    case 'percent-horizontal':
    case 'stacked-horizontal':
      return (
        <g
          transform={
            type === 'percent-bar'
              ? ''
              : 'translate(360 0)scale(1.8 .556)rotate(90)'
          }
        >
          {levels.map((n, i) => (
            <g key={i}>
              <rect
                x={x(i) - 24}
                y={type === 'stacked-horizontal' ? y(i) : 18}
                width="48"
                height={type === 'stacked-horizontal' ? n : 167}
                fill={c[1]}
              />
              <rect
                x={x(i) - 24}
                y={185 - n * 0.48}
                width="48"
                height={n * 0.48}
              />
            </g>
          ))}
        </g>
      );
    case 'percent-area':
      return (
        <>
          <path fill={c[1]} d="M20 20H340V180H20Z" />
          <path d="M20 110L90 81 180 132 278 62 340 86V180H20Z" />
        </>
      );
    case 'ring-stack':
      return (
        <>
          {levels.map((n, i) => (
            <g key={i} transform={'rotate(' + i * 72 + ' 180 100)'}>
              {[n * 0.38, n * 0.21].map((r, k) => (
                <circle
                  key={k}
                  cx="180"
                  cy="100"
                  r={r}
                  pathLength={100}
                  fill="none"
                  stroke={c[1 - k]}
                  strokeWidth={r}
                  strokeDasharray="18 82"
                />
              ))}
            </g>
          ))}
        </>
      );
    case 'sankey':
      return (
        <g fill="none">
          {[
            'M30 51C150 51 185 123 326 123',
            'M30 138C179 138 193 41 326 41',
            'M30 168C175 168 155 167 326 167',
          ].map((d, i) => (
            <path
              d={d}
              key={i}
              stroke={c[i]}
              opacity=".73"
              strokeWidth={52 - 13 * i}
            />
          ))}
        </g>
      );
    case 'chord':
      return (
        <>
          {arc(86, 15, [24, 30, 20, 26])}
          <path
            d="M112 52Q160 108 246 145Q172 86 181 18Q171 98 112 52ZM254 78Q178 117 148 168Q172 95 125 29Q176 113 254 78Z"
            fillOpacity=".62"
            stroke={c[1]}
            strokeWidth="4"
          />
        </>
      );
    case 'bubble-matrix':
      return (
        <>
          {Array.from({ length: 15 }, (_, i) => (
            <circle
              key={i}
              cx={x(i % 5)}
              cy={42 + 56 * Math.floor(i / 5)}
              r={7 + ((i * 8) % 19)}
              fill={c[i % 3]}
            />
          ))}
        </>
      );
    case 'rank':
      return (
        <>
          {line('M18 158L89 100 165 41 254 161 340 100')}
          {line('M18 43L90 43 165 156 254 97 340 43', c[2])}
        </>
      );
    case 'range':
    case 'dumbbell':
      return (
        <g
          transform={
            type === 'dumbbell'
              ? 'translate(360 0)scale(1.8 .556)rotate(90)'
              : ''
          }
        >
          {levels.map((n, i) => (
            <g key={i}>
              <path
                d={'M' + x(i) + ' ' + y(i) + 'v' + n * 0.72}
                stroke={c[0]}
                strokeWidth={type === 'range' ? 36 : 7}
                opacity=".66"
              />
              <circle cx={x(i)} cy={y(i)} r={12} fill={c[2]} />
              <circle cx={x(i)} cy={y(i) + n * 0.72} r={12} />
            </g>
          ))}
        </g>
      );
    case 'sunburst':
      return (
        <>
          {arc(45, 49, [41, 35, 24])}
          {arc(84, 25, [19, 22, 22, 13, 7, 17])}
        </>
      );
    case 'frequency':
      return line('M22 169L87 126 140 45 196 26 245 90 334 169');
  }
}
