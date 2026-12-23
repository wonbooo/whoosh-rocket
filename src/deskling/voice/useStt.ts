import { invoke } from '@tauri-apps/api/core';
import { useCallback, useRef, useState } from 'react';

type Logger = (tag: string, data: Record<string, unknown>) => void;

type SttResult = {
  ok: boolean;
  text: string;
  error: string;
  confidence: number;
};

type SpeechRecognitionLike = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onresult:
    | ((event: {
        results: ArrayLike<
          ArrayLike<{ transcript: string }> & { isFinal?: boolean }
        >;
      }) => void)
    | null;
  onerror: ((event: { error: string; message?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  abort: () => void;
};

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function webSpeechCtor(): SpeechRecognitionCtor | null {
  const candidate = window as unknown as {
    webkitSpeechRecognition?: SpeechRecognitionCtor;
    SpeechRecognition?: SpeechRecognitionCtor;
  };
  return (
    candidate.SpeechRecognition ?? candidate.webkitSpeechRecognition ?? null
  );
}

const ERROR_TEXT: Record<string, string> = {
  'not-allowed': '麦克风权限被拒绝，或系统没有可用的麦克风。',
  'service-not-allowed': '系统没有可用的语音识别服务。',
  'no-speech': '没有听到声音，再试一次吧。',
  network: '在线语音识别连接失败。',
  'audio-capture': '没有找到麦克风。',
  aborted: '语音输入已取消。',
  timeout: '语音输入超时了。',
};

/**
 * 语音输入：优先 Web Speech（Edge/Chromium 在线识别），Windows 上不可用时回落到
 * 自带的 System.Speech 离线识别。没有麦克风时给一句人话，不让聊天流程中断。
 */
export function useStt(isDesktop: boolean, log: Logger) {
  const [listening, setListening] = useState(false);
  const [error, setError] = useState('');
  const [engine, setEngine] = useState<'webspeech' | 'sapi' | 'none' | ''>('');
  const busy = useRef(false);
  const recognition = useRef<SpeechRecognitionLike | null>(null);

  const listen = useCallback(async (): Promise<string | null> => {
    if (busy.current) return null;
    busy.current = true;
    setListening(true);
    setError('');
    log('stt-start', {});
    try {
      const Ctor = webSpeechCtor();
      if (Ctor) {
        setEngine('webspeech');
        const outcome = await new Promise<{ text?: string; error?: string }>(
          (resolve) => {
            let settled = false;
            let rec: SpeechRecognitionLike;
            const finish = (value: { text?: string; error?: string }): void => {
              if (settled) return;
              settled = true;
              window.clearTimeout(timer);
              try {
                rec.abort();
              } catch {
                /* 已经结束 */
              }
              resolve(value);
            };
            try {
              rec = new Ctor();
            } catch (reason) {
              resolve({ error: String(reason) });
              return;
            }
            recognition.current = rec;
            rec.lang = 'zh-CN';
            rec.continuous = false;
            rec.interimResults = false;
            rec.maxAlternatives = 1;
            rec.onstart = () => log('stt-listening', { engine: 'webspeech' });
            rec.onresult = (event) => {
              const first = event.results?.[0]?.[0];
              const text = first?.transcript?.trim() ?? '';
              finish(text ? { text } : { error: 'no-speech' });
            };
            rec.onerror = (event) => finish({ error: event.error || 'error' });
            rec.onend = () => finish({ error: 'no-speech' });
            const timer = window.setTimeout(
              () => finish({ error: 'timeout' }),
              12_000,
            );
            try {
              rec.start();
            } catch (reason) {
              finish({ error: String(reason) });
            }
          },
        );
        recognition.current = null;
        if (outcome.text) {
          setEngine('webspeech');
          setError('');
          log('stt-result', {
            engine: 'webspeech',
            chars: outcome.text.length,
          });
          return outcome.text;
        }
        // 权限/服务问题才回落到 Windows 离线识别；用户只是没说话就不要再听一遍。
        const fallbackable = new Set([
          'not-allowed',
          'service-not-allowed',
          'network',
          'audio-capture',
          'language-not-supported',
          'bad-grammar',
        ]);
        if (!fallbackable.has(outcome.error ?? '')) {
          const message =
            ERROR_TEXT[outcome.error ?? ''] ??
            `语音识别失败（${outcome.error ?? '未知错误'}）`;
          setError(message);
          log('stt-error', { engine: 'webspeech', error: outcome.error ?? '' });
          return null;
        }
        log('stt-fallback', { error: outcome.error ?? '' });
      }

      if (!isDesktop) {
        const message = '系统离线识别只在桌面版可用。';
        setError(message);
        setEngine('none');
        return null;
      }
      setEngine('sapi');
      const result = await invoke<SttResult>('stt_listen', { seconds: 8 });
      if (result.ok && result.text.trim()) {
        setError('');
        log('stt-result', {
          engine: 'sapi',
          chars: result.text.length,
          confidence: result.confidence,
        });
        return result.text.trim();
      }
      const message = result.error || '没有识别到语音。';
      const friendly =
        /SetInputToDefaultAudioDevice|找不到请求的数据项目|no audio|audio device/i.test(
          message,
        )
          ? '没有找到可用的麦克风，插上麦克风或检查系统输入设备后再试。'
          : message;
      setError(friendly);
      setEngine('none');
      log('stt-error', { engine: 'sapi', error: friendly });
      return null;
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : String(reason);
      setError(message);
      setEngine('none');
      log('stt-error', { engine: 'unknown', error: message });
      return null;
    } finally {
      busy.current = false;
      setListening(false);
    }
  }, [isDesktop, log]);

  const stop = useCallback(() => {
    try {
      recognition.current?.abort();
    } catch {
      /* 已经结束 */
    }
    recognition.current = null;
    busy.current = false;
    setListening(false);
  }, []);

  return { listen, stop, listening, error, engine };
}
