import { create } from 'zustand';
import { z } from 'zod';
import {
  gallery,
  styleFor,
  sceneIds,
  seriesColors,
  type SceneId,
  type SceneStyle,
} from './gallery';
export const APPEARANCE_KEY = 'whoosh-appearance-v1';
export const COLOR_MODE_KEY = 'whoosh-theme';
const id = z.enum(sceneIds);
const hour = z.number().int().min(0).max(23);
export const appearanceSchema = z
  .object({
    version: z.literal(1),
    id,
    favorites: z.array(id).max(gallery.length),
    mode: z.enum(['manual', 'system', 'time', 'daily']),
    day: id.refine((v) => !styleFor(v).dark),
    night: id.refine((v) => styleFor(v).dark),
    sunrise: hour,
    sunset: hour,
    overrides: z.record(
      z
        .string()
        .regex(/^\/[a-zA-Z0-9_\-/]*$/)
        .max(100),
      id,
    ),
    motion: z.boolean(),
    fps: z.union([z.literal(0), z.literal(15), z.literal(30), z.literal(60)]),
    speed: z.number().min(0.25).max(2),
    particles: z.number().min(0).max(2),
    parallax: z.boolean(),
    dim: z.number().min(30).max(125),
    opacity: z.number().min(65).max(100),
    blur: z.number().min(0).max(22),
    font: z.number().min(85).max(125),
    accent: z.union([z.literal(''), z.string().regex(/^#[a-f0-9]{6}$/i)]),
    palette: z.enum(['theme', 'classic', 'ocean', 'fruit', 'iris', 'access']),
    effects: z.boolean(),
    idle: z.boolean(),
    adaptive: z.boolean(),
  })
  .refine((v) => v.sunrise !== v.sunset, '日间与夜间开始时间不能相同');
export type Appearance = z.infer<typeof appearanceSchema>;
export function defaults(dark = false): Appearance {
  return {
    version: 1,
    id: dark ? 'default' : 'paper',
    mode: 'manual',
    favorites: [],
    day: 'paper',
    night: 'default',
    sunrise: 7,
    sunset: 19,
    overrides: {},
    motion: true,
    fps: 30,
    speed: 1,
    particles: 1,
    parallax: true,
    dim: 100,
    opacity: 93,
    blur: 7,
    font: 100,
    accent: '',
    palette: 'theme',
    effects: true,
    idle: true,
    adaptive: true,
  };
}
export function loadAppearance() {
  try {
    const raw = localStorage.getItem(APPEARANCE_KEY);
    if (raw) {
      const parsed = appearanceSchema.safeParse(JSON.parse(raw));
      if (parsed.success) return parsed.data;
    }
  } catch {
    /* unavailable or damaged preferences */
  }
  try {
    return defaults(localStorage.getItem(COLOR_MODE_KEY) === 'dark');
  } catch {
    return defaults();
  }
}
export function effectiveScene(
  o: Appearance,
  route: string,
  time: Date,
  systemDark = false,
) {
  const override = Object.keys(o.overrides)
    .filter((k) => k === route || (k !== '/' && route.startsWith(k + '/')))
    .sort((a, b) => b.length - a.length)[0];
  if (override) return o.overrides[override];
  if (o.mode === 'manual') return o.id;
  if (o.mode === 'system') return systemDark ? o.night : o.day;
  if (o.mode === 'time') {
    const h = time.getHours();
    return (h - o.sunrise + 24) % 24 < (o.sunset - o.sunrise + 24) % 24
      ? o.day
      : o.night;
  }
  const day = Math.floor(
    Date.UTC(time.getFullYear(), time.getMonth(), time.getDate()) / 86400000,
  );
  const ids = o.favorites.length ? o.favorites : sceneIds;
  return ids[(((day * 131 + 17) % ids.length) + ids.length) % ids.length];
}
function rgb(hex: string) {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
}
export function luminance(hex: string) {
  const [r, g, b] = rgb(hex).map((c) =>
    c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4,
  );
  return r * 0.2126 + g * 0.7152 + b * 0.0722;
}
export function contrast(a: string, b: string) {
  const x = luminance(a),
    y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
function hsl(hex: string) {
  const [r, g, b] = rgb(hex),
    max = Math.max(r, g, b),
    min = Math.min(r, g, b),
    d = max - min,
    l = (max + min) / 2;
  const h = !d
    ? 0
    : max === r
      ? (g - b) / d
      : max === g
        ? (b - r) / d + 2
        : (r - g) / d + 4;
  return [
    (h * 60 + 360) % 360,
    (d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1))) * 100 + '%',
    l * 100 + '%',
  ].join(' ');
}
export function themeValues(t: SceneStyle, o: Appearance) {
  const accent =
    o.accent && contrast(t.panel, o.accent) >= 4.5 ? o.accent : t.accent;
  const onAccent = contrast(accent, '#ffffff') >= 4.5 ? '#ffffff' : '#06151c';
  const glass = (hex: string) =>
    hex +
    Math.round(o.opacity * 2.55)
      .toString(16)
      .padStart(2, '0');
  return {
    accent,
    onAccent,
    glass: glass(t.panel),
    colors: seriesColors(t, o.palette, o.accent ? accent : ''),
  };
}
interface State {
  saved: Appearance;
  opts: Appearance;
  scene: SceneStyle;
  preview?: SceneId;
  reduced: boolean;
  error: string;
}
let path = '/',
  systemDark = false;
const initial = loadAppearance();
export const useAppearance = create<State>(() => ({
  saved: initial,
  opts: initial,
  scene: styleFor(initial.id),
  reduced: false,
  error: '',
}));
function paint(opts: Appearance, preview?: SceneId) {
  if (typeof document === 'undefined') return;
  const s = styleFor(
    preview ?? effectiveScene(opts, path, new Date(), systemDark),
  );
  const root = document.documentElement;
  const { accent, onAccent, glass } = themeValues(s, opts);
  const reduced = useAppearance.getState().reduced;
  root.dataset.scene = s.id;
  root.dataset.effects = String(
    opts.effects && !reduced && opts.motion && opts.fps > 0,
  );
  root.dataset.world = s.id === 'paper' ? 'plain' : 'active';
  root.classList.toggle('dark', s.dark);
  root.style.colorScheme = s.dark ? 'dark' : 'light';
  const vars: Record<string, string> = {
    'scene-bg': s.bg,
    'scene-panel': s.panel,
    'scene-secondary': s.second,
    'scene-ink': s.ink,
    'scene-depth': s.tint,
    'wo-blur': opts.blur + 'px',
    'wo-panel': glass,
    'wo-fill': s.tint + 'bc',
    'wo-faint': s.tint,
    'wo-mark': accent,
    'wo-muted': s.muted,
    'wo-line': s.border,
    'wo-ink': onAccent,
    'buzz-green': accent,
    'buzz-white': s.ink,
    'buzz-void': s.bg,
    'buzz-silver': s.muted,
    'buzz-cyan': s.second,
    'buzz-purple': s.second,
    'buzz-purple-deep': s.tint,
    metric: accent,
    'table-head': s.tint,
    'table-head-foreground': s.muted,
    'table-line': s.border,
    background: hsl(s.bg),
    foreground: hsl(s.ink),
    card: hsl(s.panel),
    'card-foreground': hsl(s.ink),
    popover: hsl(s.panel),
    'popover-foreground': hsl(s.ink),
    primary: hsl(accent),
    'primary-foreground': hsl(onAccent),
    secondary: hsl(s.tint),
    'secondary-foreground': hsl(s.ink),
    muted: hsl(s.tint),
    'muted-foreground': hsl(s.muted),
    accent: hsl(s.tint),
    'accent-foreground': hsl(s.ink),
    border: hsl(s.border),
    input: hsl(s.border),
    ring: hsl(accent),
  };
  for (const [k, v] of Object.entries(vars))
    root.style.setProperty('--' + k, v);
  root.style.fontSize = opts.font === 100 ? '' : opts.font + '%';
  useAppearance.setState({ scene: s, opts, preview });
}
export function previewAppearance(value?: SceneId) {
  paint(useAppearance.getState().saved, value);
}
export function persistAppearance(o: Appearance, strict = false) {
  const prefs = appearanceSchema.parse(o);
  let error = '';
  try {
    localStorage.setItem(APPEARANCE_KEY, JSON.stringify(prefs));
  } catch {
    if (strict) throw new Error('无法写入本机主题配置');
    error = '本机存储不可用，外观设置仅在本次运行有效';
  }
  const current = useAppearance.getState();
  useAppearance.setState({ saved: prefs, error });
  paint(prefs, current.preview);
  try {
    localStorage.setItem(
      COLOR_MODE_KEY,
      useAppearance.getState().scene.dark ? 'dark' : 'light',
    );
  } catch {
    /* legacy fallback */
  }
}
export function chooseScene(id: SceneId) {
  const { saved } = useAppearance.getState();
  const overrides = { ...saved.overrides };
  for (const key of Object.keys(overrides))
    if (key === path || (key !== '/' && path.startsWith(key + '/')))
      delete overrides[key];
  useAppearance.setState({ preview: undefined });
  persistAppearance({
    ...saved,
    id,
    mode: 'manual',
    overrides,
    ...(styleFor(id).dark ? { night: id } : { day: id }),
  });
}
export function appearanceRoute(route: string) {
  path = route;
  const { saved } = useAppearance.getState();
  paint(saved);
}
export function initAppearance() {
  const scheme = window.matchMedia?.('(prefers-color-scheme: dark)'),
    motion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  function refresh() {
    systemDark = !!scheme?.matches;
    const { saved, preview } = useAppearance.getState();
    useAppearance.setState({ reduced: !!motion?.matches });
    paint(saved, preview);
  }
  const first = loadAppearance();
  useAppearance.setState({ saved: first });
  path = location.pathname;
  refresh();
  scheme?.addEventListener?.('change', refresh);
  motion?.addEventListener?.('change', refresh);
  const timer = setInterval(() => {
    const { saved, preview, scene } = useAppearance.getState();
    if (
      !preview &&
      saved.mode !== 'manual' &&
      scene.id !== effectiveScene(saved, path, new Date(), systemDark)
    )
      refresh();
  }, 30000);
  const listen = (e: StorageEvent) => {
    if (e.key === APPEARANCE_KEY) {
      useAppearance.setState({ saved: loadAppearance() });
      refresh();
    }
  };
  window.addEventListener('storage', listen);
  return () => {
    clearInterval(timer);
    scheme?.removeEventListener?.('change', refresh);
    motion?.removeEventListener?.('change', refresh);
    window.removeEventListener('storage', listen);
  };
}
