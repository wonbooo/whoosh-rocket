import { Channel, invoke } from '@tauri-apps/api/core';
import {
  type ChangeEvent,
  type ClipboardEvent,
  type DragEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import type { PetConfig } from '../../config';
import type { WorkStatus } from '../../engine/work-status';
import type { AppSettings } from '../../settings/types';
import type { EnvironmentStore, TodoStore } from '../../types';
import { useStt } from '../../voice/useStt';
import { ChatMessageView } from '../chat/ChatMessageView';
import { loadMemes, type MemeInfo, memeUrl, parseMeme } from '../chat/memes';
import {
  type AiEvent,
  type ChatMessage,
  type ChatResult,
  imageToDataUrl,
  type MemoryEntry,
  newId,
  parseAction,
  parseMemories,
  type RenderedMessage,
  stripTags,
  systemPrompt,
} from '../chat/types';

type VoiceApi = {
  voices: { id: string; name: string; tag: string }[];
  status: string;
  error: string;
  speaking: boolean;
  speak: (text: string, options?: { force?: boolean }) => Promise<boolean>;
  stop: () => void;
};

const HEAD_BTN =
  'rounded-md px-2 py-0.5 text-[19px] leading-none text-[rgba(43,43,43,0.5)] hover:bg-black/[0.06] hover:text-[#2b2b2b]';

export function DeskPanel({
  open,
  config,
  settings,
  voice,
  isDesktop,
  onClose,
  onVoiceToggle,
  onOpenHistory,
  foreground,
  playAction,
  onWorkStatus,
  onNotify,
  todos,
  environment,
  marketLine,
}: {
  open: boolean;
  config: PetConfig;
  settings: AppSettings;
  voice: VoiceApi;
  isDesktop: boolean;
  onClose: () => void;
  onVoiceToggle: () => void;
  onOpenHistory: () => void;
  foreground: { process: string; title: string } | null;
  playAction: (name: string) => void;
  onWorkStatus: (status: WorkStatus | null) => void;
  onNotify: (title: string, body: string) => void;
  todos: TodoStore;
  environment: EnvironmentStore;
  marketLine: string;
}) {
  const [messages, setMessages] = useState<RenderedMessage[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [pendingImages, setPendingImages] = useState<string[]>([]);
  const [memes, setMemes] = useState<MemeInfo[]>([]);

  const logEl = useRef<HTMLDivElement>(null);
  const inputEl = useRef<HTMLTextAreaElement>(null);
  const fileEl = useRef<HTMLInputElement>(null);
  const busyRef = useRef(false);
  const stoppingRef = useRef(false);
  const streamRef = useRef('');
  const pendingRef = useRef<string[]>([]);

  const log = useCallback(
    (tag: string, data: Record<string, unknown>) => {
      if (!isDesktop) return;
      const line = JSON.stringify({ tag, t: Date.now(), ...data });
      void invoke('debug_log', { line }).catch(() => {});
    },
    [isDesktop],
  );

  const stt = useStt(isDesktop, log);
  const stopVoice = voice.stop;
  const voiceOnRef = useRef(settings.voice.enabled);
  voiceOnRef.current = settings.voice.enabled;
  const speakChatRef = useRef(settings.voice.speakChat);
  speakChatRef.current = settings.voice.speakChat;

  const scroll = useCallback(() => {
    const el = logEl.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, []);
  useEffect(() => {
    void loadMemes().then(setMemes);
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: messages 用来在消息更新时触发滚动
  useEffect(() => {
    scroll();
  }, [messages, scroll]);

  useEffect(() => {
    if (!open) return;
    requestAnimationFrame(() => inputEl.current?.focus());
  }, [open]);

  const addError = useCallback((text: string) => {
    setMessages((prev) => [
      ...prev,
      { id: newId(), role: 'assistant', text, error: true },
    ]);
  }, []);

  const syncPending = useCallback((next: string[]) => {
    pendingRef.current = next;
    setPendingImages(next);
  }, []);

  const addPending = useCallback(
    (url: string) => {
      if (pendingRef.current.length >= 4) {
        addError('一次最多 4 张图片。');
        return;
      }
      syncPending([...pendingRef.current, url]);
    },
    [addError, syncPending],
  );

  const attachFile = useCallback(
    async (file: File) => {
      if (!file.type.startsWith('image/')) {
        addError('只支持图片文件。');
        return;
      }
      if (pendingRef.current.length >= 4) {
        addError('一次最多 4 张图片。');
        return;
      }
      if (file.size > 10_000_000) {
        addError('图片太大（单张上限 10MB）。');
        return;
      }
      try {
        const url = await imageToDataUrl(file);
        addPending(url);
        log('image-attach', {
          bytes: url.length,
          count: pendingRef.current.length,
        });
      } catch (error) {
        addError('读取图片失败：' + String(error));
      }
    },
    [addError, addPending, log],
  );

  const onFiles = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      const files = Array.from(event.target.files ?? []);
      event.target.value = '';
      for (const file of files) void attachFile(file);
    },
    [attachFile],
  );

  const onPaste = useCallback(
    (event: ClipboardEvent<HTMLDivElement>) => {
      const items = event.clipboardData?.items;
      if (!items) return;
      for (let index = 0; index < items.length; index += 1) {
        const item = items[index];
        if (item && item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) {
            event.preventDefault();
            void attachFile(file);
            return;
          }
        }
      }
    },
    [attachFile],
  );

  const onDrop = useCallback(
    (event: DragEvent<HTMLDivElement>) => {
      event.preventDefault();
      const file = event.dataTransfer?.files?.[0];
      if (file) void attachFile(file);
    },
    [attachFile],
  );

  const send = useCallback(async () => {
    if (busyRef.current) return;
    const text = input.trim();
    const images = [...pendingRef.current];
    if (!text && images.length === 0) return;
    if (!isDesktop) {
      addError('AI 聊天只在桌面版可用。');
      return;
    }
    const visibleText = text || '看看这个';

    voice.stop();
    setInput('');
    syncPending([]);
    const userId = newId();
    const assistantId = newId();
    setMessages((prev) => [
      ...prev,
      {
        id: userId,
        role: 'user',
        text: visibleText,
        images: images.length > 0 ? images : undefined,
      },
      { id: assistantId, role: 'assistant', text: '…', pending: true },
    ]);
    streamRef.current = '';
    busyRef.current = true;
    stoppingRef.current = false;
    setBusy(true);
    setStopping(false);
    onWorkStatus('thinking');
    log('chat-send', { chars: visibleText.length, images: images.length });

    try {
      const channel = new Channel<AiEvent>();
      channel.onmessage = (event) => {
        if (event.kind === 'delta' && !stoppingRef.current) {
          streamRef.current += event.text;
          const clean = stripTags(streamRef.current) || '…';
          setMessages((prev) =>
            prev.map((message) =>
              message.id === assistantId
                ? { ...message, text: clean }
                : message,
            ),
          );
        } else if (event.kind === 'tool') {
          onWorkStatus(event.state === 'call' ? 'working' : 'result');
          setMessages((prev) =>
            prev.map((message) =>
              message.id === assistantId
                ? {
                    ...message,
                    tools: [
                      ...(message.tools ?? []),
                      {
                        name: event.name,
                        state: event.state,
                        detail: event.detail,
                      },
                    ],
                  }
                : message,
            ),
          );
        }
      };
      const foregroundLine =
        foreground && settings.pet.foreground.enabled
          ? `主人现在的前台应用：${foreground.process}${
              settings.pet.foreground.shareTitle && foreground.title
                ? `（${foreground.title}）`
                : ''
            }。`
          : '';
      const memories = settings.behavior.longTermMemory
        ? await invoke<MemoryEntry[]>('memory_search', {
            query: visibleText,
            limit: 6,
          }).catch(() => [])
        : [];
      const memoryBlock =
        memories.length > 0
          ? `\n\n【长期记忆】你记得这些（可能和当前对话相关；合适时自然使用，不要逐条复述）：\n${memories
              .map((memory) => `- ${memory.text}`)
              .join('\n')}`
          : '';
      const system = systemPrompt(
        config,
        todos.items,
        environment.facts,
        settings.chat.memes ? memes : [],
        settings.chat.tools,
        foregroundLine,
        settings.behavior.longTermMemory,
        marketLine,
      );
      const result = await invoke<ChatResult>('ai_chat', {
        onEvent: channel,
        request: {
          pack: config.pack,
          message: visibleText,
          system: system + memoryBlock,
          memoryRounds: settings.behavior.memoryRounds,
          images,
          historyImages: settings.chat.historyImages,
          maxHistoryImages: settings.chat.maxHistoryImages,
          toolsEnabled: settings.chat.tools,
        },
      });
      const memePool = settings.chat.memes ? await loadMemes() : [];
      const parsed = parseMeme(result.text, memePool);
      const clean = stripTags(parsed.text);
      const finalText = result.cancelled
        ? clean
          ? `${clean}\n（已停止）`
          : parsed.meme
            ? ''
            : '（已停止）'
        : clean || (parsed.meme ? '' : '（空回复）');
      setMessages((prev) =>
        prev.map((message) =>
          message.id === assistantId
            ? {
                ...message,
                text: finalText,
                images: parsed.meme
                  ? [memeUrl(parsed.meme.file)]
                  : message.images,
                pending: false,
                actions: true,
                usage: result.usage,
              }
            : message,
        ),
      );
      if (!result.cancelled) {
        onWorkStatus('success');
        if (!document.hasFocus()) {
          onNotify(
            `${config.name} 回复了`,
            clean.slice(0, 100) || '打开聊天面板看看',
          );
        }
        if (settings.behavior.longTermMemory) {
          const tagged = parseMemories(result.text).slice(0, 5);
          const explicit =
            tagged.length === 0 && /记住|记一下|别忘了/.test(visibleText);
          const texts = explicit ? [visibleText.slice(0, 200)] : tagged;
          for (const text of texts) {
            void invoke('memory_add', {
              text,
              source: explicit ? 'user' : 'ai',
            }).catch(() => {});
          }
          if (texts.length > 0)
            log('memory-add', { count: texts.length, explicit });
        }
        const action = parseAction(result.text, config.animations.clicks);
        if (action) playAction(action);
        if (clean && voiceOnRef.current && speakChatRef.current)
          void voice.speak(clean);
      } else {
        onWorkStatus(null);
      }
      if (result.todosChanged) todos.refresh();
      log('chat-done', { cancelled: result.cancelled, chars: clean.length });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setMessages((prev) =>
        prev.map((item) =>
          item.id === assistantId
            ? {
                ...item,
                text: '出错了：' + message,
                error: true,
                pending: false,
              }
            : item,
        ),
      );
      onWorkStatus('error');
      log('chat-error', { message });
    } finally {
      busyRef.current = false;
      stoppingRef.current = false;
      setBusy(false);
      setStopping(false);
      requestAnimationFrame(() => inputEl.current?.focus());
    }
  }, [
    input,
    isDesktop,
    addError,
    voice,
    syncPending,
    log,
    config,
    playAction,
    onWorkStatus,
    onNotify,
    settings,
    foreground,
    memes,
    todos,
    environment.facts,
    marketLine,
  ]);

  const stop = useCallback(async () => {
    if (!busyRef.current || stoppingRef.current) return;
    stoppingRef.current = true;
    setStopping(true);
    voice.stop();
    try {
      await invoke('ai_cancel');
    } catch {
      /* 命令失败时等流自然结束 */
    }
  }, [voice]);

  // 打开时加载历史；关闭时收设置面板、停朗读。
  useEffect(() => {
    if (!open) {
      stopVoice();
      return;
    }
    if (!isDesktop) return;
    let alive = true;
    void (async () => {
      try {
        const history = await invoke<ChatMessage[]>('ai_history', {
          pack: config.pack,
        });
        const memePool = settings.chat.memes ? await loadMemes() : [];
        const rendered: RenderedMessage[] = [];
        for (let index = 0; index < history.length; index += 1) {
          const message = history[index]!;
          const urls: string[] = [];
          for (const name of message.images ?? []) {
            try {
              urls.push(await invoke<string>('ai_image', { name }));
            } catch {
              /* 图片文件丢了就只显示文字 */
            }
          }
          const parsed =
            message.role === 'assistant'
              ? parseMeme(message.content, memePool)
              : { text: message.content };
          if (parsed.meme) urls.push(memeUrl(parsed.meme.file));
          rendered.push({
            id: `h-${index}-${message.ts}`,
            role: message.role,
            text: stripTags(parsed.text),
            images: urls.length > 0 ? urls : undefined,
            actions: message.role === 'assistant',
            usage: message.usage,
          });
        }
        if (alive) setMessages(rendered);
      } catch (error) {
        if (alive) {
          setMessages([
            {
              id: newId(),
              role: 'assistant',
              text: '读取聊天记录失败：' + String(error),
              error: true,
            },
          ]);
        }
      }
    })();
    return () => {
      alive = false;
    };
  }, [open, isDesktop, stopVoice, settings.chat.memes, config.pack]);

  const copyText = useCallback(
    async (text: string) => {
      try {
        await navigator.clipboard.writeText(text);
      } catch {
        const area = document.createElement('textarea');
        area.value = text;
        document.body.append(area);
        area.select();
        document.execCommand('copy');
        area.remove();
      }
      log('message-copy', { chars: text.length });
    },
    [log],
  );

  const totalUsage = messages.reduce(
    (sum, message) => sum + (message.usage?.totalTokens ?? 0),
    0,
  );
  const estimatedUsage = messages.some((message) => message.usage?.estimated);
  return (
    <div
      id="chat"
      className="cute-card cute pointer-events-auto absolute inset-x-3 top-3 z-[8] flex h-[320px] flex-col overflow-hidden text-[14px]"
      hidden={!open}
    >
      <div className="flex h-[40px] shrink-0 items-center gap-1.5 border-b border-black/[0.08] px-3">
        <span className="flex-1 text-[15px] font-semibold text-[#2b2b2b]">
          {`和 ${config.name} 聊天`}
        </span>
        {settings.chat.showUsage && totalUsage > 0 && (
          <span
            id="chat-usage"
            className="shrink-0 text-[10px] tabular-nums text-[rgba(43,43,43,0.4)]"
            title="本次对话累计 token（≈ 表示按字数估算）"
          >
            {estimatedUsage ? '≈ ' : ''}
            {totalUsage} tokens
          </span>
        )}
        <button
          id="chat-voice"
          type="button"
          className={HEAD_BTN}
          title={settings.voice.enabled ? '朗读回复：开' : '朗读回复：关'}
          onClick={onVoiceToggle}
        >
          {settings.voice.enabled ? '🔊' : '🔇'}
        </button>
        <button
          id="chat-history"
          type="button"
          className={HEAD_BTN}
          title="完整聊天记录"
          onClick={onOpenHistory}
        >
          📜
        </button>
        <button
          id="chat-close"
          type="button"
          className={HEAD_BTN}
          title="关闭"
          onClick={onClose}
        >
          ×
        </button>
      </div>

      <div
        className="flex min-h-0 flex-1 flex-col"
        onPaste={onPaste}
        onDragOver={(event) => event.preventDefault()}
        onDrop={onDrop}
      >
        <div
          id="chat-log"
          ref={logEl}
          className="cute-scroll flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto px-3 py-2"
        >
          {messages.length === 0 && !busy && (
            <ChatMessageView
              message={{
                id: 'intro',
                role: 'assistant',
                text: `说点什么吧。右键菜单或按 T 都能打开这里。`,
              }}
              onCopy={copyText}
              onSpeak={(text) => void voice.speak(text, { force: true })}
              showUsage={settings.chat.showUsage}
            />
          )}
          {messages.map((message) => (
            <ChatMessageView
              key={message.id}
              message={message}
              onCopy={copyText}
              onSpeak={(text) => void voice.speak(text, { force: true })}
              showUsage={settings.chat.showUsage}
            />
          ))}
        </div>

        <div
          id="chat-attach-preview"
          className="flex items-center gap-1.5 px-2.5 pt-1"
          hidden={pendingImages.length === 0}
        >
          {pendingImages.map((url, index) => (
            <div
              key={`${url.slice(-24)}-${index}`}
              className="relative h-[46px] w-[46px]"
            >
              <img
                src={url}
                alt="待发送的图片"
                className="h-[46px] w-[46px] rounded-md border border-black/[0.1] object-cover"
              />
              <button
                type="button"
                title="移除图片"
                className="absolute -right-1.5 -top-1.5 h-5 w-5 rounded-full border border-black/10 bg-white text-[12px] leading-none text-[#2b2b2b]"
                onClick={() =>
                  syncPending(pendingRef.current.filter((_, i) => i !== index))
                }
              >
                ×
              </button>
            </div>
          ))}
        </div>

        {(stt.listening || stt.error) && (
          <div
            id="chat-stt"
            className={`truncate px-3 py-1 text-[11px] ${
              stt.error ? 'text-[#d94f3d]' : 'text-[rgba(43,43,43,0.5)]'
            }`}
            title={stt.error || '正在听…'}
          >
            {stt.error ||
              (stt.engine === 'local'
                ? '本机识别 · 录音 8 秒后转写，点击可取消'
                : '正在听……说完停一下就会转成文字')}
          </div>
        )}

        <div className="flex gap-2 border-t border-black/[0.08] px-3 py-2">
          <button
            id="chat-mic"
            type="button"
            title={
              stt.listening && stt.engine === 'local'
                ? '取消本机语音输入'
                : stt.error || '语音输入'
            }
            className={`w-8 shrink-0 rounded-lg border text-[14px] ${
              stt.listening
                ? 'border-[#4a7dff] bg-[#4a7dff] text-white'
                : 'border-black/[0.12] bg-white text-[#2b2b2b] hover:bg-black/[0.04]'
            }`}
            disabled={stt.listening && stt.engine !== 'local'}
            onClick={() => {
              if (stt.listening) {
                stt.stop();
                return;
              }
              void stt.listen().then((text) => {
                if (text) {
                  setInput((value) =>
                    value.trim() ? `${value} ${text}` : text,
                  );
                  requestAnimationFrame(() => inputEl.current?.focus());
                }
              });
            }}
          >
            {stt.listening ? '◌' : '🎙'}
          </button>
          <button
            id="chat-attach"
            type="button"
            title="发送图片"
            className="w-8 shrink-0 rounded-lg border border-black/[0.12] bg-white text-[14px] text-[#2b2b2b] hover:bg-black/[0.04]"
            onClick={() => fileEl.current?.click()}
          >
            📎
          </button>
          <textarea
            id="chat-text"
            ref={inputEl}
            rows={1}
            value={input}
            placeholder="说点什么…（Enter 发送，Shift+Enter 换行）"
            className="cute-input max-h-[70px] min-w-0 flex-1 resize-none"
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault();
                if (!busyRef.current) void send();
              }
            }}
          />
          <button
            id="chat-send"
            type="button"
            className="cute-btn-primary"
            onClick={() => (busy ? void stop() : void send())}
          >
            {busy ? (stopping ? '停止中…' : '停止') : '发送'}
          </button>
        </div>
      </div>

      <input
        id="chat-file"
        ref={fileEl}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={onFiles}
      />
    </div>
  );
}
