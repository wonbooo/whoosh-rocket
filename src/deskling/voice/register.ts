import { registerVoiceProvider, type VoiceProvider } from './providers';

/**
 * 自定义语音来源的注册入口。
 *
 * 这里会在宠物窗和设置窗各自执行一次，所以设置页能看到同样的来源。
 * 需要追加实现时，把 provider 放进下面的数组（或直接调用 registerVoiceProvider）：
 *
 * ```ts
 * const customVoiceProviders: VoiceProvider[] = [
 *   {
 *     id: 'my-tts',
 *     label: '我的语音',
 *     async speak({ sentences, volume }) {
 *       // 逐句播放；返回 true 表示成功。
 *       return true;
 *     },
 *     stop() {
 *       // 停止当前播放。
 *     },
 *   },
 * ];
 * ```
 */
const customVoiceProviders: VoiceProvider[] = [];

export function registerVoiceProviders(): void {
  for (const provider of customVoiceProviders) registerVoiceProvider(provider);
}
