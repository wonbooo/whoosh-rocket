import { LIGHT_SERIES } from '@/theme/palette';
function isDark(): boolean {
  return document.documentElement.classList.contains('dark');
}

const GRADIENTS = [
  ['#93C5FD', '#2563EB'],
  ['#5EEAD4', '#0F766E'],
  ['#FDBA74', '#EA580C'],
  ['#C4B5FD', '#7C3AED'],
  ['#86EFAC', '#16A34A'],
  ['#FDA4AF', '#E11D48'],
  ['#FDE047', '#CA8A04'],
  ['#67E8F9', '#0891B2'],
  ['#F9A8D4', '#DB2777'],
  ['#A5B4FC', '#4F46E5'],
  ['#BEF264', '#65A30D'],
  ['#FCD34D', '#D97706'],
] as const;

const LIGHT_GRADIENTS = LIGHT_SERIES.slice(0, 12).map((to, index) => {
  const from = LIGHT_SERIES[(index + 7) % LIGHT_SERIES.length] ?? to;
  return [from, to] as const;
});

export function seriesGradient(
  index: number,
  kind: 'pie' | 'bar',
  dark = isDark(),
): string {
  const colors = dark ? GRADIENTS : LIGHT_GRADIENTS;
  const [from, to] = colors[index % colors.length] ?? colors[0];
  const angle = kind === 'bar' ? 0 : 90;
  return `l(${angle}) 0:${from} 1:${to}`;
}

export function seriesColor(index: number, dark: boolean): string {
  const colors = dark ? GRADIENTS : LIGHT_GRADIENTS;
  return colors[index % colors.length]?.[1] ?? '#087F79';
}
