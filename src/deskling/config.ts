import { convertFileSrc, invoke } from '@tauri-apps/api/core';

export type Corner = 'bottom-right' | 'bottom-left' | 'top-right' | 'top-left';

export interface PhysicsConfig {
  gravity: number;
  restitution: number;
  groundFriction: number;
  throwPower: number;
  maxThrowSpeed: number;
  deadZoneSpeed: number;
}

export interface SleepPose {
  start: string;
  loop: string;
  end: string;
  name?: string;
  /** 同一段素材镜像成另一套睡姿。 */
  mirror?: boolean;
}

export interface SleepConfig extends SleepPose {
  /** 多套睡姿；不写就用 start/loop/end 这一套。 */
  poses?: SleepPose[];
}

export interface AnimationsConfig {
  idle: string[];
  /** 转向：播完会翻转朝向。 */
  turn: string[];
  clicks: string[];
  drag: string[];
  /** 走动：随机链抽到「移动」时边播边走。 */
  moves: MovesConfig;
  /** 随机动作分类：权重在分类之间分，分类内部等概率。 */
  categories: ActionCategory[];
  /** 工作状态动画：思考 / 忙碌 / 整理 / 等待 / 成功 / 出错，按索引取。 */
  workStatus: string[];
  /** 动作显示名：右键「动作」子菜单里用它替代动画文件名，不影响播放。 */
  labels: Record<string, string>;
  sleep?: SleepConfig;
}

/** 单次走动的距离（px），以 462px 宽的宠物为基准，运行时按实际尺寸缩放。 */
export interface MoveSpec {
  name: string;
  minDist?: number;
  maxDist?: number;
}

export interface MovesConfig {
  default: { minDist: number; maxDist: number };
  actions: MoveSpec[];
}

export interface ActionCategory {
  id: string;
  weight: number;
  /** 带文字，朝右（镜像）时跳过这一类。 */
  noMirror?: boolean;
  actions: string[];
}

/** 随机链的顶层权重：idle + turn + move 之外的概率分给分类动作。 */
export interface AnimationWeights {
  idle: number;
  turn: number;
  move: number;
}

export interface AccessoryConfig {
  src: string;
  /** 相对舞台宽高的百分比；默认右下角的 26% 宽。 */
  x?: number;
  y?: number;
  w?: number;
}

/** 换装：只换动画池/尺寸/配饰，不复制整套宠物包。 */
export interface OutfitConfig {
  name?: string;
  size?: number;
  animations?: Partial<AnimationsConfig>;
  accessory?: AccessoryConfig;
}

/** 碎碎念：空闲时每隔一段时间冒一句；台词可在 pet.jsonc 里改。 */
export interface MutterConfig {
  enabled: boolean;
  minSeconds: number;
  maxSeconds: number;
  lines: string[];
}

export interface RoamConfig {
  enabled: boolean;
  minSeconds: number;
  maxSeconds: number;
  speed: number;
}

export interface DreamTalkConfig {
  enabled: boolean;
  minSeconds: number;
  maxSeconds: number;
}

export interface PetVoiceConfig {
  /** Edge TTS 的角色音色（short name）；设置页可覆盖。 */
  edge: string;
  rate: number;
}

/** 右键菜单配置。 */
export interface MenuConfig {
  /** 是否显示「动作」子菜单（素材预览用）；默认 true。 */
  actions: boolean;
}

export interface PetConfig {
  /** 宠物包 id（内置包下载到应用数据目录，开发时也可放在 public/pets/<pack>/）。 */
  pack: string;
  /** 动画素材所在包；不写就用 pet.pack 自己。允许几个宠物包共用一套素材。 */
  assetPack: string;
  name: string;
  size: number;
  outfit: string;
  outfits: Record<string, OutfitConfig>;
  position: { corner: Corner; marginX: number; marginY: number };
  animations: AnimationsConfig;
  animationWeights: AnimationWeights;
  menu: MenuConfig;
  lines: { click: string[]; sleep: string; wake: string; dream: string[] };
  physics: PhysicsConfig;
  ai: { persona: string; memoryRounds: number };
  mutter: MutterConfig;
  roam: RoamConfig;
  dreamTalk: DreamTalkConfig;
  voice: PetVoiceConfig;
}

export interface PetPackInfo {
  id: string;
  name: string;
  description?: string;
  /** 导入宠物的绝对目录（内置包没有）。 */
  dir?: string;
  /** 是否为内置包；内置宠物不能删除。 */
  builtin?: boolean;
}

