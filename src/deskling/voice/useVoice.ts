import { invoke } from '@tauri-apps/api/core';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { AppSettings } from '../settings/types';
import { getVoiceProvider } from './providers';

export type VoiceInfo = {
  id: string;
  name: string;
  tag: string;
  lang: string;
};

export type VoiceAudio = {
  dataUrl: string;
  cached: boolean;
  bytes: number;
};

export type VoiceStatus = {
  running: boolean;
  ready: boolean;
  port: number;
  error: string | null;
};

export const FALLBACK_VOICES: VoiceInfo[] = [
  { id: 'zh-CN-XiaoxiaoNeural', name: '晓晓', tag: '女 · 温柔', lang: 'zh-CN' },
  { id: 'zh-CN-XiaoyiNeural', name: '晓伊', tag: '女 · 活泼', lang: 'zh-CN' },
  { id: 'zh-CN-YunxiNeural', name: '云希', tag: '男 · 年轻', lang: 'zh-CN' },
  { id: 'zh-CN-YunjianNeural', name: '云健', tag: '男 · 沉稳', lang: 'zh-CN' },
  { id: 'zh-CN-YunyangNeural', name: '云扬', tag: '男 · 播报', lang: 'zh-CN' },
  { id: 'zh-CN-XiaochenNeural', name: '晓辰', tag: '女 · 自然', lang: 'zh-CN' },
  { id: 'zh-CN-XiaohanNeural', name: '晓涵', tag: '女 · 温暖', lang: 'zh-CN' },
  { id: 'zh-CN-YunfengNeural', name: '云枫', tag: '男 · 磁性', lang: 'zh-CN' },
];

type Logger = (tag: string, data: Record<string, unknown>) => void;

/** 去掉不该念出来的标记/格式，保留自然标点。 */
export function speechText(text: string): string {
  return text
    .replace(/\[anim:[^\]]+\]/g, '')
    .replace(/\[图[:：][^\]]+\]/g, '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/[*_#>~]/g, '')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** 按句切分：中文标点优先；过短的碎片并到下一句，过长的再硬切。 */
export function splitSentences(text: string, maxChars = 160): string[] {
  const clean = speechText(text);
  if (!clean) return [];
  const raw = clean.match(/[^。！？!?；;\n]+[。！？!?；;]?/g) ?? [clean];
  const parts: string[] = [];
  let buffer = '';
  for (const piece of raw) {
    const part = piece.trim();
    if (!part) continue;
    if (buffer && (buffer + part).length <= 36) {
      buffer += part;
      continue;
    }
    if (buffer) {
      parts.push(buffer);
      buffer = '';
    }
    if (part.length <= maxChars) {
      buffer = part;
    } else {
      for (let i = 0; i < part.length; i += maxChars)
        parts.push(part.slice(i, i + maxChars));
    }
  }
  if (buffer) parts.push(buffer);
  return parts.length > 0 ? parts : [clean];
}

function waitAudio(
  audio: HTMLAudioElement,
  gen: number,
  current: () => number,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const done = (): void => {
      audio.onended = null;
      audio.onerror = null;
      resolve();
    };
    audio.onended = () => {
      if (gen !== current()) return resolve();
      done();
    };
    audio.onerror = () => {
      audio.onended = null;
      audio.onerror = null;
      if (gen !== current()) return resolve();
      reject(new Error('音频播放失败'));
    };
    void audio.play().catch((error: unknown) => {
      audio.onended = null;
      audio.onerror = null;
      reject(error instanceof Error ? error : new Error(String(error)));
    });
  });
}

function systemSpeak(
  sentences: string[],
  gen: number,
  current: () => number,
  rate: number,
  volume = 1,
): Promise<void> {
  if (!('speechSynthesis' in window))
    return Promise.reject(new Error('系统没有语音合成'));
  const synth = window.speechSynthesis;
  synth.cancel();
  const voices = synth.getVoices();
  const voice = voices.find((v) => /^zh(-|_)/i.test(v.lang)) ?? voices[0];
  return sentences.reduce<Promise<void>>(
    (chain, sentence) =>
      chain.then(
        () =>
          new Promise<void>((resolve, reject) => {
            if (gen !== current()) return resolve();
            const utter = new SpeechSynthesisUtterance(sentence);
            utter.lang = 'zh-CN';
            utter.rate = Math.min(2, Math.max(0.5, 1 + rate / 100));
            utter.volume = Math.max(0, Math.min(1, volume));
            if (voice) utter.voice = voice;
            utter.onend = () => resolve();
            utter.onerror = () => reject(new Error('系统语音播放失败'));
            synth.speak(utter);
          }),
      ),
    Promise.resolve(),
  );
}

/**
 * 全局朗读：Edge 角色音色优先，失败回落系统语音。
 * 同一时间只播一条；stop() 会让在途的合成结果失效。
 */
