import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
  type KeyboardEvent,
  type ClipboardEvent,
} from 'react';
import {
  applyGrid,
  box,
  contains,
  copyGrid,
  orderGrid,
  plainLayout,
  totals,
  type Box,
  type Entry,
  type Ordering,
} from './grid';
import type { Field, GridLayout, Row } from './model';
import type { Patch } from './drafts';
import type { Center } from './useCenter';
import { mutate } from './workspace';

export function useGrid(
  c: Center,
  cols: Field[],
  list: Entry[],
  show: (p: number) => void,
) {
  const { d, w, job } = c;
  const [layout, configure] = useState<GridLayout>(
    () => w.layouts?.[d.scenario] ?? plainLayout(),
  );
  const [filters, filter] = useState<Patch>({}),
    [sort, order] = useState<Ordering[]>([]);
  const [panel, view] = useState<'' | 'columns' | 'search' | 'filter'>('');
  const [filterKey, target] = useState<Field>('material');
  const [selection, select] = useState<{
    entries: Entry[];
    signature: string;
    boxes: Box[];
  }>();
  const [reveal, unhide] = useState<Field>();
  const [same, highlight] = useState(false);
  const ordered = useMemo(
    () =>
      [...new Set([...layout.order, ...cols])].filter((k) => cols.includes(k)),
    [cols, layout.order],
  );
  const keys = useMemo(() => {
    const shown = ordered.filter(
      (k) => !layout.hidden.includes(k) || k === reveal,
    );
    return shown.length ? shown : ordered.slice(0, 1);
  }, [ordered, layout.hidden, reveal]);
  const signature = keys.join(',');
  const entries = useMemo(
    () => orderGrid(list, sort, filters),
    [list, sort, filters],
  );
  const boxes = useMemo(
    () =>
      selection?.entries === entries && selection.signature === signature
        ? selection.boxes
        : [],
    [selection, entries, signature],
  );
  const anchor = useRef({ i: 0, j: 0 });
  const drag = useRef<'select' | 'fill' | undefined>(undefined);
  const resize = useRef<{ x: number; width: number; k: Field } | undefined>(
    undefined,
  );
  const [sweep, extend] = useState<Box>();
  const width = (k: Field) => layout.sizes[k] ?? 138;
  const styles = keys.map((k, j): CSSProperties => {
    const size = width(k);
    return {
      width: size,
      minWidth: size,
      maxWidth: size,
      ...(j < layout.freeze
        ? {
            position: 'sticky',
            left: keys.slice(0, j).reduce((n, f) => n + width(f), 80),
          }
        : { left: 'auto' }),
    };
  });
  const mark = (boxes: Box[]) => select({ entries, signature, boxes });
  const clear = (field?: Field) => {
    filter({});
    order([]);
    select(undefined);
    show(0);
    unhide(field);
  };
  function run(rows: Row[], label: string) {
    if (rows.length === d.rows.length && rows.every((r, i) => r === d.rows[i]))
      return;
    c.edit({ rows }, label);
    select(undefined);
  }
  function command(
    action: 'down' | 'erase' | 'paste',
    regions = boxes,
    text = '',
  ) {
    if (!regions.length) return;
    void job.run('编辑选区', () =>
      run(
        applyGrid(d.rows, entries, keys, regions, action, text),
        { down: '向下填充', erase: '清空选区', paste: '粘贴区域' }[action],
      ),
    );
  }
  const finish = useRef(() => {});
  useEffect(() => {
    const move = (e: globalThis.MouseEvent) => {
      const v = resize.current;
      if (!v) return;
      const n = Math.min(
        460,
        Math.max(92, Math.round(v.width + e.clientX - v.x)),
      );
      configure((t) => ({ ...t, sizes: { ...t.sizes, [v.k]: n } }));
    };
    const up = () => {
      if (drag.current === 'fill') finish.current();
      drag.current = undefined;
      resize.current = undefined;
      extend(undefined);
    };
    const stop = () => {
      drag.current = undefined;
      resize.current = undefined;
      extend(undefined);
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
    window.addEventListener('blur', stop);
    return () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
      window.removeEventListener('blur', stop);
    };
  }, []);
  useEffect(() => {
    finish.current = () => {
      if (
        sweep &&
        sweep.bottom > sweep.top &&
        sweep.bottom < entries.length &&
        boxes.length
      ) {
        command('down', [sweep]);
        mark([sweep]);
      }
    };
  });
  function head(k: Field, more: boolean) {
    const item = sort.find((t) => t.key === k);
    const keep = more ? sort.filter((t) => t.key !== k) : [];
    order(item?.desc ? keep : [...keep, { key: k, desc: !!item }]);
    show(0);
  }
  function down(e: MouseEvent, i: number, j: number) {
    if (e.button !== 0) return;
    const multi = e.ctrlKey || e.metaKey,
      shift = e.shiftKey && !!boxes.length;
    const a = shift ? anchor.current : { i, j };
    anchor.current = a;
    const older = shift ? boxes.slice(0, -1) : multi ? boxes : [];
    mark([...older, box(a.i, a.j, i, j)]);
    drag.current = 'select';
  }
  function enter(i: number, j: number) {
    const last = boxes.at(-1);
    if (!last) return;
    if (drag.current === 'fill') {
      extend(box(last.bottom, last.left, Math.max(i, last.bottom), last.right));
      return;
    }
    if (drag.current === 'select') {
      const a = anchor.current;
      mark([...boxes.slice(0, -1), box(a.i, a.j, i, j)]);
    }
  }
  function handle(e: MouseEvent, i: number, j: number) {
    e.stopPropagation();
    e.preventDefault();
    if (e.button !== 0) return;
    const b = boxes.at(-1);
    if (!b || !contains(b, i, j)) mark([box(i, j)]);
    drag.current = 'fill';
  }
  function paste(text: string, i: number, j: number) {
    command(
      'paste',
      boxes.some((b) => contains(b, i, j)) ? boxes : [box(i, j)],
      text,
    );
  }
  function copy(e: ClipboardEvent, i: number, j: number) {
    e.preventDefault();
    e.clipboardData.setData(
      'text/plain',
      copyGrid(
        entries,
        keys,
        boxes.some((b) => contains(b, i, j)) ? boxes : [box(i, j)],
      ),
    );
  }
  function shortcuts(e: KeyboardEvent, i: number, j: number) {
    const mod = e.ctrlKey || e.metaKey,
      k = e.key.toLowerCase();
    if (mod && ['h', 'f'].includes(k)) view('search');
    else if (mod && k === 'd') command('down');
    else if (mod && k === 'a' && entries.length)
      mark([box(0, 0, entries.length - 1, keys.length - 1)]);
    else if (mod && (k === 'z' || k === 'y')) {
      if (k === 'y' || e.shiftKey) c.redo();
      else c.undo();
    } else if (k === 'delete' || k === 'backspace')
      command(
        'erase',
        boxes.some((b) => contains(b, i, j)) ? boxes : [box(i, j)],
      );
    else if (k === 'escape') {
      select(undefined);
      view('');
    } else return false;
    e.preventDefault();
    return true;
  }
  const stats = useMemo(
    () => totals(entries, keys, boxes),
    [entries, keys, boxes],
  );
  const change = (patch: Partial<GridLayout>) => {
    configure({ ...layout, ...patch });
    unhide(undefined);
  };
  function exchange(from: Field, to: Field) {
    if (from === to) return;
    const a = [...ordered];
    a.splice(ordered.indexOf(from), 1);
    a.splice(ordered.indexOf(to), 0, from);
    const others = layout.order.filter((k) => !cols.includes(k));
    change({ order: [...a, ...others] });
  }
  const save = () =>
    job.run(
      '保存视图',
      () =>
        mutate((book) => {
          (book.layouts ??= {})[d.scenario] = layout;
        }, '保存明细列布局'),
      '已保存本场景列布局',
    );
  return {
    keys,
    entries,
    styles,
    boxes,
    mark,
    ordered,
    clear,
    signature,
    layout,
    change,
    head,
    command,
    run,
    save,
    filter,
    filters,
    sort,
    view,
    panel,
    filterKey,
    target,
    same,
    highlight,
    sweep,
    stats,
    exchange,
    startSize: (e: MouseEvent, k: Field) => {
      e.preventDefault();
      resize.current = { k, x: e.clientX, width: width(k) };
    },
    down,
    enter,
    handle,
    paste,
    copy,
    shortcuts,
  };
}

export type Sheet = ReturnType<typeof useGrid>;
