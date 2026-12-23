/** 应用设置：与 Rust `settings.rs` 的 AppSettings 对齐。 */

export type Corner = 'bottom-right' | 'bottom-left' | 'top-right' | 'top-left';

export type PositionSettings = {
  corner: Corner;
  marginX: number;
  marginY: number;
  remember: boolean;
  x: number | null;
  y: number | null;
};

export type PhysicsSettings = {
  gravity: number;
  restitution: number;
  groundFriction: number;
  throwPower: number;
  maxThrowSpeed: number;
  deadZoneSpeed: number;
};

export type AnimationOverrides = {
  idle: string[] | null;
  clicks: string[] | null;
  drag: string[] | null;
  sleepStart: string | null;
  sleepLoop: string | null;
  sleepEnd: string | null;
};

export type RoamSettings = {
  enabled: boolean;
  minSeconds: number;
  maxSeconds: number;
  speed: number;
};

export type DreamTalkSettings = {
  enabled: boolean;
  minSeconds: number;
  maxSeconds: number;
};

export type ForegroundSettings = {
  enabled: boolean;
  react: boolean;
  shareTitle: boolean;
  pollSeconds: number;
};

export type PetSettings = {
  pack: string;
  outfit: string;
  size: number | null;
  position: PositionSettings | null;
  physics: PhysicsSettings | null;
  animations: AnimationOverrides | null;
  roam: RoamSettings;
  dreamTalk: DreamTalkSettings;
  foreground: ForegroundSettings;
};

export type VoiceSettings = {
  enabled: boolean;
  /** 语音 provider id；内置 edge / system，也可由注册表添加自定义实现。 */
  provider: string;
  voice: string;
  rate: number;
  volume: number;
  speakChat: boolean;
  speakMutter: boolean;
  speakReminders: boolean;
  perSentence: boolean;
};

export type ChatSettings = {
  showUsage: boolean;
  historyImages: boolean;
  maxHistoryImages: number;
  memes: boolean;
  tools: boolean;
  aiMutter: boolean;
  aiMutterChance: number;
};

export type SensorSettings = {
  /** 手机/平板：倾斜设备改变重力方向。 */
  tiltGravity: boolean;
  /** 手机/平板：摇一摇把宠物甩出去。 */
  shakeThrow: boolean;
  /** 碰撞时振动（支持的浏览器）。 */
  haptics: boolean;
};

export type BehaviorSettings = {
  persona: string;
  mutterEnabled: boolean;
  mutterMinSeconds: number;
  mutterMaxSeconds: number;
  memoryRounds: number;
  /** 点击宠物时的短音效。 */
  clickSound: boolean;
  /** 窗口失焦时弹系统通知。 */
  notifications: boolean;
  /** 持久化长期记忆。 */
  longTermMemory: boolean;
  /** 手机/平板传感器开关。 */
  sensors: SensorSettings;
};

export type AppearanceSettings = {
  fontScale: number;
};

export type AppSettings = {
  version: number;
  appearance: AppearanceSettings;
  pet: PetSettings;
  extras: PetSettings[];
  voice: VoiceSettings;
  chat: ChatSettings;
  behavior: BehaviorSettings;
  updatedAt: number;
};

export type SettingsEnvelope = {
  exists: boolean;
  settings: AppSettings;
};

export const DEFAULT_SETTINGS: AppSettings = {
  version: 1,
  appearance: { fontScale: 1 },
  pet: {
    pack: 'lulu',
    outfit: 'default',
    size: null,
    position: null,
    physics: null,
    animations: null,
    roam: { enabled: false, minSeconds: 90, maxSeconds: 240, speed: 110 },
    dreamTalk: { enabled: true, minSeconds: 480, maxSeconds: 1200 },
    foreground: {
      enabled: false,
      react: true,
      shareTitle: false,
      pollSeconds: 8,
    },
  },
  extras: [],
  voice: {
    enabled: true,
    provider: 'edge',
    voice: 'zh-CN-XiaoyiNeural',
    rate: 0,
    volume: 1,
    speakChat: true,
    speakMutter: true,
    speakReminders: true,
    perSentence: true,
  },
  chat: {
    showUsage: true,
    historyImages: true,
    maxHistoryImages: 4,
    memes: true,
    tools: true,
    aiMutter: false,
    aiMutterChance: 25,
  },
  behavior: {
    persona: '',
    mutterEnabled: true,
    mutterMinSeconds: 90,
    mutterMaxSeconds: 240,
    memoryRounds: 10,
    clickSound: true,
    notifications: true,
    longTermMemory: true,
    sensors: { tiltGravity: false, shakeThrow: false, haptics: false },
  },
  updatedAt: 0,
};

