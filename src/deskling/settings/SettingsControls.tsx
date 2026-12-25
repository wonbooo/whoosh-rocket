export function Section({
  title,
  children,
  note,
}: {
  title: string;
  children: React.ReactNode;
  note?: string;
}) {
  return (
    <section className="rounded-2xl border border-black/[0.07] bg-white/80 p-4 shadow-[0_1px_3px_rgba(0,0,0,0.04)]">
      <h2 className="mb-3 text-[15px] font-semibold text-[#2b2b2b]">{title}</h2>
      <div className="flex flex-col gap-3">{children}</div>
      {note && (
        <p className="mt-2 text-[11px] leading-relaxed text-[rgba(43,43,43,0.45)]">
          {note}
        </p>
      )}
    </section>
  );
}

export function Row({
  label,
  desc,
  children,
}: {
  label: string;
  desc?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-center gap-3">
      <div className="min-w-0 flex-1">
        <div className="text-[13px] text-[#2b2b2b]">{label}</div>
        {desc && (
          <div className="mt-0.5 text-[11px] leading-snug text-[rgba(43,43,43,0.45)]">
            {desc}
          </div>
        )}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

export function Toggle({
  checked,
  onChange,
  label,
  desc,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  label: string;
  desc?: string;
}) {
  return (
    <Row label={label} desc={desc}>
      <button
        type="button"
        role="switch"
        aria-label={label}
        aria-checked={checked}
        className={`relative h-6 w-11 rounded-full transition-colors ${
          checked ? 'bg-[#4a7dff]' : 'bg-black/[0.14]'
        }`}
        onClick={() => onChange(!checked)}
      >
        <span
          className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-[left] ${
            checked ? 'left-[22px]' : 'left-0.5'
          }`}
        />
      </button>
    </Row>
  );
}

export function Slider({
  value,
  min,
  max,
  step = 1,
  suffix = '',
  onChange,
}: {
  value: number;
  min: number;
  max: number;
  step?: number;
  suffix?: string;
  onChange: (value: number) => void;
}) {
  return (
    <div className="flex items-center gap-2">
      <input
        type="range"
        className="h-1.5 w-36 accent-[#4a7dff]"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
      />
      <span className="w-14 text-right text-[12px] tabular-nums text-[rgba(43,43,43,0.6)]">
        {Number.isInteger(value) ? value : value.toFixed(2)}
        {suffix}
      </span>
    </div>
  );
}

export function TextInput({
  value,
  onChange,
  placeholder,
  type = 'text',
  className = '',
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  type?: string;
  className?: string;
}) {
  return (
    <input
      type={type}
      className={`cute-input ${className}`}
      value={value}
      placeholder={placeholder}
      autoComplete={type === 'password' ? 'new-password' : 'off'}
      spellCheck={false}
      onChange={(event) => onChange(event.target.value)}
    />
  );
}