type ImportedPetInfo = {
  id: string;
  name: string;
  description?: string;
  dir: string;
};

const isTauri =
  typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
// WKWebView 不认 VP9-alpha WebM；macOS 首启会把动画转成 HEVC-with-Alpha mov。
const IS_MAC =
  typeof navigator !== 'undefined' && navigator.userAgent.includes('Macintosh');
const ANIM_DIR = IS_MAC ? 'anim-mac' : 'anim';
const ANIM_EXT = IS_MAC ? 'mov' : 'webm';
const importedDirs = new Map<string, string>();
let importedPacksPromise: Promise<PetPackInfo[]> | null = null;

type OverlayInfo = { config?: string; dir: string; assets: string[] };
const overlayInfoByPack = new Map<
  string,
  { dir: string; assets: Set<string> }
>();

/** 读取应用数据目录里的导入宠物包；浏览器里返回空。 */
export async function loadImportedPacks(force = false): Promise<PetPackInfo[]> {
  if (!isTauri) return [];
  if (!importedPacksPromise || force) {
    importedPacksPromise = invoke<ImportedPetInfo[]>('imported_pets_list')
      .then((list) =>
        list.map((item) => {
          const id = safePack(item.id);
          importedDirs.set(id, item.dir);
          return {
            id,
            name: item.name || id,
            description: item.description || undefined,
            dir: item.dir,
          };
        }),
      )
      .catch(() => []);
  }
  return importedPacksPromise;
}

/** 导入后刷新导入宠物目录缓存。 */
export function refreshImportedPacks(): Promise<PetPackInfo[]> {
  return loadImportedPacks(true);
}

const DEFAULT_AI = {
  persona:
    '你是 Deskling，一只住在主人桌面上的蓝发小宠物，说话温柔、简短、有点俏皮，不要解释你是 AI。',
  memoryRounds: 10,
};

const DEFAULT_PHYSICS: PhysicsConfig = {
  gravity: 1400,
  restitution: 0.78,
  groundFriction: 2.5,
  throwPower: 1,
  maxThrowSpeed: 3600,
  deadZoneSpeed: 500,
};

const DEFAULT_LINES = {
  click: ['嗯？', '我在呢。'],
  sleep: '困了，先睡一会儿……',
  wake: '唔……我醒了。',
  dream: ['唔……小鱼干……', '再睡五分钟……', '我没有偷吃……', '嘿嘿……好软的云……'],
};

const DEFAULT_MUTTER_LINES = [
  '今天也要好好的哦。',
  '要不要休息一下？',
  '我在这儿陪着你。',
  '记得喝水呀。',
  '你忙你的，我不吵。',
  '偶尔发发呆也不错。',
];

const DEFAULT_MUTTER = {
  enabled: true,
  minSeconds: 90,
  maxSeconds: 240,
  lines: DEFAULT_MUTTER_LINES,
};

const DEFAULT_ROAM: RoamConfig = {
  enabled: false,
  minSeconds: 90,
  maxSeconds: 240,
  speed: 110,
};

const DEFAULT_DREAM: DreamTalkConfig = {
  enabled: true,
  minSeconds: 480,
  maxSeconds: 1200,
};

const DEFAULT_VOICE: PetVoiceConfig = {
  edge: 'zh-CN-XiaoyiNeural',
  rate: 0,
};

const CORNERS: Corner[] = [
  'bottom-right',
  'bottom-left',
  'top-right',
  'top-left',
];
const PACK_PATTERN = /^[a-z0-9][a-z0-9_-]{0,63}$/i;

/** 够用的 JSONC 解析：去 // 与 /* *\/ 注释、去尾逗号；字符串里的内容不动。 */
export function parseJsonc(text: string): unknown {
  let out = '';
  let inString = false;
  let inLine = false;
  let inBlock = false;
  let escaped = false;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i]!;
    const n = text[i + 1];
    if (inLine) {
      if (c === '\n') {
        inLine = false;
        out += c;
      }
      continue;
    }
    if (inBlock) {
      if (c === '*' && n === '/') {
        inBlock = false;
        i += 1;
      }
      continue;
    }
    if (inString) {
      out += c;
      if (escaped) escaped = false;
      else if (c === '\\') escaped = true;
      else if (c === '"') inString = false;
      continue;
    }
    if (c === '"') {
      inString = true;
      out += c;
      continue;
    }
    if (c === '/' && n === '/') {
      inLine = true;
      i += 1;
      continue;
    }
    if (c === '/' && n === '*') {
      inBlock = true;
      i += 1;
      continue;
    }
    out += c;
  }
  return JSON.parse(out.replace(/,\s*([}\]])/g, '$1'));
}

