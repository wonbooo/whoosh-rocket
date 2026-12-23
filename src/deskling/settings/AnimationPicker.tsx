import { useEffect, useRef, useState } from 'react';

/** 多选动画池：可搜索、勾选，清空表示跟随宠物包。 */
export function AnimationMultiPicker({
  label,
  value,
  options,
  fallback,
  onChange,
}: {
  label: string;
  value: string[];
  options: string[];
  fallback: string[];
  onChange: (value: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const boxRef = useRef<HTMLDivElement>(null);
  const selected = new Set(value);
  const shown = value.length > 0 ? value : fallback;
  const filtered = options.filter((name) =>
    query.trim()
      ? name.toLowerCase().includes(query.trim().toLowerCase())
      : true,
  );

  useEffect(() => {
    if (!open) return;
    const onDown = (event: PointerEvent): void => {
      if (!boxRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [open]);

  const toggle = (name: string): void => {
    const next = new Set(value);
    if (next.has(name)) next.delete(name);
    else next.add(name);
    onChange([...next]);
  };

  return (
    <div
      ref={boxRef}
      className="rounded-xl border border-black/[0.07] bg-white/55 p-2"
    >
      <div className="mb-1 flex items-center gap-2">
        <span className="text-[12px] text-[rgba(43,43,43,0.55)]">{label}</span>
        <span className="text-[10px] text-[rgba(43,43,43,0.35)]">
          {value.length > 0 ? `已选 ${value.length} 个` : '跟随宠物包'}
        </span>
      </div>
      <button
        type="button"
        className="cute-input flex min-h-[34px] w-full items-center justify-between gap-2 text-left"
        onClick={() => setOpen((value) => !value)}
      >
        <span className="min-w-0 flex-1 break-all text-[12px]">
          {shown.length > 0 ? shown.join('、') : '（宠物包没有配置这个池）'}
        </span>
        <span className="shrink-0 text-[10px] text-[rgba(43,43,43,0.4)]">
          {open ? '收起' : '选择'}
        </span>
      </button>

      {open && (
        <div className="mt-2 rounded-xl border border-black/[0.07] bg-white p-2">
          <input
            className="cute-input mb-2"
            placeholder="搜索动画名…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <div className="max-h-[220px] overflow-y-auto rounded-lg border border-black/[0.05]">
            {filtered.length === 0 ? (
              <div className="px-2 py-3 text-[11px] text-[rgba(43,43,43,0.4)]">
                没有匹配的动作
              </div>
            ) : (
              filtered.map((name) => (
                <label
                  key={name}
                  className="flex cursor-pointer items-center gap-2 border-b border-black/[0.04] px-2 py-1.5 text-[12px] last:border-0 hover:bg-black/[0.025]"
                >
                  <input
                    type="checkbox"
                    checked={selected.has(name)}
                    onChange={() => toggle(name)}
                  />
                  <span className="min-w-0 break-all">{name}</span>
                </label>
              ))
            )}
          </div>
          <div className="mt-2 flex items-center gap-2">
            <button
              type="button"
              className="cute-btn !px-2 !py-0.5 text-[10px]"
              onClick={() => onChange([])}
            >
              清空（跟随宠物包）
            </button>
            <span className="text-[10px] text-[rgba(43,43,43,0.35)]">
              勾选多个动作；清空后使用宠物包原来配置的池
            </span>
            <span className="flex-1" />
            <button
              type="button"
              className="cute-btn cute-btn-primary !px-3 !py-0.5 text-[10px]"
              onClick={() => setOpen(false)}
            >
              完成
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** 单选动画：用于入睡/睡循环/醒来；空值表示跟随宠物包。 */
export function AnimationSinglePicker({
  label,
  value,
  options,
  fallback,
  onChange,
}: {
  label: string;
  value: string;
  options: string[];
  fallback: string;
  onChange: (value: string | null) => void;
}) {
  return (
    <label className="block">
      <span className="cute-label">{label}</span>
      <select
        className="cute-input"
        value={value}
        onChange={(event) => onChange(event.target.value || null)}
      >
        <option value="">跟随宠物包{fallback ? `（${fallback}）` : ''}</option>
        {options.map((name) => (
          <option key={name} value={name}>
            {name}
          </option>
        ))}
      </select>
    </label>
  );
}
