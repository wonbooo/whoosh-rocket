import { type ReactNode, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Maximize2,
  Minimize2,
  ArrowUpRight,
  CheckCheck,
  ChevronRight,
  ClipboardPlus,
} from 'lucide-react';
import { connectionKey, useKingdeeStore } from '@/store/useKingdeeStore';
import { ExportView, Table } from '../office/Common';
import type { Sheet, Cell } from '../office/files';
import { fmt } from '../insights/lines';
import { type Book, type TableId, fields, columnName, type Row } from './model';
export function Report({
  data,
  title,
  children,
  sheets,
  settings = [],
  action,
  visual = false,
}: {
  data: Book;
  title: string;
  children: ReactNode;
  sheets: () => Sheet[];
  settings?: Cell[][];
  action?: ReactNode;
  visual?: boolean;
}) {
  const area = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDialogElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const [wide, expand] = useState(false);
  const resize = () => {
    const el = panel.current;
    if (!el) return;
    if (wide) {
      el.close();
      el.open = true;
    } else {
      // Keep the current renderer and selection mounted while the browser
      // moves the visual to its top layer, outside scrolling containers.
      el.open = false;
      try {
        el.showModal();
      } catch {
        el.open = true;
        return;
      }
      el.scrollTop = 0;
    }
    expand(!wide);
    toggle.current?.focus({ preventScroll: true });
  };
  const name =
    (data.source === '示例' ? '虚构示例 · ' : '') + title + ' ' + data.day;
  const content = (
    <div ref={area} className="wo-stack op-report">
      <div className="wo-row spread">
        <div className="wo-row">
          <strong>{title}</strong>
          <span className="op-badge">
            {data.source === '示例'
              ? '虚构示例'
              : data.source + (data.supplemental?.length ? ' + 补充表' : '')}
          </span>
          <span className="wo-sub">{data.day}</span>
          {action}
        </div>
        <div className="wo-row" data-no-export="">
          {visual && (
            <button
              ref={toggle}
              className="wo-btn"
              aria-pressed={wide}
              onClick={resize}
              title={wide ? '退出大图 (Esc)' : '展开至整个窗口'}
            >
              {wide ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
              {wide ? '退出大图' : '大图'}
            </button>
          )}
          <ExportView
            title={name}
            target={area}
            sheets={() => [
              {
                name: '核对范围',
                rows: [
                  ['项目', '内容'],
                  ['报告', title],
                  [
                    '来源',
                    data.source === '示例' ? '虚构示例，仅供演练' : data.source,
                  ],
                  ['基准日', data.day],
                  ['载入时间', new Date(data.time).toLocaleString('zh-CN')],
                  ['说明', '空白代表缺数据或不适用，未折算单位或币别。'],
                  ...settings,
                  ...Object.entries(data.tables).map(([k, v]) => [
                    fields[k as TableId].title +
                      (data.supplemental?.includes(k as TableId)
                        ? ' · 工作簿'
                        : ''),
                    v.length + ' 行',
                  ]),
                  ...data.notes.map((n) => ['核对提示', n]),
                ],
              },
              ...sheets(),
            ]}
          />
        </div>
      </div>
      {children}
    </div>
  );
  if (!visual) return content;
  return (
    <dialog
      ref={panel}
      open
      role={wide ? 'dialog' : 'region'}
      aria-label={title}
      className={'op-visual' + (wide ? ' op-wide' : '')}
      onCancel={(e) => {
        e.preventDefault();
        if (wide) resize();
      }}
    >
      {content}
    </dialog>
  );
}
export function Stats({ items }: { items: [string, ReactNode, boolean?][] }) {
  return (
    <div className="op-stats">
      {items.map(([label, value, bad]) => (
        <div key={label} className={bad ? 'op-stat bad' : 'op-stat'}>
          <span>{label}</span>
          <strong>{value}</strong>
        </div>
      ))}
    </div>
  );
}
export function Mark({
  children,
  bad = false,
  ok = false,
}: {
  children: ReactNode;
  bad?: boolean;
  ok?: boolean;
}) {
  return (
    <span className={'op-badge ' + (bad ? 'bad' : ok ? 'ok' : '')}>
      {ok && !bad && <CheckCheck size={14} />}
      {children}
    </span>
  );
}
export function Pick({
  value,
  onChange,
  choices,
  all,
}: {
  value: string;
  onChange: (v: string) => void;
  choices: (string | undefined)[];
  all: string;
}) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      aria-label={all}
      className="wo-field"
    >
      <option value="">{all}</option>
      {[...new Set(choices)].filter(Boolean).map((v) => (
        <option key={v} value={v}>
          {v}
        </option>
      ))}
    </select>
  );
}
export function Open({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children?: ReactNode;
}) {
  return (
    <button className="op-link" aria-pressed={active} onClick={onClick}>
      {children ?? '查看明细'}
      <ChevronRight size={14} />
    </button>
  );
}
export function Task({
  data,
  title,
  due,
}: {
  data: Book;
  title: string;
  due?: string;
}) {
  const scope = useKingdeeStore(connectionKey);
  if (data.source !== '金蝶') return null;
  return (
    <Link
      to="/work/todos"
      state={{ scope, task: title, due: due ?? data.day }}
      className="wo-btn"
      data-no-export=""
    >
      <ClipboardPlus size={15} />
      拟建待办
    </Link>
  );
}
export function TraceLink({ data, bill }: { data: Book; bill: string }) {
  const scope = useKingdeeStore(connectionKey);
  if (data.source !== '金蝶') return null;
  return (
    <Link
      to="/work/procurement"
      state={{ scope, keyword: bill }}
      className="op-link"
      data-no-export=""
    >
      全链路
      <ArrowUpRight size={14} />
    </Link>
  );
}
export function Evidence({
  table,
  rows,
  title,
  empty,
}: {
  table: TableId;
  rows: Row[] | undefined;
  title?: string;
  empty?: string;
}) {
  const cols = fields[table].columns.filter((k) =>
    rows?.some((r) => r[k] != null && r[k] !== ''),
  );
  return (
    <div className="op-evidence">
      <h3>
        {title ?? fields[table].title}{' '}
        <span className="wo-sub">{rows ? rows.length + ' 行' : '未接入'}</span>
      </h3>
      <Table
        items={rows ?? []}
        columns={cols.map((k) => columnName(table, k))}
        render={(r) =>
          cols.map((k) =>
            typeof r[k] === 'number' ? fmt(r[k] as number, 8) : r[k],
          )
        }
        size={6}
        empty={rows ? (empty ?? '没有匹配记录') : '缺少来源，暂不能判断'}
      />
    </div>
  );
}
export function Dimension({ r }: { r: Row }) {
  return (
    <div className="op-dimension">
      <strong>{r.itemName || r.item}</strong>
      <small>
        {[r.itemName ? r.item : '', r.spec, r.unit].filter(Boolean).join(' · ')}
      </small>
    </div>
  );
}
export function Parameters<T extends object>({
  values,
  apply,
  inputs,
  description,
}: {
  values: T;
  apply: (v: T) => void;
  inputs: [keyof T & string, string, number, number, number?, boolean?][];
  description?: string;
}) {
  return (
    <details className="op-params">
      <summary>调整计算参数</summary>
      <form
        className="wo-actions mt-3"
        onSubmit={(event) => {
          event.preventDefault();
          const edit = new FormData(event.currentTarget);
          const diff = Object.fromEntries(
            inputs.map(([key]) => [
              key,
              edit.get(key) === '' ? undefined : Number(edit.get(key)),
            ]),
          );
          apply({ ...values, ...diff });
        }}
      >
        {inputs.map(([key, title, min, max, step, blank]) => (
          <label key={key} className="wo-label">
            {title}
            <input
              type="number"
              name={key}
              defaultValue={values[key] as number | undefined}
              className="wo-field"
              min={min}
              max={max}
              step={step ?? 1}
              required={!blank}
              placeholder={blank ? '按来源' : '请输入'}
            />
          </label>
        ))}
        <button className="wo-btn primary" type="submit">
          应用参数
        </button>
      </form>
      {description && <p className="wo-sub mt-2">{description}</p>}
    </details>
  );
}