const DEFAULT_MOVE = { minDist: 60, maxDist: 240 };

const DEFAULT_WEIGHTS: AnimationWeights = { idle: 100, turn: 0, move: 0 };

function stringArray(value: unknown, fallback: string[] = []): string[] {
  if (!Array.isArray(value)) return fallback;
  return value.filter(
    (v): v is string => typeof v === 'string' && v.length > 0,
  );
}

function numberOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function normalizeMoves(raw: unknown): MovesConfig {
  const source =
    raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const defaults =
    source.default && typeof source.default === 'object'
      ? (source.default as Record<string, unknown>)
      : {};
  const base = {
    minDist: Math.max(0, numberOr(defaults.minDist, DEFAULT_MOVE.minDist)),
    maxDist: Math.max(0, numberOr(defaults.maxDist, DEFAULT_MOVE.maxDist)),
  };
  const actions = Array.isArray(source.actions)
    ? source.actions
        .filter(
          (item): item is Record<string, unknown> =>
            Boolean(item) && typeof item === 'object',
        )
        .map((item) => ({
          name: typeof item.name === 'string' ? item.name : '',
          ...(typeof item.minDist === 'number'
            ? { minDist: item.minDist }
            : {}),
          ...(typeof item.maxDist === 'number'
            ? { maxDist: item.maxDist }
            : {}),
        }))
        .filter((item) => item.name.length > 0)
    : [];
  return { default: base, actions };
}

function normalizeCategories(raw: unknown): ActionCategory[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (item): item is Record<string, unknown> =>
        Boolean(item) && typeof item === 'object',
    )
    .map((item) => ({
      id: typeof item.id === 'string' && item.id ? item.id : '动作',
      weight: Math.max(0, numberOr(item.weight, 0)),
      ...(item.noMirror === true ? { noMirror: true } : {}),
      actions: stringArray(item.actions),
    }))
    .filter((item) => item.actions.length > 0 && item.weight > 0);
}

function normalizeWeights(raw: unknown): AnimationWeights {
  const source =
    raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    idle: Math.max(0, numberOr(source.idle, DEFAULT_WEIGHTS.idle)),
    turn: Math.max(0, numberOr(source.turn, DEFAULT_WEIGHTS.turn)),
    move: Math.max(0, numberOr(source.move, DEFAULT_WEIGHTS.move)),
  };
}

/**
 * 动作显示名：只保留非空字符串，限长 40 个字符。
 * 只用于菜单展示，缺失时调用方退回动画名。
 */
export function normalizeLabels(raw: unknown): Record<string, string> {
  const labels: Record<string, string> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return labels;
  for (const [name, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!name || typeof value !== 'string') continue;
    const label = value.trim().slice(0, 40);
    if (label) labels[name] = label;
  }
  return labels;
}

function normalizeAnimations(
  raw: unknown,
  fallbackIdle?: string[],
): AnimationsConfig | null {
  if (!raw || typeof raw !== 'object') return null;
  const source = raw as Record<string, unknown>;
  const idle = stringArray(source.idle);
  if (idle.length === 0 && !fallbackIdle) return null;
  const sleepRaw = source.sleep;
  let sleep: SleepConfig | undefined;
  if (sleepRaw && typeof sleepRaw === 'object') {
    const s = sleepRaw as Record<string, unknown>;
    if (
      typeof s.start === 'string' &&
      typeof s.loop === 'string' &&
      typeof s.end === 'string'
    ) {
      sleep = { start: s.start, loop: s.loop, end: s.end };
      if (Array.isArray(s.poses)) {
        const poses = s.poses
          .filter(
            (pose): pose is Record<string, unknown> =>
              Boolean(pose) && typeof pose === 'object',
          )
          .map((pose) => ({
            start: typeof pose.start === 'string' ? pose.start : '',
            loop: typeof pose.loop === 'string' ? pose.loop : '',
            end: typeof pose.end === 'string' ? pose.end : '',
            ...(typeof pose.name === 'string' ? { name: pose.name } : {}),
            ...(pose.mirror === true ? { mirror: true } : {}),
          }))
          .filter((pose) => pose.start && pose.loop && pose.end);
        if (poses.length > 0) sleep.poses = poses;
      }
    }
  }
  return {
    idle: idle.length > 0 ? idle : (fallbackIdle ?? []),
    turn: stringArray(source.turn),
    clicks: stringArray(source.clicks),
    drag: stringArray(source.drag),
    moves: normalizeMoves(source.moves),
    categories: normalizeCategories(source.categories),
    workStatus: stringArray(source.workStatus),
    labels: normalizeLabels(source.labels),
    ...(sleep ? { sleep } : {}),
  };
}

