import type { PetConfig } from '../../config';
import type { EnvironmentFacts, Todo } from '../../types';

export type AiEvent =
  | { kind: 'delta'; text: string }
  | { kind: 'done'; text: string }
  | { kind: 'error'; message: string }
  | { kind: 'tool'; name: string; state: 'call' | 'done'; detail: string };

export type TokenUsage = {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  estimated?: boolean;
};

export type ChatMessage = {
  role: 'user' | 'assistant';
  content: string;
  ts: number;
  images?: string[];
  usage?: TokenUsage;
};

export type ChatResult = {
  text: string;
  history: ChatMessage[];
  cancelled: boolean;
  usage?: TokenUsage;
  todosChanged?: boolean;
};

export type ToolTrace = {
  name: string;
  state: 'call' | 'done';
  detail?: string;
};

export type AiSettings = {
  base_url: string;
  model: string;
  temperature: number;
};

export type SidecarStatus = {
  running: boolean;
  ready: boolean;
  pid: number | null;
  port: number;
  key_set: boolean;
  error: string | null;
};

/** 渲染用消息：text 已经去掉 [anim:] 标记，images 是 data URL。 */
export type RenderedMessage = {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  images?: string[];
  error?: boolean;
  actions?: boolean;
  pending?: boolean;
  usage?: TokenUsage;
  tools?: ToolTrace[];
};

export const PRESETS: Record<string, { base_url: string; model: string }> = {
  deepseek: { base_url: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
  openai: { base_url: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
  freellmapi: { base_url: 'http://127.0.0.1:3001/v1', model: 'auto' },
  ollama: { base_url: 'http://127.0.0.1:11434/v1', model: 'qwen2.5:7b' },
  lmstudio: { base_url: 'http://127.0.0.1:1234/v1', model: 'local-model' },
};

export function newId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

/** 一条长期记忆，与 Rust memory.json 对齐。 */
export type MemoryEntry = {
  id: string;
  text: string;
  source: string;
  createdAt: number;
};

export function stripTags(text: string): string {
  return text
    .replace(/\[anim:[^\]]+\]/g, '')
    .replace(/\[图[:：][^\]]+\]/g, '')
    .replace(/\[记住[:：][^\]]+\]/g, '')
    .trim();
}

/** 抽出回复里的 `[记住: …]` 标记。 */
export function parseMemories(text: string): string[] {
  const values: string[] = [];
  const pattern = /\[记住[:：]([^\]]+)\]/g;
  for (let match = pattern.exec(text); match; match = pattern.exec(text)) {
    const value = match[1]!.trim();
    if (value) values.push(value);
  }
  return values;
}

export function parseAction(text: string, allowed: string[]): string | null {
  const match = /\[anim:([^\]]+)\]/.exec(text);
  if (!match) return null;
  const name = match[1]!.trim();
  return allowed.includes(name) ? name : null;
}

export function isEmbeddedBase(baseUrl: string): boolean {
  return /(?:127\.0\.0\.1|localhost):3001/.test(baseUrl);
}

export function detectPreset(baseUrl: string, model: string): string {
  for (const [key, preset] of Object.entries(PRESETS)) {
    if (preset.base_url === baseUrl && preset.model === model) return key;
  }
  return 'custom';
}

export function keyStatus(baseUrl: string, hasKey: boolean): string {
  if (isEmbeddedBase(baseUrl)) {
    return hasKey
      ? '内置 FreeLLMAPI 已就绪，Key 自动读取，不用填。'
      : '内置 FreeLLMAPI 还在启动，等几秒或点下方「启动」。';
  }
  return hasKey
    ? 'API Key 已保存在系统凭据管理器。'
    : '还没有 API Key（本地 mock 可不填）。';
}

export function systemPrompt(
  config: PetConfig,
  todos: Todo[] = [],
  environment: EnvironmentFacts | null = null,
  memes: { name: string; desc: string }[] = [],
  toolsEnabled = false,
  foregroundLine = '',
  longTermMemory = false,
  marketLine = '',
): string {
  const now = new Date();
  const actions = config.animations.clicks;
  const pending = todos.filter((todo) => !todo.done).slice(0, 8);
  const context: string[] = [];
  if (pending.length > 0) {
    context.push(
      `待办（未完成）：${pending.map((todo) => todo.text).join('；')}。`,
    );
  }
  if (memes.length > 0) {
    context.push(
      '可发表情包：\n' +
        memes.map((meme) => `- ${meme.name}：${meme.desc}`).join('\n'),
    );
  }

  const place = [environment?.region, environment?.city]
    .filter(Boolean)
    .join('');
  const weather = environment?.weather;
  const envLine =
    (place ? `你在${place}（按网络粗估，不一定准），` : '') +
    (weather
      ? `外面${weather.summary}，气温 ${numText(weather.temperatureC)}°C，体感 ${numText(weather.apparentC)}°C，湿度 ${numText(weather.humidityPercent)}%，风速 ${numText(weather.windKph)} km/h`
      : '外面的天气这次没查到，主人问起就说不知道、别编') +
    '。这只是背景，不必刻意报时，也别句句都提。';

  return [
    config.ai.persona,
    `现在是 ${now.toLocaleString('zh-CN')}。`,
    '【当下】' + envLine,
    foregroundLine
      ? `【前台】${foregroundLine}只作为背景，不要主动打扰主人。`
      : '',
    marketLine
      ? `【行情】${marketLine}这些是自选的最新报价，主人问起可以直接用；不要主动频繁播报。`
      : '',
    ...context,
    actions.length > 0 ? `可表演的动作：${actions.join('、')}。` : '',
    '主人可能会发图片；能看就结合图片说，不能看就直说。',
    '你看到的待办、天气和行情是应用提供的当前数据；你不能自己查实时信息或修改待办。',
    toolsEnabled
      ? '你可以调用应用提供的工具查询时间/天气/行情/系统资源/待办，或在主人明确要求时新增/完成待办、表演动作。工具结果以 JSON 返回；不需要工具就直接回答。'
      : '',
    '回复要短，像宠物说话。想演动作时在回复末尾加 [anim:动作名]，只能从上面的列表里选，不要解释这个标记。',
    memes.length > 0
      ? '想发表情包时在回复末尾加 [图:名称]，只能从上面的表情列表里选，一张回复最多一张，不要解释这个标记。'
      : '',
    longTermMemory
      ? '如果主人告诉了你值得长期记住的事实（称呼、喜好、住址、重要日期等），在回复末尾加 [记住: 一句话事实]，系统会保存；不要解释这个标记，也不要主动复述记忆。'
      : '',
  ]
    .filter(Boolean)
    .join('\n');
}

function numText(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

/** 小图直接用原图；大图缩到最长边 1024 并转 JPEG，避免 base64 把请求撑爆。 */
export async function imageToDataUrl(file: File): Promise<string> {
  const original = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error ?? new Error('读取图片失败'));
    reader.readAsDataURL(file);
  });
  if (original.length <= 900_000) return original;
  try {
    const img = new Image();
    img.src = original;
    await img.decode();
    const max = 1024;
    const scale = Math.min(1, max / Math.max(img.width, img.height));
    const w = Math.max(1, Math.round(img.width * scale));
    const h = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return original;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    return canvas.toDataURL('image/jpeg', 0.85);
  } catch {
    return original;
  }
}
