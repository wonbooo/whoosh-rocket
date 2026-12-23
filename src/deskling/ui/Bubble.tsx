export function Bubble({
  text,
  on,
  bottom,
}: {
  text: string;
  on: boolean;
  bottom: number;
}) {
  return (
    <div
      id="bubble"
      className={`speech-card cute pointer-events-none absolute left-1/2 z-[4] min-w-[96px] max-w-[min(420px,92%)] -translate-x-1/2 px-4 py-3 text-[17px] leading-[1.6] transition-all duration-200 ease-out ${
        on ? 'is-on translate-y-0 opacity-100' : 'translate-y-1.5 opacity-0'
      }`}
      style={{ bottom }}
      aria-live="polite"
    >
      {text}
    </div>
  );
}
