import { useId, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, ClipboardPlus, FileUp } from 'lucide-react';
import { connectionKey, useKingdeeStore } from '@/store/useKingdeeStore';
import type { Origin } from './records';
import './management.css';

export function Metrics({ items }: { items: [string, ReactNode, string?][] }) {
  return (
    <div className="mg-stats">
      {items.map(([name, value, note]) => (
        <div key={name} className="mg-stat">
          <div className="wo-sub">{name}</div>
          <strong>{value}</strong>
          {note && <div className="wo-sub">{note}</div>}
        </div>
      ))}
    </div>
  );
}
export function Tabs<T extends string>({
  items,
  value,
  onChange,
  label,
}: {
  items: readonly T[];
  value: T;
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <nav className="mg-tabs" aria-label={label}>
      {items.map((v) => (
        <button
          className="wo-btn"
          key={v}
          aria-pressed={v === value}
          onClick={() => onChange(v)}
        >
          {v}
        </button>
      ))}
    </nav>
  );
}
export function Upload({
  text = '导入工作簿',
  disabled = false,
  read,
}: {
  text?: string;
  disabled?: boolean;
  read: (f: File) => unknown;
}) {
  const id = useId();
  return (
    <label className="wo-btn mg-upload" aria-disabled={disabled} htmlFor={id}>
      <FileUp size={14} />
      {text}
      <input
        id={id}
        type="file"
        className="sr-only"
        accept=".xlsx,.xls"
        disabled={disabled}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) void read(file);
        }}
      />
    </label>
  );
}
export function CaseLink({
  origin,
  label = '转为异常',
}: {
  origin: Origin;
  label?: string;
}) {
  const scope = useKingdeeStore(connectionKey);
  return (
    <Link
      className="wo-btn sm"
      to="/work/cases"
      state={{ scope, origin }}
      title="核对内容后再分派"
    >
      <ClipboardPlus size={13} />
      {label}
    </Link>
  );
}
export function FindBill({
  value,
  example = false,
}: {
  value: string;
  example?: boolean;
}) {
  const scope = useKingdeeStore(connectionKey);
  return !value || example ? (
    <span>{value || '—'}</span>
  ) : (
    <Link
      className="mg-jump"
      to="/work/find"
      state={{ scope, keyword: value }}
      title="打开金蝶检索，核对后查询"
    >
      {value}
      <ArrowUpRight size={12} />
    </Link>
  );
}
export function Field({
  name,
  value,
  change,
  type = 'text',
  hint,
  min,
  max,
  step,
  disabled = false,
}: {
  name: string;
  value: string | number;
  change: (v: string) => void;
  type?: string;
  hint?: string;
  min?: number;
  max?: number;
  step?: number;
  disabled?: boolean;
}) {
  return (
    <label className="wo-label">
      {name}
      <input
        className="wo-field"
        value={value}
        type={type}
        min={min}
        max={max}
        step={step ?? (type === 'number' ? 'any' : undefined)}
        maxLength={256}
        placeholder={hint}
        onChange={(e) => change(e.target.value)}
        disabled={disabled}
      />
    </label>
  );
}
export function Pick<T extends string>({
  name,
  value,
  items,
  change,
  disabled = false,
}: {
  name: string;
  value: T;
  items: readonly T[];
  change: (v: T) => void;
  disabled?: boolean;
}) {
  return (
    <label className="wo-label">
      {name}
      <select
        className="wo-field"
        disabled={disabled}
        value={value}
        onChange={(e) => change(e.target.value as T)}
      >
        {items.map((k) => (
          <option key={k} value={k}>
            {k || '请选择'}
          </option>
        ))}
      </select>
    </label>
  );
}
