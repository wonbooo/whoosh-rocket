import { invoke } from '@tauri-apps/api/core';
import { useEffect, useState } from 'react';

import { voiceProviderOptions } from '../voice/providers';
import type { VoiceAudio, VoiceInfo, VoiceStatus } from '../voice/useVoice';
import { useRef } from 'react';
import { Section, Row, Toggle, Slider } from './SettingsControls';
import type { AppSettings } from './types';
type Options = {
  draft: AppSettings;
  setField: <K extends keyof AppSettings>(
    key: K,
    value: AppSettings[K],
  ) => void;
};

const isTauri = '__TAURI_INTERNALS__' in window;
export function VoiceOptions({ draft, setField }: Options) {
  const [voiceList, setVoiceList] = useState<VoiceInfo[]>([]);
  const [voiceStatus, setVoiceStatus] = useState<VoiceStatus | null>(null);
  const [voiceTest, setVoiceTest] = useState('');

  const playback = useRef<HTMLAudioElement | null>(null);
  const request = useRef(0);
  useEffect(
    () => () => {
      request.current++;
      playback.current?.pause();
    },
    [],
  );
  useEffect(() => {
    if (!isTauri) return;
    void invoke<VoiceInfo[]>('voice_voices')
      .then(setVoiceList)
      .catch(() => {});
    void invoke<VoiceStatus>('voice_status')
      .then(setVoiceStatus)
      .catch(() => {});
  }, []);

  const testVoice = async () => {
    if (!isTauri) return;
    const ticket = ++request.current;
    playback.current?.pause();
    setVoiceTest('合成中…');
    try {
      const result = await invoke<VoiceAudio>('voice_speak', {
        text: '你好呀，我是 Deskling。',
        voice: draft.voice.voice,
        rate: draft.voice.rate,
      });
      if (ticket !== request.current) return;
      const audio = new Audio(result.dataUrl);
      playback.current = audio;
      audio.volume = Math.max(0, Math.min(1, draft.voice.volume));
      setVoiceTest('播放中…');
      audio.onended = () =>
        ticket === request.current && setVoiceTest('播放完成');
      await audio.play();
    } catch (reason) {
      if (ticket !== request.current) return;
      setVoiceTest(`失败：${String(reason)}`);
    }
  };

  const checkVoice = async () => {
    if (!isTauri) return;
    setVoiceTest('启动语音服务…');
    try {
      const value = await invoke<VoiceStatus>('voice_start');
      setVoiceStatus(value);
      setVoiceTest(
        value.ready ? '语音服务已就绪' : (value.error ?? '启动失败'),
      );
    } catch (reason) {
      setVoiceTest(`失败：${String(reason)}`);
    }
  };

  return (
    <div className="flex max-w-[620px] flex-col gap-4">
      <Section
        title="朗读"
        note="聊天语音输入默认尝试 Web Speech。Windows 支持系统离线识别。macOS 和 Linux 可配置 WHOOSH_WHISPER_MODEL 使用本机 whisper-cli 和 FFmpeg，启用后仅在点击麦克风时录音。"
      >
        <Toggle
          checked={draft.voice.enabled}
          onChange={(value) =>
            setField('voice', { ...draft.voice, enabled: value })
          }
          label="启用语音"
          desc="关闭后所有自动播报都静音。"
        />
        <Row label="语音来源">
          <select
            className="cute-input w-[190px]"
            value={draft.voice.provider}
            onChange={(event) =>
              setField('voice', {
                ...draft.voice,
                provider: event.target.value,
              })
            }
          >
            {voiceProviderOptions().map((provider) => (
              <option key={provider.id} value={provider.id}>
                {provider.label}
              </option>
            ))}
          </select>
        </Row>
        <Row label="角色音色">
          <select
            className="cute-input w-[230px]"
            value={draft.voice.voice}
            onChange={(event) =>
              setField('voice', {
                ...draft.voice,
                voice: event.target.value,
              })
            }
          >
            {(voiceList.length > 0 ? voiceList : []).map((voice) => (
              <option key={voice.id} value={voice.id}>
                {voice.name} · {voice.tag}
              </option>
            ))}
            {voiceList.length === 0 && (
              <option value={draft.voice.voice}>晓伊 · 女 · 活泼</option>
            )}
          </select>
        </Row>
        <Row label="语速">
          <Slider
            value={draft.voice.rate}
            min={-50}
            max={100}
            step={5}
            suffix="%"
            onChange={(value) =>
              setField('voice', { ...draft.voice, rate: value })
            }
          />
        </Row>
        <Row label="音量">
          <Slider
            value={draft.voice.volume}
            min={0}
            max={1}
            step={0.05}
            onChange={(value) =>
              setField('voice', { ...draft.voice, volume: value })
            }
          />
        </Row>
        <Row label="按句播放" desc="长回复拆成句子逐句合成、预取下一句。">
          <button
            type="button"
            className={`cute-btn ${draft.voice.perSentence ? '!bg-[#eef3ff] !text-[#3b66d9]' : ''}`}
            onClick={() =>
              setField('voice', {
                ...draft.voice,
                perSentence: !draft.voice.perSentence,
              })
            }
          >
            {draft.voice.perSentence ? '开' : '关'}
          </button>
        </Row>
        <div className="flex flex-wrap gap-2 pt-1">
          <button
            type="button"
            className="cute-btn"
            onClick={() => void checkVoice()}
          >
            启动并检查语音
          </button>
          <button
            type="button"
            className="cute-btn-primary"
            onClick={() => void testVoice()}
          >
            试听
          </button>
          <span className="self-center text-[11px] text-[rgba(43,43,43,0.5)]">
            {voiceTest ||
              (voiceStatus?.ready ? '语音服务已就绪' : '语音服务未启动')}
          </span>
        </div>
      </Section>

      <Section title="什么时候念">
        <Toggle
          checked={draft.voice.speakChat}
          onChange={(value) =>
            setField('voice', { ...draft.voice, speakChat: value })
          }
          label="对话回复"
          desc="回复完成后自动朗读。"
        />
        <Toggle
          checked={draft.voice.speakMutter}
          onChange={(value) =>
            setField('voice', { ...draft.voice, speakMutter: value })
          }
          label="自动碎碎念"
          desc="默认开启；点右键「碎碎念」也会念。"
        />
        <Toggle
          checked={draft.voice.speakReminders}
          onChange={(value) =>
            setField('voice', { ...draft.voice, speakReminders: value })
          }
          label="待办提醒"
          desc="到点提醒时朗读气泡内容。"
        />
      </Section>
    </div>
  );
}