function normalizeOutfits(raw: unknown): Record<string, OutfitConfig> {
  const outfits: Record<string, OutfitConfig> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return outfits;
  for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!PACK_PATTERN.test(id) || !value || typeof value !== 'object') continue;
    const source = value as Record<string, unknown>;
    const animations = normalizeAnimations(source.animations);
    const accessoryRaw = source.accessory as
      Record<string, unknown> | undefined;
    const accessory =
      accessoryRaw && typeof accessoryRaw.src === 'string'
        ? {
            src: accessoryRaw.src,
            ...(typeof accessoryRaw.x === 'number'
              ? { x: accessoryRaw.x }
              : {}),
            ...(typeof accessoryRaw.y === 'number'
              ? { y: accessoryRaw.y }
              : {}),
            ...(typeof accessoryRaw.w === 'number'
              ? { w: accessoryRaw.w }
              : {}),
          }
        : undefined;
    outfits[id] = {
      ...(typeof source.name === 'string' && source.name
        ? { name: source.name }
        : {}),
      ...(typeof source.size === 'number' ? { size: source.size } : {}),
      ...(animations ? { animations } : {}),
      ...(accessory ? { accessory } : {}),
    };
  }
  return outfits;
}

function normalize(raw: unknown, pack: string): PetConfig {
  if (!raw || typeof raw !== 'object') throw new Error('pet.jsonc 不是对象');
  const source = raw as Record<string, unknown>;
  const animationsRaw = (source.animations ?? {}) as Record<string, unknown>;
  const idle = stringArray(animationsRaw.idle);
  if (idle.length === 0) throw new Error('pet.jsonc 缺少 animations.idle');

  const animations = normalizeAnimations(animationsRaw, idle);
  if (!animations) throw new Error('pet.jsonc 的 animations 不合法');

  const positionRaw = (source.position ?? {}) as Record<string, unknown>;
  const corner = CORNERS.includes(positionRaw.corner as Corner)
    ? (positionRaw.corner as Corner)
    : 'bottom-right';
  const linesRaw = (source.lines ?? {}) as Record<string, unknown>;
  const physicsRaw = (source.physics ?? {}) as Record<string, unknown>;
  const aiRaw = (source.ai ?? {}) as Record<string, unknown>;
  const mutterRaw = (source.mutter ?? {}) as Record<string, unknown>;
  const minSeconds = Math.min(
    3600,
    Math.max(
      10,
      Math.round(numberOr(mutterRaw.minSeconds, DEFAULT_MUTTER.minSeconds)),
    ),
  );
  const maxSeconds = Math.min(
    3600,
    Math.max(
      minSeconds,
      Math.round(numberOr(mutterRaw.maxSeconds, DEFAULT_MUTTER.maxSeconds)),
    ),
  );
  const roamRaw = (source.roam ?? {}) as Record<string, unknown>;
  const dreamRaw = (source.dreamTalk ?? {}) as Record<string, unknown>;
  const voiceRaw = (source.voice ?? {}) as Record<string, unknown>;
  const menuRaw = (source.menu ?? {}) as Record<string, unknown>;

  return {
    pack,
    assetPack:
      typeof source.assetPack === 'string' &&
      PACK_PATTERN.test(source.assetPack)
        ? source.assetPack
        : pack,
    name:
      typeof source.name === 'string' && source.name ? source.name : 'Deskling',
    size: Math.min(800, Math.max(160, numberOr(source.size, 360))),
    outfit: typeof source.outfit === 'string' ? source.outfit : 'default',
    outfits: normalizeOutfits(source.outfits),
    position: {
      corner,
      marginX: numberOr(positionRaw.marginX, 24),
      marginY: numberOr(positionRaw.marginY, 24),
    },
    animations,
    animationWeights: normalizeWeights(source.animationWeights),
    menu: { actions: menuRaw.actions !== false },
    lines: {
      click: stringArray(linesRaw.click, DEFAULT_LINES.click),
      sleep:
        typeof linesRaw.sleep === 'string'
          ? linesRaw.sleep
          : DEFAULT_LINES.sleep,
      wake:
        typeof linesRaw.wake === 'string' ? linesRaw.wake : DEFAULT_LINES.wake,
      dream: stringArray(linesRaw.dream, DEFAULT_LINES.dream),
    },
    physics: {
      gravity: numberOr(physicsRaw.gravity, DEFAULT_PHYSICS.gravity),
      restitution: Math.min(
        1,
        Math.max(
          0,
          numberOr(physicsRaw.restitution, DEFAULT_PHYSICS.restitution),
        ),
      ),
      groundFriction: Math.max(
        0,
        numberOr(physicsRaw.groundFriction, DEFAULT_PHYSICS.groundFriction),
      ),
      throwPower: Math.max(
        0.1,
        numberOr(physicsRaw.throwPower, DEFAULT_PHYSICS.throwPower),
      ),
      maxThrowSpeed: Math.max(
        100,
        numberOr(physicsRaw.maxThrowSpeed, DEFAULT_PHYSICS.maxThrowSpeed),
      ),
      deadZoneSpeed: Math.max(
        0,
        numberOr(physicsRaw.deadZoneSpeed, DEFAULT_PHYSICS.deadZoneSpeed),
      ),
    },
    ai: {
      persona:
        typeof aiRaw.persona === 'string' && aiRaw.persona
          ? aiRaw.persona
          : DEFAULT_AI.persona,
      memoryRounds: Math.min(
        50,
        Math.max(
          1,
          Math.round(numberOr(aiRaw.memoryRounds, DEFAULT_AI.memoryRounds)),
        ),
      ),
    },
    mutter: {
      enabled: mutterRaw.enabled !== false,
      minSeconds,
      maxSeconds,
      lines: stringArray(mutterRaw.lines, DEFAULT_MUTTER.lines),
    },
    roam: {
      enabled: roamRaw.enabled === true,
      minSeconds: Math.min(
        3600,
        Math.max(
          10,
          Math.round(numberOr(roamRaw.minSeconds, DEFAULT_ROAM.minSeconds)),
        ),
      ),
      maxSeconds: Math.min(
        7200,
        Math.max(
          10,
          Math.round(numberOr(roamRaw.maxSeconds, DEFAULT_ROAM.maxSeconds)),
        ),
      ),
      speed: Math.min(
        600,
        Math.max(20, numberOr(roamRaw.speed, DEFAULT_ROAM.speed)),
      ),
    },
    dreamTalk: {
      enabled: dreamRaw.enabled !== false,
      minSeconds: Math.min(
        3600,
        Math.max(
          30,
          Math.round(numberOr(dreamRaw.minSeconds, DEFAULT_DREAM.minSeconds)),
        ),
      ),
      maxSeconds: Math.min(
        7200,
        Math.max(
          30,
          Math.round(numberOr(dreamRaw.maxSeconds, DEFAULT_DREAM.maxSeconds)),
        ),
      ),
    },
    voice: {
      edge:
        typeof voiceRaw.edge === 'string' && voiceRaw.edge
          ? voiceRaw.edge
          : DEFAULT_VOICE.edge,
      rate: Math.min(
        100,
        Math.max(-50, numberOr(voiceRaw.rate, DEFAULT_VOICE.rate)),
      ),
    },
  };
}

