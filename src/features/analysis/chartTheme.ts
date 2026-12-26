import type { Theme } from '@antv/g2';
import { useAppearance, themeValues } from '@/theme/appearance';
import { DARK_SERIES, LIGHT_SERIES } from '@/theme/palette';

const FONT = '"Noto Sans SC", sans-serif';

const DARK_TOOLTIP = {
  css: {
    '.g2-tooltip': {
      'font-family': FONT,
      background: '#1f1f1f',
      opacity: 0.95,
    },
    '.g2-tooltip-title': { color: '#A6A6A6' },
    '.g2-tooltip-list-item-name-label': { color: '#A6A6A6' },
    '.g2-tooltip-list-item-value': { color: '#A6A6A6' },
  },
  crosshairsStroke: '#fff',
  crosshairsLineWidth: 1,
  crosshairsStrokeOpacity: 0.25,
};

export function chartTheme(dark: boolean): Theme {
  const { scene, opts } = useAppearance.getState();
  const custom =
    scene.dark === dark &&
    (!['default', 'paper'].includes(scene.id) ||
      !!opts.accent ||
      opts.palette !== 'theme');
  const ink = custom ? scene.ink : dark ? '#fff' : '#080808';
  const category = custom
    ? themeValues(scene, opts).colors
    : dark
      ? [...DARK_SERIES]
      : [...LIGHT_SERIES];
  return {
    color: category[0],
    category10: category.slice(0, 10),
    category20: category,
    view: {
      viewFill: 'transparent',
      plotFill: 'transparent',
      mainFill: 'transparent',
      contentFill: 'transparent',
    },
    axis: {
      gridLineDash: [3, 4],
      gridLineWidth: 0.5,
      gridStroke: ink,
      gridStrokeOpacity: dark ? 0.25 : 0.1,
      labelFill: ink,
      labelOpacity: custom ? 0.78 : 0.45,
      labelFontSize: 12,
      tickStroke: ink,
      tickOpacity: 0.45,
    },
    legendCategory: {
      itemLabelFill: ink,
      itemLabelFillOpacity: 0.9,
      itemValueFill: ink,
      itemValueFillOpacity: 0.65,
      navButtonFill: ink,
      navButtonFillOpacity: 0.65,
      navPageNumFill: ink,
      navPageNumFillOpacity: 0.45,
    },
    label: {
      fill: ink,
      fillOpacity: 0.65,
      connectorStroke: ink,
      connectorStrokeOpacity: 0.45,
    },
    innerLabel: { fill: dark ? '#000' : '#ffffff', fillOpacity: 0.85 },
    slider: {
      selectionFill: category[0],
      selectionFillOpacity: 0.15,
      handleIconStroke: ink,
      handleIconStrokeOpacity: 0.25,
      handleLabelFill: ink,
      handleLabelFillOpacity: 0.45,
    },
    tooltip: dark
      ? DARK_TOOLTIP
      : { css: { '.g2-tooltip': { 'font-family': FONT } } },
  };
}
