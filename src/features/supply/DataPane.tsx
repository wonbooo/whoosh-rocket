import { useState, useMemo, useCallback } from 'react';
import { Card, Table, Notice } from '../office/Common';
import { Field, Pick } from '../management/Kit';
import { readBooks } from '../office/readBooks';
import { usePendingWork } from '@/lib/usePendingWork';
import { tables, columns, type Entry, type Topic, keys } from './catalog';
import { entry, sheet, importRows, unique, meta, type Book } from './records';
import { pendingTitle, type Desk } from './context';
import { template } from './templates';
import { collectOrders, collectStock } from './connect';
const sortText = new Intl.Collator('zh', { numeric: true });
export function Library({
  c,
  initial = 'stock',
}: {
  c: Desk;
  initial?: Topic;
}) {
  const [t, select] = useState<Topic>(initial);
  return (
    <>
      <div className="wo-row">
        <label className="wo-label">
          业务资料
          <select
            className="wo-field"
            value={t}
            disabled={c.hasPendingData || !!c.job.busy || c.busy}
            onChange={(e) => select(e.target.value as Topic)}
          >
            {keys.map((k) => (
              <option key={k} value={k}>
                {tables[k].title} · {c.data[k].length}
              </option>
            ))}
          </select>
        </label>
        <span className="wo-sub">
          模板填写第一页，编码按文本，日期采用
          YYYY-MM-DD。百分数按百分点填写，如 98.5。
        </span>
      </div>
      <DataPane key={t} c={c} topic={t} opened />
    </>
  );
}
export function DataPane<T extends Topic>({
  c,
  topic,
  opened = false,
}: {
  c: Desk;
  topic: T;
  opened?: boolean;
}) {
  const { job } = c,
    title = tables[topic].title,
    all = c.data[topic] as Entry<T>[];
  const cols = useMemo(() => columns(topic), [topic]);
  const [pending, preview] = useState<Entry<T>[]>(),
    [replace, setReplace] = useState(false),
    [raw, setRaw] = useState<Record<string, string>>(),
    [id, choose] = useState(''),
    [filter, setFilter] = useState(''),
    [order, sort] = useState(''),
    [desc, down] = useState(false),
    [fields, show] = useState<string[]>([]),
    [auto, autoSet] = useState(false),
    [codes, setCodes] = useState('');
  usePendingWork(pendingTitle, !!raw || !!pending);
  const editingDisabled = !!raw || !!pending || !!job.busy || c.busy;
  const views = c.book.views.filter((r) => r.topic === topic);
  const visible = cols.filter((v) => !fields.length || fields.includes(v.key));
  const select = useCallback(
    (q: string, key: string, d: boolean) => {
      const keyword = q.toLowerCase();
      if (!keyword && !key) return all;
      const rows = keyword
        ? all.filter((v) =>
            Object.values(v).join(' ').toLowerCase().includes(keyword),
          )
        : [...all];
      if (key)
        rows.sort((a, b) => {
          const left = a[key as keyof typeof a],
            right = b[key as keyof typeof b];
          const compare =
            typeof left === 'number' && typeof right === 'number'
              ? left - right
              : sortText.compare(String(left ?? ''), String(right ?? ''));
          return compare * (d ? -1 : 1);
        });
      return rows;
    },
    [all],
  );
  const rows = useMemo(
    () => select(filter, order, desc),
    [select, filter, order, desc],
  );
  const put = (
    book: Book,
    added: Entry<T>[],
    mode: 'merge' | 'replace' | 'append',
  ) => {
    const ids = new Set(added.map((r) => r.id));
    const saved = book.data[topic] as Entry<T>[];
    const result =
      mode === 'replace'
        ? added
        : [
            ...added,
            ...saved.filter((v) => mode !== 'merge' || !ids.has(v.id)),
          ];
    unique(topic, result);
    const previous = book.data.watch;
    (book.data as unknown as Record<Topic, Entry<T>[]>)[topic] = result;
    if (topic === 'watch') {
      const current = new Map(book.data.watch.map((t) => [t.id, t]));
      const keep = new Set(
        previous
          .filter((t) => {
            const next = current.get(t.id);
            return (
              next &&
              next.topic === t.topic &&
              next.org === t.org &&
              next.key === t.key
            );
          })
          .map((t) => t.id),
      );
      book.baselines = book.baselines.filter((v) => keep.has(v.id));
    }
  };
  const start = (v?: Entry<T>) => {
    choose(v?.id || '');
    setRaw(
      Object.fromEntries(
        cols.map((f) => [
          f.key,
          v
            ? String(v[f.key] ?? '')
            : f.key === 'date'
              ? c.day
              : f.key === 'org'
                ? c.org
                : '',
        ]),
      ),
    );
  };
  const extract = (list: Entry<T>[], shown: string[]) =>
    c.output(title, [
      sheet(topic, list, false, shown.length ? shown : undefined),
    ]);
  return (
    <details className="sp-data" open={opened || undefined}>
      <summary>
        {title} · {all.length} 行 · 录入、导入与查询
      </summary>
      <Card sub="相同主键不能重复导入。追加保留原资料，整表替换需再次确认。">
        <div className="wo-row">
          <button
            className="wo-btn primary"
            disabled={editingDisabled}
            onClick={() => start()}
          >
            新增记录
          </button>
          <button
            className="wo-btn"
            onClick={() => c.output(title + '模板', template(topic))}
          >
            下载模板
          </button>
          <label className="wo-btn mg-upload">
            批量导入
            <input
              type="file"
              className="sr-only"
              multiple
              disabled={editingDisabled}
              accept=".xlsx,.xls"
              onChange={(e) => {
                const files = [...(e.target.files ?? [])];
                e.target.value = '';
                if (files.length)
                  void job.start(
                    '校验文件',
                    async (signal, progress, guard) => {
                      const grids = await readBooks(files, {
                        training: c.demo,
                        signal,
                        progress: (i, n) =>
                          progress('校验文件 ' + i + ' / ' + n),
                      });
                      guard();
                      const values = grids.flatMap((g) =>
                        importRows(topic, g, c.actor, c.demo),
                      );
                      unique(topic, values);
                      setReplace(false);
                      preview(values);
                    },
                  );
              }}
            />
          </label>
          <button
            className="wo-btn"
            disabled={!rows.length}
            onClick={() => extract(rows, fields)}
          >
            导出筛选结果
          </button>
        </div>
        {(topic === 'orders' || topic === 'stock') && !c.demo && (
          <div className="wo-row">
            <Field
              name={
                topic === 'orders'
                  ? '采购单号（逗号分隔）'
                  : '物料编码（逗号分隔）'
              }
              value={codes}
              change={setCodes}
            />
            <button
              className="wo-btn"
              disabled={!c.online || !codes || editingDisabled}
              onClick={() =>
                job.start('核对金蝶', async (signal, _, guard) => {
                  const refs = [
                    ...new Set(codes.split(/[，,\s]+/).filter(Boolean)),
                  ];
                  const records = await (topic === 'orders'
                    ? collectOrders(c, refs, signal)
                    : collectStock(c, refs, signal));
                  guard();
                  setReplace(false);
                  preview(records as unknown as Entry<T>[]);
                })
              }
            >
              从金蝶只读核对
            </button>
          </div>
        )}
        {raw && (
          <section className="sp-highlight">
            <h3>
              {id ? '修改' : '新增'} · {title}
            </h3>
            <div className="wo-filter">
              {cols.map((f) => {
                const props = {
                  name: f.title + (f.required ? ' *' : ''),
                  value: raw[f.key] || '',
                  change: (v: string) => setRaw({ ...raw, [f.key]: v }),
                };
                return f.choices ? (
                  <Pick key={f.key} {...props} items={['', ...f.choices]} />
                ) : f.key === 'content' || f.key === 'terms' ? (
                  <label key={f.key} className="wo-label">
                    {f.title}
                    <textarea
                      className="wo-field"
                      value={props.value}
                      onChange={(e) => props.change(e.target.value)}
                    />
                  </label>
                ) : (
                  <Field
                    key={f.key}
                    {...props}
                    type={
                      f.type === 'd'
                        ? 'date'
                        : f.type === 'm'
                          ? 'month'
                          : f.numeric
                            ? 'number'
                            : 'text'
                    }
                  />
                );
              })}
            </div>
            <div className="wo-row">
              <button
                className="wo-btn primary"
                onClick={() =>
                  job.run(
                    '保存资料',
                    async () => {
                      const v = entry(topic, raw, c.actor);
                      if (id) v.id = id;
                      await c.save(
                        (b) => put(b, [v], 'merge'),
                        title + (id ? '更新' : '新增') + ' · ' + v.id,
                      );
                      setRaw(undefined);
                    },
                    '资料已保存',
                  )
                }
              >
                保存记录
              </button>
              <button className="wo-btn" onClick={() => setRaw(undefined)}>
                取消
              </button>
            </div>
          </section>
        )}
        {pending && (
          <div className="sp-highlight">
            <Notice tone="info">
              预览 {pending.length} 行。只读核对按原行更新，工作簿默认追加。
            </Notice>
            <Table
              items={pending}
              columns={['来源', ...cols.map((f) => f.title)]}
              render={(r) => [
                r.origin,
                ...cols.map((f) => String(r[f.key] ?? '—')),
              ]}
              size={6}
            />
            {!pending[0]?.origin.startsWith('金蝶只读') && (
              <label>
                <input
                  type="checkbox"
                  checked={replace}
                  onChange={(e) => setReplace(e.target.checked)}
                />{' '}
                整表替换现有 {all.length} 行
              </label>
            )}
            <div className="wo-row">
              <button
                className="wo-btn primary"
                onClick={() =>
                  job.run(
                    '确认导入',
                    async () => {
                      if (
                        replace &&
                        all.length &&
                        !(await c.ask.confirm(
                          '原表共 ' +
                            all.length +
                            ' 行，替换后保留导入的 ' +
                            pending.length +
                            ' 行。',
                          '覆盖本机 ' + title + '？',
                          '确认替换',
                        ))
                      )
                        return false;
                      await c.save(
                        (b) => put(b, pending, replace ? 'replace' : 'merge'),
                        title + '导入 ' + pending.length + ' 行',
                      );
                      preview(undefined);
                    },
                    '已导入',
                  )
                }
              >
                确认导入
              </button>
              <button className="wo-btn" onClick={() => preview(undefined)}>
                放弃导入
              </button>
            </div>
          </div>
        )}
        <div className="wo-row">
          <Field name="查找" value={filter} change={setFilter} />
          <label className="wo-label">
            排序
            <select
              className="wo-field"
              value={order}
              onChange={(e) => sort(e.target.value)}
            >
              <option value="">默认顺序</option>
              {cols.map((f) => (
                <option value={f.key} key={f.key}>
                  {f.title}
                </option>
              ))}
            </select>
          </label>
          <button className="wo-btn sm" onClick={() => down(!desc)}>
            {desc ? '降序' : '升序'}
          </button>
          <details>
            <summary>显示列</summary>
            {cols.map((f) => (
              <label key={f.key}>
                <input
                  type="checkbox"
                  checked={!fields.length || fields.includes(f.key)}
                  onChange={(e) =>
                    show(
                      e.target.checked
                        ? [...fields, f.key]
                        : visible.map((v) => v.key).filter((k) => k !== f.key),
                    )
                  }
                />
                {f.title} ·{' '}
              </label>
            ))}
          </details>
          <label>
            <input
              type="checkbox"
              checked={auto}
              onChange={(e) => autoSet(e.target.checked)}
            />{' '}
            回放时导出
          </label>
          <button
            className="wo-btn"
            onClick={() =>
              job.run(
                '录制查询',
                async () => {
                  const name = await c.ask.prompt(
                    '保存筛选、排序、列选择及导出操作。回放使用当前资料。',
                    '保存常用操作',
                    title,
                  );
                  if (!name?.trim()) return false;
                  await c.save(
                    (b) =>
                      b.views.push({
                        ...meta(c.actor),
                        title: name,
                        topic,
                        query: filter,
                        fields,
                        order,
                        descending: desc,
                        autoExport: auto,
                      }),
                    '录制查询 ' + name,
                  );
                },
                '已保存常用操作',
              )
            }
          >
            保存常用操作
          </button>
        </div>
        {views.length > 0 && (
          <div className="wo-row">
            回放{' '}
            {views.map((v) => (
              <span key={v.id}>
                <button
                  className="wo-btn sm"
                  onClick={() => {
                    setFilter(v.query);
                    sort(v.order);
                    down(v.descending);
                    show(v.fields);
                    autoSet(v.autoExport);
                    if (v.autoExport)
                      extract(select(v.query, v.order, v.descending), v.fields);
                  }}
                >
                  {v.title}
                  {v.autoExport ? ' · 导出' : ''}
                </button>
                <button
                  aria-label={'移除操作 ' + v.title}
                  className="wo-btn sm"
                  onClick={() =>
                    job.run('移除操作', () =>
                      c.save((b) => {
                        b.views = b.views.filter((x) => x.id !== v.id);
                      }, '移除查询 ' + v.title),
                    )
                  }
                >
                  ×
                </button>
              </span>
            ))}
          </div>
        )}
        <Table
          columns={[
            '操作',
            ...visible.map((f) => f.title),
            '来源',
            '最后更新',
            '经办人',
          ]}
          items={rows}
          size={12}
          render={(r) => [
            <div className="wo-row">
              <button
                className="wo-btn sm"
                disabled={editingDisabled}
                onClick={() => start(r)}
              >
                编辑
              </button>
              <button
                className="wo-btn sm"
                disabled={editingDisabled}
                onClick={() =>
                  job.run('删除记录', async () => {
                    if (
                      !(await c.ask.confirm(
                        '仅删除本机 ' +
                          title +
                          ' 中的这一行，其他来源不会同步更新。',
                        '移除此行？',
                        '移除',
                      ))
                    )
                      return;
                    await c.save(
                      (b) =>
                        put(
                          b,
                          all.filter((v) => v.id !== r.id),
                          'replace',
                        ),
                      title + '移除 ' + r.id,
                    );
                  })
                }
              >
                移除
              </button>
            </div>,
            ...visible.map((f) => String(r[f.key] ?? '—')),
            r.origin,
            r.at.slice(0, 10),
            r.by,
          ]}
        />
      </Card>
    </details>
  );
}
