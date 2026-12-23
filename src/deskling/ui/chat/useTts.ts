import { useCallback, useEffect, useRef, useState } from 'react';

type Logger = (tag: string, data: Record<string, unknown>) => void;

/** 系统语音合成：开关、音色、朗读都收在这里；文字由调用方给。 */
export function useTts(log: Logger) {
  const [on, setOn] = useState(
    () => localStorage.getItem('deskling.voice') === '1',
  );
  const [voiceURI, setVoiceURI] = useState(
    () => localStorage.getItem('deskling.voiceURI') ?? '',
  );
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);

  const onRef = useRef(on);
  onRef.current = on;
  const voiceRef = useRef(voiceURI);
  voiceRef.current = voiceURI;
  const voicesRef = useRef(voices);
  voicesRef.current = voices;

  useEffect(() => {
    if (!('speechSynthesis' in window)) return;
    const load = () => {
      const list = window.speechSynthesis.getVoices();
      setVoices(list);
      log('tts-voices', { count: list.length });
    };
    load();
    window.speechSynthesis.addEventListener('voiceschanged', load);
    return () =>
      window.speechSynthesis.removeEventListener('voiceschanged', load);
  }, [log]);

  const stop = useCallback(() => {
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
  }, []);

  const speak = useCallback(
    (text: string) => {
      if (!text) return;
      if (!('speechSynthesis' in window)) {
        log('tts-unavailable', {});
        return;
      }
      stop();
      const list = voicesRef.current.length
        ? voicesRef.current
        : window.speechSynthesis.getVoices();
      const saved = voiceRef.current;
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = 'zh-CN';
      utter.rate = 1;
      utter.volume = 1;
      const voice =
        list.find((v) => v.voiceURI === saved) ??
        list.find((v) => v.lang.toLowerCase().startsWith('zh')) ??
        list[0];
      if (voice) utter.voice = voice;
      utter.onstart = () =>
        log('tts-start', {
          chars: text.length,
          voices: list.length,
          voice: voice?.name ?? 'default',
        });
      utter.onend = () => log('tts-end', {});
      utter.onerror = (event) => log('tts-error', { error: event.error });
      window.speechSynthesis.speak(utter);
    },
    [log, stop],
  );

  const toggle = useCallback(() => {
    setOn((prev) => {
      const next = !prev;
      localStorage.setItem('deskling.voice', next ? '1' : '0');
      if (!next) stop();
      log('voice', { on: next });
      return next;
    });
  }, [log, stop]);

  const changeVoice = useCallback(
    (uri: string) => {
      setVoiceURI(uri);
      voiceRef.current = uri;
      localStorage.setItem('deskling.voiceURI', uri);
      log('tts-voice', { uri });
      if (onRef.current) speak('你好呀，我是 Deskling。');
    },
    [log, speak],
  );

  return { on, voices, voiceURI, speak, stop, toggle, changeVoice };
}
