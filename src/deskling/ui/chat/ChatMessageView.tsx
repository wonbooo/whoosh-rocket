import type { RenderedMessage } from './types';

const ACTION_BTN =
  'rounded-md border border-black/[0.1] bg-black/[0.03] px-1.5 py-0.5 text-[11px] text-[rgba(43,43,43,0.65)] hover:bg-black/[0.06] hover:text-[#2b2b2b]';

export function ChatMessageView({
  message,
  onCopy,
  onSpeak,
  showUsage = false,
}: {
  message: RenderedMessage;
  onCopy: (text: string) => void;
  onSpeak: (text: string) => void;
  showUsage?: boolean;
}) {
  const tone =
    message.role === 'user'
      ? 'self-end bg-[#4a7dff] text-white'
      : message.error
        ? 'self-start border border-[#d94f3d]/25 bg-[#d94f3d]/[0.08] text-[#a33a2b]'
        : 'self-start border border-black/[0.06] bg-white text-[#2b2b2b]';

  return (
    <div
      className={`max-w-[88%] whitespace-pre-wrap break-words rounded-xl px-3 py-2 text-[14px] leading-[1.5] ${tone}`}
    >
      {message.images && message.images.length > 0 && (
        <div className="mb-1 flex flex-wrap gap-1">
          {message.images.map((url, index) => (
            <img
              key={`${message.id}-img-${index}`}
              src={url}
              alt="附图"
              className="block max-h-[160px] max-w-full rounded-md"
            />
          ))}
        </div>
      )}
      {message.tools && message.tools.length > 0 && (
        <div className="mb-1 flex flex-wrap gap-1">
          {message.tools.map((tool, index) => (
            <span
              key={`${tool.name}-${index}`}
              title={tool.detail}
              className={`rounded-md px-1.5 py-0.5 text-[10px] ${
                tool.state === 'done'
                  ? 'bg-[#4a7dff]/10 text-[#3b66d9]'
                  : 'bg-black/[0.05] text-[rgba(43,43,43,0.6)]'
              }`}
            >
              {tool.state === 'done' ? '✓ ' : '🔧 '}
              {tool.name}
            </span>
          ))}
        </div>
      )}
      {message.text && <span>{message.text}</span>}
      {showUsage && message.usage && (
        <div className="mt-1 text-[10px] text-[rgba(43,43,43,0.4)]">
          {message.usage.estimated ? '≈ ' : ''}↑{message.usage.promptTokens} · ↓
          {message.usage.completionTokens} · {message.usage.totalTokens} tokens
        </div>
      )}
      {message.actions && !message.pending && (
        <div className="mt-1 flex gap-1">
          <button
            type="button"
            className={ACTION_BTN}
            onClick={() => onCopy(message.text)}
          >
            复制
          </button>
          <button
            type="button"
            className={ACTION_BTN}
            onClick={() => onSpeak(message.text)}
          >
            朗读
          </button>
        </div>
      )}
    </div>
  );
}
