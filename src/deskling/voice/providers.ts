/**
 * 语音 provider 槽位：第三方/自定义朗读实现在这里注册，设置页按 id 选择。
 * 内置 edge / system 由 useVoice 直接处理；本注册表只放追加实现。
 * @module voice/providers
 */

/** 一个可选的语音来源。 */
export interface VoiceProviderInfo {
  id: string;
  label: string;
}

/** 调用自定义 provider 时传入的上下文。 */
export interface VoiceProviderContext {
  /** 已按句切分好的文本；provider 可以逐句播，也可以自己合并。 */
  sentences: string[];
  /** 设置里选中的音色 id（对自定义 provider 仅作提示）。 */
  voice: string;
  /** 语速偏移百分比（-50..100）。 */
  rate: number;
  /** 音量 0..1。 */
  volume: number;
  /** 是否桌面版；自定义 provider 可以按需忽略。 */
  isDesktop: boolean;
}

/** 自定义语音实现。 */
export interface VoiceProvider {
  id: string;
  label: string;
  /** 朗读；返回是否成功。失败可以 throw，由 useVoice 记录。 */
  speak(context: VoiceProviderContext): Promise<boolean>;
  /** 中止当前朗读；useVoice 在 stop() 时调用。 */
  stop?: () => void;
}

const providers = new Map<string, VoiceProvider>();

/** 注册（或覆盖）一个自定义语音来源。 */
export function registerVoiceProvider(provider: VoiceProvider): void {
  if (!provider.id.trim()) throw new Error('语音 provider id 不能为空');
  providers.set(provider.id, provider);
}

/** 已注册的自定义来源，按注册顺序。 */
export function listVoiceProviders(): VoiceProvider[] {
  return [...providers.values()];
}

/** 按 id 取自定义来源；内置 edge/system 不在这里。 */
export function getVoiceProvider(id: string): VoiceProvider | undefined {
  return providers.get(id);
}

/** 设置页下拉的完整来源列表（内置 + 自定义）。 */
export function voiceProviderOptions(): VoiceProviderInfo[] {
  return [
    { id: 'edge', label: 'Edge 在线角色音色' },
    { id: 'system', label: '系统语音' },
    ...listVoiceProviders().map((provider) => ({
      id: provider.id,
      label: provider.label,
    })),
    { id: 'none', label: '不朗读' },
  ];
}
