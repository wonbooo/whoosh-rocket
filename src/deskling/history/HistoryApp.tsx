import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { useCallback, useEffect, useState } from 'react';
import { loadMemes, memeUrl, parseMeme } from '../ui/chat/memes';
import { type ChatMessage, stripTags } from '../ui/chat/types';

type Row = ChatMessage & { index: number; urls: string[] };

function timeText(ts: number): string {
  const date = new Date(ts);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('zh-CN', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function usageText(message: ChatMessage): string {
  const usage = message.usage;
  if (!usage || !usage.totalTokens) return '';
  return `${usage.estimated ? '≈ ' : ''}${usage.totalTokens} tokens`;
}

export function HistoryApp() {
  const [pack, setPack] = useState(
    () => new URLSearchParams(window.location.search).get('pack') || 'lulu',
  );
  const [petName, setPetName] = useState(
    () => new URLSearchParams(window.location.search).get('name') || '',
  );
  const [revision, setRevision] = useState(0);
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const history = await invoke<ChatMessage[]>('ai_history', { pack });
      const memes = await loadMemes();
      const next: Row[] = [];
      for (let index = 0; index < history.length; index += 1) {
        const message = history[index]!;
        const urls: string[] = [];
        for (const name of message.images ?? []) {
          try {
            urls.push(await invoke<string>('ai_image', { name }));
          } catch {
            /* 图片丢失只显示文字 */
          }
        }
        const parsed =
          message.role === 'assistant'
            ? parseMeme(message.content, memes)
            : { text: message.content };
        if (parsed.meme) urls.push(memeUrl(parsed.meme.file));
        next.push({ ...message, content: parsed.text, index, urls });
      }
      setRows(next);
    } catch (reason) {
      setError(String(reason));
    } finally {
      setLoading(false);
    }
  }, [pack]);

  useEffect(() => {
    void revision;
    void load();
  }, [load, revision]);

  useEffect(() => {
    if (!('__TAURI_INTERNALS__' in window)) return;
    let alive = true;
    let unlisten: (() => void) | undefined;
    void listen<{ pack: string; name?: string | null }>(
      'history-pack',
      (event) => {
        setPack(event.payload.pack || 'lulu');
        setPetName(event.payload.name ?? '');
        setRevision((value) => value + 1);
      },
    ).then((stop) => {
      if (alive) unlisten = stop;
      else stop();
    });
    return () => {
      alive = false;
      unlisten?.();
    };
  }, []);

  const close = async () => {
    if ('__TAURI_INTERNALS__' in window) {
      try {
        await invoke('hide_window');
      } catch {
        void getCurrentWindow().close();
      }
    } else {
      window.close();
    }
  };

  const removeOne = async (index: number) => {
    if (busy) return;
    setBusy(true);
    try {
      const history = await invoke<ChatMessage[]>('ai_history_delete', {
        index,
        pack,
      });
      setStatus(`已删除 1 条，剩下 ${history.length} 条。`);
      await load();
    } catch (reason) {
      setError(String(reason));
    } finally {
      setBusy(false);
    }
  };

  const removeRound = async (index: number) => {
    if (busy) return;
    setBusy(true);
    try {
      const history = await invoke<ChatMessage[]>('ai_history_clear_round', {
        index,
        pack,
      });
      setStatus(`已删除这一轮，剩下 ${history.length} 条。`);
      await load();
    } catch (reason) {
      setError(String(reason));
    } finally {
      setBusy(false);
    }
  };

  const clearAll = async () => {
    if (
      busy ||
      !window.confirm(`清空「${petName || pack}」的全部聊天记录和图片？`)
    )
      return;
    setBusy(true);
    try {
      await invoke('ai_clear_history', { pack });
      setRows([]);
      setStatus('聊天记录已清空。');
    } catch (reason) {
      setError(String(reason));
    } finally {
      setBusy(false);
    }
  };

  const rounds = rows.filter((row) => row.role === 'user').length;

  return (
    <div className="cute flex h-full flex-col bg-[#f3f1eb] text-[#2b2b2b]">
      <header className="flex h-[54px] shrink-0 items-center gap-3 border-b border-black/[0.07] px-5">
        <span className="text-[18px] font-semibold">
          聊天记录{petName ? ` · ${petName}` : ''}
        </span>
        <span className="font-mono text-[10px] text-[rgba(43,43,43,0.35)]">
          {pack}
        </span>
        <span className="text-[12px] text-[rgba(43,43,43,0.45)]">
          {rows.length} 条 · {rounds} 轮
        </span>
        <span className="flex-1" />
        <button
          type="button"
          className="cute-btn"
          disabled={busy}
          onClick={() => void clearAll()}
        >
          清空该宠物
        </button>
        <button type="button" className="cute-btn" onClick={() => void close()}>
          关闭
        </button>
      </header>

      <div className="cute-scroll min-h-0 flex-1 overflow-y-auto px-5 py-4">
        {loading ? (
          <div className="text-[13px] text-[rgba(43,43,43,0.45)]">读取中…</div>
        ) : error ? (
          <div className="rounded-xl border border-[#d94f3d]/25 bg-[#d94f3d]/[0.07] px-3 py-2 text-[12px] text-[#d94f3d]">
            {error}
          </div>
        ) : rows.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-black/10 px-5 py-8 text-center text-[13px] text-[rgba(43,43,43,0.45)]">
            这只宠物还没有聊天记录。按 T 或右键「对话」开始。
          </div>
        ) : (
          <div className="mx-auto flex max-w-[680px] flex-col gap-3">
            {rows.map((row, position) => {
              const isUser = row.role === 'user';
              const roundStart =
                isUser &&
                (position === 0 || rows[position - 1]?.role !== 'user');
              return (
                <div
                  key={`${row.index}-${row.ts}`}
                  className={`group flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                >
                  <div className="mb-1 flex items-center gap-2 text-[11px] text-[rgba(43,43,43,0.35)]">
                    <span>{isUser ? '我' : 'Deskling'}</span>
                    <span>{timeText(row.ts)}</span>
                    {usageText(row) && <span>{usageText(row)}</span>}
                  </div>
                  <div
                    className={`max-w-[88%] whitespace-pre-wrap break-words rounded-2xl px-4 py-2.5 text-[14px] leading-[1.55] ${
                      isUser
                        ? 'bg-[#4a7dff] text-white'
                        : 'border border-black/[0.06] bg-white/90 text-[#2b2b2b] shadow-sm'
                    }`}
                  >
                    {row.urls.length > 0 && (
                      <div className="mb-2 flex flex-wrap gap-1.5">
                        {row.urls.map((url, imageIndex) => (
                          <img
                            key={`${row.index}-img-${imageIndex}`}
                            src={url}
                            alt="附图"
                            className="max-h-[220px] max-w-full rounded-lg"
                          />
                        ))}
                      </div>
                    )}
                    {stripTags(row.content) || '（空）'}
                  </div>
                  <div className="mt-1 flex gap-1.5 opacity-0 transition-opacity group-hover:opacity-100">
                    <button
                      type="button"
                      className="rounded-md px-1.5 py-0.5 text-[11px] text-[rgba(43,43,43,0.4)] hover:bg-black/[0.05] hover:text-[#d94f3d]"
                      disabled={busy}
                      onClick={() => void removeOne(row.index)}
                    >
                      删除这条
                    </button>
                    {roundStart && (
                      <button
                        type="button"
                        className="rounded-md px-1.5 py-0.5 text-[11px] text-[rgba(43,43,43,0.4)] hover:bg-black/[0.05] hover:text-[#d94f3d]"
                        disabled={busy}
                        onClick={() => void removeRound(row.index)}
                      >
                        删除这一轮
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <footer className="flex h-[44px] shrink-0 items-center gap-3 border-t border-black/[0.07] bg-white/60 px-5 text-[11px] text-[rgba(43,43,43,0.45)]">
        <span className="min-w-0 flex-1 truncate">
          {status || '悬停消息可删除单条或整轮。'}
        </span>
        <button type="button" className="cute-btn" onClick={() => void load()}>
          刷新
        </button>
      </footer>
    </div>
  );
}
