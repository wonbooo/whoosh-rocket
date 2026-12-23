import { describe, expect, test } from 'vitest';
import {
  getVoiceProvider,
  listVoiceProviders,
  registerVoiceProvider,
  voiceProviderOptions,
} from './providers';

describe('voice provider registry', () => {
  test('设置页列表包含内置来源', () => {
    const ids = voiceProviderOptions().map((option) => option.id);
    expect(ids).toContain('edge');
    expect(ids).toContain('system');
    expect(ids).toContain('none');
  });

  test('注册后能按 id 取到，并出现在列表里', () => {
    registerVoiceProvider({
      id: 'test-provider',
      label: '测试语音',
      async speak() {
        return true;
      },
    });
    expect(getVoiceProvider('test-provider')?.label).toBe('测试语音');
    expect(
      listVoiceProviders().some((provider) => provider.id === 'test-provider'),
    ).toBe(true);
    expect(
      voiceProviderOptions().some((option) => option.id === 'test-provider'),
    ).toBe(true);
  });

  test('空 id 拒绝注册', () => {
    expect(() =>
      registerVoiceProvider({
        id: ' ',
        label: 'x',
        async speak() {
          return true;
        },
      }),
    ).toThrow();
  });
});
