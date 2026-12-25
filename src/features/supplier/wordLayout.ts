import type { NamedValue } from '@/features/supplier/aftersaleQuality';
import { LIGHT_SERIES } from '@/theme/palette';
const CJK = /[㐀-鿿]/;
const MAX_WORDS = 60;
const PADDING = 6;

export interface PlacedWord {
  text: string;
  count: number;
  x: number;
  y: number;
  fontSize: number;
  rotate: boolean;
  color: string;
}

interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

function textSize(
  text: string,
  fontSize: number,
): { width: number; height: number } {
  let width = 0;
  for (const char of text) {
    width += CJK.test(char) ? fontSize : fontSize * 0.58;
  }
  return { width, height: fontSize * 1.1 };
}

function mulberry32(seed: number): () => number {
  let state = seed;
  return () => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function boxFor(
  text: string,
  fontSize: number,
  x: number,
  y: number,
  rotate: boolean,
): Box {
  const { width, height } = textSize(text, fontSize);
  const halfWidth = (rotate ? height : width) / 2 + 2;
  const halfHeight = (rotate ? width : height) / 2 + 2;
  return {
    x0: x - halfWidth,
    y0: y - halfHeight,
    x1: x + halfWidth,
    y1: y + halfHeight,
  };
}

function overlaps(left: Box, right: Box): boolean {
  return (
    left.x0 < right.x1 &&
    right.x0 < left.x1 &&
    left.y0 < right.y1 &&
    right.y0 < left.y1
  );
}

function tryLayout(
  items: NamedValue[],
  width: number,
  height: number,
  factor: number,
  sizeFor: (count: number) => number,
  seed: number,
  colors: readonly string[],
): PlacedWord[] {
  const placed: { word: PlacedWord; box: Box }[] = [];
  const random = mulberry32(seed);
  for (const item of items) {
    const fontSize = Math.max(10, Math.round(sizeFor(item.value) * factor));
    let done = false;
    for (let step = 0; step < 900 && !done; step += 1) {
      const angle = step * 0.32 + random() * 0.18;
      const radius = 1.7 * step;
      const x = width / 2 + radius * Math.cos(angle);
      const y = height / 2 + radius * Math.sin(angle) * 0.7;
      for (const rotate of [false, true]) {
        const box = boxFor(item.name, fontSize, x, y, rotate);
        if (
          box.x0 < PADDING ||
          box.y0 < PADDING ||
          box.x1 > width - PADDING ||
          box.y1 > height - PADDING
        ) {
          continue;
        }
        if (placed.some((entry) => overlaps(entry.box, box))) {
          continue;
        }
        placed.push({
          word: {
            text: item.name,
            count: item.value,
            x,
            y,
            fontSize,
            rotate,
            color:
              colors[placed.length % colors.length] ?? colors[0] ?? '#087F79',
          },
          box,
        });
        done = true;
        break;
      }
    }
  }
  return placed.map((entry) => entry.word);
}

export function layoutWords(
  points: NamedValue[],
  width: number,
  height: number,
  colors: readonly string[] = LIGHT_SERIES,
): PlacedWord[] {
  if (width < 80 || height < 60 || points.length === 0) {
    return [];
  }
  const items = [...points]
    .sort(
      (left, right) =>
        right.value - left.value || left.name.localeCompare(right.name, 'zh'),
    )
    .slice(0, MAX_WORDS);
  const maxCount = items[0]?.value ?? 1;
  const minCount = items[items.length - 1]?.value ?? 1;
  const maxSize = Math.min(46, Math.max(22, width / 18));
  const minSize = 11;
  const sizeFor = (count: number): number => {
    if (maxCount === minCount) {
      return (maxSize + minSize) / 2;
    }
    const ratio =
      (Math.sqrt(count) - Math.sqrt(minCount)) /
      (Math.sqrt(maxCount) - Math.sqrt(minCount));
    return minSize + (maxSize - minSize) * ratio;
  };

  let best: PlacedWord[] = [];
  for (const factor of [1, 0.86, 0.72, 0.6]) {
    const placed = tryLayout(
      items,
      width,
      height,
      factor,
      sizeFor,
      20261123,
      colors,
    );
    if (placed.length > best.length) {
      best = placed;
    }
    if (placed.length >= Math.ceil(items.length * 0.9)) {
      break;
    }
  }
  return best;
}