function applyOutfit(config: PetConfig, outfitId: string): PetConfig {
  const outfit = config.outfits[outfitId] ?? config.outfits.default;
  const id = config.outfits[outfitId]
    ? outfitId
    : config.outfits.default
      ? 'default'
      : outfitId;
  if (!outfit) return { ...config, outfit: id };
  const animations = outfit.animations;
  const sleep = animations?.sleep ?? config.animations.sleep;
  return {
    ...config,
    outfit: id,
    size: outfit.size ?? config.size,
    animations: {
      idle:
        animations?.idle && animations.idle.length > 0
          ? animations.idle
          : config.animations.idle,
      turn: animations?.turn ?? config.animations.turn,
      clicks: animations?.clicks ?? config.animations.clicks,
      drag: animations?.drag ?? config.animations.drag,
      moves:
        animations?.moves && animations.moves.actions.length > 0
          ? animations.moves
          : config.animations.moves,
      categories: animations?.categories ?? config.animations.categories,
      workStatus:
        animations?.workStatus && animations.workStatus.length > 0
          ? animations.workStatus
          : config.animations.workStatus,
      labels: { ...config.animations.labels, ...(animations?.labels ?? {}) },
      ...(sleep ? { sleep } : {}),
    },
  };
}

function safePack(pack: string): string {
  return PACK_PATTERN.test(pack) ? pack : 'lulu';
}