export function useVoice(
  settings: AppSettings,
  isDesktop: boolean,
  log: Logger,
) {
  const [voices, setVoices] = useState<VoiceInfo[]>(FALLBACK_VOICES);
  const [status, setStatus] = useState<'idle' | 'starting' | 'ready' | 'error'>(
    'idle',
  );
  const [error, setError] = useState('');
  const [speaking, setSpeaking] = useState(false);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const generation = useRef(0);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const cache = useRef(new Map<string, string>());

  useEffect(() => {
    if (!isDesktop) return;
    void invoke<VoiceInfo[]>('voice_voices')
      .then((list) => {
        if (list.length > 0) setVoices(list);
      })
      .catch(() => {});
    void invoke<VoiceStatus>('voice_status')
      .then((value) => {
        if (value.ready) setStatus('ready');
        if (value.error) setError(value.error);
      })
      .catch(() => {});
  }, [isDesktop]);

  const stop = useCallback(() => {
    generation.current += 1;
    getVoiceProvider(settingsRef.current.voice.provider)?.stop?.();
    const audio = audioRef.current;
    if (audio) {
      audio.onended = null;
      audio.onerror = null;
      audio.pause();
      audio.removeAttribute('src');
      audioRef.current = null;
    }
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    setSpeaking(false);
  }, []);

  const warmup = useCallback(async (): Promise<VoiceStatus | null> => {
    if (!isDesktop) return null;
    setStatus('starting');
    try {
      const value = await invoke<VoiceStatus>('voice_start');
      setStatus(value.ready ? 'ready' : 'error');
      setError(value.error ?? '');
      return value;
    } catch (reason) {
      setStatus('error');
      setError(String(reason));
      return null;
    }
  }, [isDesktop]);

  const synthesize = useCallback(
    async (text: string): Promise<string> => {
      const voice = settingsRef.current.voice;
      const key = `${voice.voice}|${voice.rate}|${text}`;
      const hit = cache.current.get(key);
      if (hit) return hit;
      if (!isDesktop) throw new Error('朗读只在桌面版可用');
      const result = await invoke<VoiceAudio>('voice_speak', {
        text,
        voice: voice.voice,
        rate: voice.rate,
      });
      if (cache.current.size > 80) cache.current.clear();
      cache.current.set(key, result.dataUrl);
      if (status !== 'ready') setStatus('ready');
      return result.dataUrl;
    },
    [isDesktop, status],
  );

  const speak = useCallback(
    async (text: string, options?: { force?: boolean }): Promise<boolean> => {
      const voice = settingsRef.current.voice;
      if (!text.trim()) return false;
      if (voice.provider === 'none') return false;
      if (!voice.enabled && !options?.force) return false;
      const sentences = voice.perSentence
        ? splitSentences(text)
        : [speechText(text)];
      if (sentences.length === 0) return false;
      const custom = getVoiceProvider(voice.provider);
      if (custom) {
        stop();
        const gen = generation.current;
        setSpeaking(true);
        setError('');
        log('tts-start', {
          chars: text.length,
          sentences: sentences.length,
          provider: voice.provider,
          voice: voice.voice,
        });
        try {
          const ok = await custom.speak({
            sentences,
            voice: voice.voice,
            rate: voice.rate,
            volume: voice.volume,
            isDesktop,
          });
          log('tts-end', { provider: voice.provider, ok });
          return ok;
        } catch (reason) {
          const message =
            reason instanceof Error ? reason.message : String(reason);
          setError(message);
          log('tts-error', { provider: voice.provider, error: message });
          return false;
        } finally {
          if (gen === generation.current) setSpeaking(false);
        }
      }
      stop();
      const gen = generation.current;
      setSpeaking(true);
      setError('');
      log('tts-start', {
        chars: text.length,
        sentences: sentences.length,
        provider: voice.provider,
        voice: voice.voice,
      });

      try {
        if (voice.provider === 'system') {
          if (!isDesktop) throw new Error('系统语音需要在桌面版使用');
          await systemSpeak(
            sentences,
            gen,
            () => generation.current,
            voice.rate,
            voice.volume,
          );
          return true;
        }
        if (voice.provider !== 'edge') {
          log('tts-error', {
            provider: voice.provider,
            error: '未注册的语音 provider',
          });
          setError('未注册的语音 provider');
          return false;
        }
        let pending = synthesize(sentences[0]!);
        for (let index = 0; index < sentences.length; index += 1) {
          const url = await pending;
          if (gen !== generation.current) return false;
          if (index + 1 < sentences.length)
            pending = synthesize(sentences[index + 1]!);
          const audio = new Audio(url);
          audio.volume = Math.max(0, Math.min(1, voice.volume));
          audioRef.current = audio;
          await waitAudio(audio, gen, () => generation.current);
          audioRef.current = null;
          if (gen !== generation.current) return false;
        }
        log('tts-end', {});
        return true;
      } catch (reason) {
        const message =
          reason instanceof Error ? reason.message : String(reason);
        setError(message);
        setStatus('error');
        log('tts-error', { error: message });
        // Edge 不可用时用系统语音兜底，至少让提醒能出声。
        if (voice.provider === 'edge' && gen === generation.current) {
          try {
            await systemSpeak(
              sentences,
              gen,
              () => generation.current,
              voice.rate,
              voice.volume,
            );
            return true;
          } catch {
            return false;
          }
        }
        return false;
      } finally {
        if (gen === generation.current) setSpeaking(false);
      }
    },
    [isDesktop, log, stop, synthesize],
  );

  return {
    voices,
    status,
    error,
    speaking,
    speak,
    stop,
    warmup,
    systemVoices:
      typeof window !== 'undefined' && 'speechSynthesis' in window
        ? window.speechSynthesis.getVoices()
        : [],
  };
}
