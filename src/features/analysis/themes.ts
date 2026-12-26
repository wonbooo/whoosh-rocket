import { useMemo } from 'react';
import { useAppearance, themeValues } from '@/theme/appearance';
import { styleFor } from '@/theme/gallery';
import { LIGHT_SERIES } from '@/theme/palette';

export interface BoardTheme {
  id: string;
  name: string;
  dark: boolean;
  background: string;
  panel: string;
  panelAlt: string;
  border: string;
  text: string;
  textMuted: string;
  accent: string;
  accentText: string;
  colors: string[];
}

export const BOARD_THEMES: BoardTheme[] = [
  {
    id: 'default',
    name: '深空星图',
    dark: true,
    background: 'transparent',
    panel: 'rgba(5, 3, 15, 0.72)',
    panelAlt: 'rgba(42, 21, 80, 0.72)',
    border: 'rgba(185, 194, 207, 0.24)',
    text: '#F2F6FA',
    textMuted: 'rgba(242, 246, 250, 0.68)',
    accent: '#4CFF6A',
    accentText: '#05030F',
    colors: [
      '#4CFF6A',
      '#00E5FF',
      '#FFC93C',
      '#8B5CF6',
      '#F2F6FA',
      '#B9C2CF',
      '#FF9F68',
      '#9FB4FF',
      '#79F2D0',
      '#FF7BC8',
      '#C9FF6A',
      '#B38CFF',
      '#66D9FF',
      '#FFD88A',
      '#D5B6FF',
      '#7CFFB2',
      '#FFB3E6',
      '#A9D6FF',
      '#E9FFB0',
      '#FFFFFF',
    ],
  },
  {
    id: 'paper',
    name: '浅纸',
    dark: false,
    background: '#FFFFFF',
    panel: '#F6F7F4',
    panelAlt: '#ECF5F4',
    border: 'rgba(8, 8, 8, 0.08)',
    text: '#080808',
    textMuted: '#58605C',
    accent: '#087F79',
    accentText: '#FFFFFF',
    colors: [...LIGHT_SERIES],
  },
];

export const DEFAULT_THEME_ID = 'default';

export function findTheme(id: string): BoardTheme {
  return BOARD_THEMES.find((theme) => theme.id === id) ?? BOARD_THEMES[0]!;
}
export function useBoardTheme(): BoardTheme {
  const style = useAppearance((s) => s.scene),
    settings = useAppearance((s) => s.opts);
  return useMemo(() => {
    const s = styleFor(style.id);
    const values = themeValues(s, settings);
    return {
      id: s.id,
      name: s.name,
      dark: s.dark,
      background: 'transparent',
      panel: values.glass,
      panelAlt: s.tint,
      border: s.border,
      text: s.ink,
      textMuted: s.muted,
      accent: values.accent,
      accentText: values.onAccent,
      colors: values.colors,
    };
  }, [style, settings]);
}