/** 深合并：旧 settings.json 缺字段时补默认值；数组按整份替换。 */
export function mergeSettings(raw: unknown): AppSettings {
  const source = (raw ?? {}) as Record<string, unknown>;
  const base = DEFAULT_SETTINGS;
  const obj = (value: unknown, fallback: Record<string, unknown>) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : fallback;
  const bool = (value: unknown, fallback: boolean) =>
    typeof value === 'boolean' ? value : fallback;
  const num = (value: unknown, fallback: number) =>
    typeof value === 'number' && Number.isFinite(value) ? value : fallback;
  const str = (value: unknown, fallback: string) =>
    typeof value === 'string' ? value : fallback;
  const opt = <T>(value: unknown, map: (v: unknown) => T | null): T | null =>
    value === null || value === undefined ? null : map(value);

  const appearanceRaw = obj(source.appearance, {});
  const petRaw = obj(source.pet, {});
  const positionRaw = petRaw.position ? obj(petRaw.position, {}) : null;
  const physicsRaw = petRaw.physics ? obj(petRaw.physics, {}) : null;
  const animationsRaw = petRaw.animations ? obj(petRaw.animations, {}) : null;
  const roamRaw = obj(petRaw.roam, {});
  const dreamRaw = obj(petRaw.dreamTalk, {});
  const foregroundRaw = obj(petRaw.foreground, {});
  const voiceRaw = obj(source.voice, {});
  const chatRaw = obj(source.chat, {});
  const behaviorRaw = obj(source.behavior, {});
  const sensorsRaw = obj(behaviorRaw.sensors, {});

  const stringList = (value: unknown): string[] | null =>
    Array.isArray(value)
      ? value.filter(
          (item): item is string => typeof item === 'string' && item.length > 0,
        )
      : null;

  const extrasRaw = Array.isArray(source.extras)
    ? source.extras.slice(0, 2)
    : [];
  const extras = extrasRaw.map((item) => mergeSettings({ pet: item }).pet);

  return {
    version: 1,
    appearance: {
      fontScale: num(appearanceRaw.fontScale, base.appearance.fontScale),
    },
    pet: {
      pack: str(petRaw.pack, base.pet.pack),
      outfit: str(petRaw.outfit, base.pet.outfit),
      size: opt(petRaw.size, (v) => (typeof v === 'number' ? v : null)),
      position: positionRaw
        ? {
            corner: (
              ['bottom-right', 'bottom-left', 'top-right', 'top-left'] as const
            ).includes(positionRaw.corner as Corner)
              ? (positionRaw.corner as Corner)
              : 'bottom-right',
            marginX: num(positionRaw.marginX, 24),
            marginY: num(positionRaw.marginY, 24),
            remember: bool(positionRaw.remember, false),
            x: opt(positionRaw.x, (v) => (typeof v === 'number' ? v : null)),
            y: opt(positionRaw.y, (v) => (typeof v === 'number' ? v : null)),
          }
        : null,
      physics: physicsRaw
        ? {
            gravity: num(physicsRaw.gravity, 1400),
            restitution: num(physicsRaw.restitution, 0.78),
            groundFriction: num(physicsRaw.groundFriction, 2.5),
            throwPower: num(physicsRaw.throwPower, 1),
            maxThrowSpeed: num(physicsRaw.maxThrowSpeed, 3600),
            deadZoneSpeed: num(physicsRaw.deadZoneSpeed, 500),
          }
        : null,
      animations: animationsRaw
        ? {
            idle: stringList(animationsRaw.idle),
            clicks: stringList(animationsRaw.clicks),
            drag: stringList(animationsRaw.drag),
            sleepStart: opt(animationsRaw.sleepStart, (v) =>
              typeof v === 'string' ? v : null,
            ),
            sleepLoop: opt(animationsRaw.sleepLoop, (v) =>
              typeof v === 'string' ? v : null,
            ),
            sleepEnd: opt(animationsRaw.sleepEnd, (v) =>
              typeof v === 'string' ? v : null,
            ),
          }
        : null,
      roam: {
        enabled: bool(roamRaw.enabled, false),
        minSeconds: num(roamRaw.minSeconds, 90),
        maxSeconds: num(roamRaw.maxSeconds, 240),
        speed: num(roamRaw.speed, 110),
      },
      dreamTalk: {
        enabled: bool(dreamRaw.enabled, true),
        minSeconds: num(dreamRaw.minSeconds, 480),
        maxSeconds: num(dreamRaw.maxSeconds, 1200),
      },
      foreground: {
        enabled: bool(foregroundRaw.enabled, false),
        react: bool(foregroundRaw.react, true),
        shareTitle: bool(foregroundRaw.shareTitle, false),
        pollSeconds: num(foregroundRaw.pollSeconds, 8),
      },
    },
    extras,
    voice: {
      enabled: bool(voiceRaw.enabled, base.voice.enabled),
      provider: str(voiceRaw.provider, base.voice.provider),
      voice: str(voiceRaw.voice, base.voice.voice),
      rate: num(voiceRaw.rate, base.voice.rate),
      volume: num(voiceRaw.volume, base.voice.volume),
      speakChat: bool(voiceRaw.speakChat, true),
      speakMutter: bool(voiceRaw.speakMutter, true),
      speakReminders: bool(voiceRaw.speakReminders, true),
      perSentence: bool(voiceRaw.perSentence, true),
    },
    chat: {
      showUsage: bool(chatRaw.showUsage, true),
      historyImages: bool(chatRaw.historyImages, true),
      maxHistoryImages: num(chatRaw.maxHistoryImages, 4),
      memes: bool(chatRaw.memes, true),
      tools: bool(chatRaw.tools, true),
      aiMutter: bool(chatRaw.aiMutter, false),
      aiMutterChance: num(chatRaw.aiMutterChance, 25),
    },
    behavior: {
      persona: str(behaviorRaw.persona, ''),
      mutterEnabled: bool(behaviorRaw.mutterEnabled, true),
      mutterMinSeconds: num(behaviorRaw.mutterMinSeconds, 90),
      mutterMaxSeconds: num(behaviorRaw.mutterMaxSeconds, 240),
      memoryRounds: num(behaviorRaw.memoryRounds, 10),
      clickSound: bool(behaviorRaw.clickSound, true),
      notifications: bool(behaviorRaw.notifications, true),
      longTermMemory: bool(behaviorRaw.longTermMemory, true),
      sensors: {
        tiltGravity: bool(sensorsRaw.tiltGravity, false),
        shakeThrow: bool(sensorsRaw.shakeThrow, false),
        haptics: bool(sensorsRaw.haptics, false),
      },
    },
    updatedAt: num(source.updatedAt, 0),
  };
}