export async function loadPackBase(pack = 'lulu'): Promise<PetConfig> {
  const id = safePack(pack);
  if (isTauri) {
    await loadImportedPacks();
    // 宠物窗和设置窗各自有一份缓存；导入后另一窗口需要重新拉一次。
    if (!importedDirs.has(id)) await loadImportedPacks(true);
    if (importedDirs.has(id)) {
      try {
        const text = await invoke<string>('imported_pet_config', { pack: id });
        return normalize(parseJsonc(text), id);
      } catch {
        // 导入包被删/损坏时回落到默认宠物，避免整个宠物窗启动失败。
        if (id !== 'lulu') return loadPackBase('lulu');
      }
    }
    try {
      const info = await invoke<OverlayInfo>('pet_overlay_info', { pack: id });
      if (info.config) {
        const config = normalize(parseJsonc(info.config), id);
        overlayInfoByPack.set(id, {
          dir: info.dir,
          assets: new Set(info.assets),
        });
        return config;
      }
      overlayInfoByPack.delete(id);
    } catch {
      overlayInfoByPack.delete(id);
    }
  }
  const res = await fetch(`/pets/${id}/pet.jsonc`, { cache: 'no-store' });
  if (!res.ok) {
    if (id !== 'lulu') return loadPackBase('lulu');
    throw new Error(`读取 pet.jsonc 失败：HTTP ${res.status}`);
  }
  return normalize(parseJsonc(await res.text()), id);
}

export async function loadConfig(
  pack = 'lulu',
  outfit = 'default',
): Promise<PetConfig> {
  return applyOutfit(await loadPackBase(pack), outfit);
}

export async function loadPacks(): Promise<PetPackInfo[]> {
  const imported = await refreshImportedPacks();
  try {
    const res = await fetch('/pets/index.json', { cache: 'no-store' });
    if (res.ok) {
      const value = (await res.json()) as { pets?: unknown };
      if (Array.isArray(value.pets)) {
        const list = value.pets
          .filter(
            (item): item is Record<string, unknown> =>
              Boolean(item) && typeof item === 'object',
          )
          .map((item) => ({
            id: typeof item.id === 'string' ? safePack(item.id) : '',
            name: typeof item.name === 'string' ? item.name : '',
            description:
              typeof item.description === 'string'
                ? item.description
                : undefined,
            builtin: true,
          }))
          .filter((item) => item.id && item.name);
        if (list.length > 0) {
          return [
            ...list,
            ...imported
              .filter((pack) => !list.some((item) => item.id === pack.id))
              .map((pack) => ({ ...pack, builtin: false })),
          ];
        }
      }
    }
  } catch {
    /* 没索引就走默认列表 */
  }
  return [
    { id: 'lulu', name: 'Lulu', builtin: true },
    ...imported
      .filter((pack) => pack.id !== 'lulu')
      .map((pack) => ({ ...pack, builtin: false })),
  ];
}

export function animUrl(name: string, pack = 'lulu'): string {
  const id = safePack(pack);
  const dir = importedDirs.get(id);
  if (dir && isTauri) {
    return convertFileSrc(
      `${dir.replace(/[/]+$/, '')}/${ANIM_DIR}/${name}.${ANIM_EXT}`,
    );
  }
  const overlay = overlayInfoByPack.get(id);
  if (overlay && overlay.assets.has(name) && isTauri) {
    return convertFileSrc(
      `${overlay.dir.replace(/[/]+$/, '')}/${ANIM_DIR}/${name}.${ANIM_EXT}`,
    );
  }
  return `/pets/${id}/${ANIM_DIR}/${encodeURIComponent(name)}.${ANIM_EXT}`;
}

export function accessoryOf(config: PetConfig): AccessoryConfig | undefined {
  return config.outfits[config.outfit]?.accessory;
}
