import { layoutWords } from './wordLayout';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { NamedValue } from '@/features/supplier/aftersaleQuality';
import { LIGHT_SERIES } from '@/theme/palette';
import { useColorMode } from '@/theme/mode';

const WORD_COLORS = [
  '#93C5FD',
  '#5EEAD4',
  '#FDBA74',
  '#C4B5FD',
  '#86EFAC',
  '#FDA4AF',
  '#FDE047',
  '#67E8F9',
  '#F9A8D4',
  '#A5B4FC',
  '#BEF264',
  '#FCD34D',
] as const;

export function WordCloud({
  points,
  label,
}: {
  points: NamedValue[];
  label: string;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });

  useEffect(() => {
    const node = host.current;
    if (!node) {
      return;
    }
    const update = () =>
      setSize({ width: node.clientWidth, height: node.clientHeight });
    update();
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const mode = useColorMode();
  const colors = mode === 'dark' ? WORD_COLORS : LIGHT_SERIES;
  const placed = useMemo(
    () => layoutWords(points, size.width, size.height, colors),
    [colors, points, size.width, size.height],
  );

  return (
    <div
      ref={host}
      className="relative h-full min-h-0 w-full flex-1"
      role="img"
      aria-label={label}
    >
      {placed.length > 0 ? (
        <svg
          className="absolute inset-0"
          width={size.width}
          height={size.height}
        >
          {placed.map((word) => (
            <text
              key={word.text}
              x={word.x}
              y={word.y}
              fontSize={word.fontSize}
              fill={word.color}
              textAnchor="middle"
              dominantBaseline="central"
              opacity={0.92}
              transform={
                word.rotate ? `rotate(-90 ${word.x} ${word.y})` : undefined
              }
              style={{ fontWeight: word.fontSize >= 24 ? 600 : 500 }}
            >
              <title>{`${word.text}：${word.count} 次`}</title>
              {word.text}
            </text>
          ))}
        </svg>
      ) : null}
    </div>
  );
}
