import { useEffect, useRef, useState } from 'react';
import { useKingdeeStore, connectionKey } from '@/store/useKingdeeStore';
import { kingdeeApi } from '@/apis/kingdee/api';
import { compileFilters, fieldKeys } from '../analysis/model';
import { BOARD_TEMPLATES } from '../analysis/templates';
import { message, updateOffice, useOffice } from '../office/book';
import { useAction } from '../office/useAction';
import { Notice } from '../office/Common';
import { checkProfile, readData } from './read';
import { caption, profiles, type Field } from './sources';
import { insightId, defaultSettings, type Subject } from './registry';

async function checkTemplate(id: string, signal: AbortSignal) {
  const sub = insightId(id);
  if (sub) {
    const data = await readData(defaultSettings(sub), signal, {
      preview: true,
    });
    return [data.source + ' 可读取', ...data.notes].join(' · ');
  }
  const legacy = BOARD_TEMPLATES.find((t) => t.id === id);
  if (!legacy) return '请在看板中核对个人配置';
  const seen = new Set<string>();
  for (const d of legacy.build().datasets) {
    const fields = fieldKeys(d);
    const filterString = compileFilters(d.filters, new Date());
    if (seen.has(fields + filterString + d.formId)) continue;
    seen.add(fields + filterString + d.formId);
    const p = await kingdeeApi.queryBill({
      formId: d.formId,
      fieldKeys: fields,
      filterString,
      topCount: 1,
      signal,
    });
    if (
      p.rows.some(
        (row) => !Array.isArray(row) || row.length !== fields.split(',').length,
      )
    )
      throw new Error('返回字段不完整 · ' + d.name);
  }
  return '字段与只读查询已通过检查';
}
export function Precheck({ id }: { id: string }) {
  const [status, setStatus] = useState({ text: '', bad: false });
  const scope = useKingdeeStore(connectionKey),
    online = useKingdeeStore((s) => !!s.sessionId);
  const [count, refresh] = useState(0);
  const known = insightId(id) || BOARD_TEMPLATES.some((t) => t.id === id);
  useEffect(() => {
    if (!online || !known) return;
    const c = new AbortController();
    setStatus({ text: '正在检查字段和读取权限…', bad: false });
    void checkTemplate(id, c.signal)
      .then((text) => {
        if (!c.signal.aborted) setStatus({ text, bad: false });
      })
      .catch((e) => {
        if (!c.signal.aborted) setStatus({ text: message(e), bad: true });
      });
    return () => c.abort();
  }, [id, online, scope, known, count]);
  if (!known) return null;
  if (!online)
    return (
      <p className="wo-sub">
        离线时创建临时看板，连接后才能核对权限和真实数据。
      </p>
    );
  return (
    <>
      <Notice tone={status.bad ? 'error' : 'info'}>{status.text}</Notice>
      {status.bad && (
        <>
          <p className="wo-sub">可先留存配置，修正来源后再查询。</p>
          <button className="wo-btn" onClick={() => refresh((n) => n + 1)}>
            重新检查
          </button>
        </>
      )}
    </>
  );
}
export function MappingPanel({
  id,
  onSaved,
}: {
  id: Subject;
  onSaved?: () => void;
}) {
  const existing = useOffice((s) => s.book.mapping[id]);
  const [values, set] = useState<Record<string, string>>(existing ?? {});
  const { run, error, busy } = useAction(),
    [info, show] = useState<Awaited<ReturnType<typeof checkProfile>>>();
  const scope = useKingdeeStore((s) => s.generation);
  const ctl = useRef<AbortController | null>(null);
  useEffect(() => () => ctl.current?.abort(), []);
  const p = profiles[id];
  if (!p) return null;
  const inspect = (save = false) =>
    run(
      save ? '保存' : '读取',
      async () => {
        const c = new AbortController();
        ctl.current = c;
        if (!useKingdeeStore.getState().sessionId)
          throw new Error('请先连接金蝶');
        const result = await checkProfile(id, c.signal, values);
        if (c.signal.aborted) return;
        show(result);
        if (save) {
          await readData(defaultSettings(id), c.signal, {
            edits: values,
            preview: true,
          });
          if (c.signal.aborted) return;
          await updateOffice((d) => {
            d.mapping[id] = values;
          }, scope);
          onSaved?.();
        }
      },
      save ? '字段映射已通过检查并保存' : '',
    );
  const update = (k: string, v: string) => set((o) => ({ ...o, [k]: v }));
  return (
    <details className="wo-card" data-no-export="">
      <summary>核对表单与字段 · {values.form || p.form}</summary>
      <p className="wo-sub my-2">
        留空的可选字段会被排除。请核对组织、分录、日期、余额和单位，系统用一条只读查询检查可访问性，不能替代业务对账。
      </p>
      <div className="wo-row">
        {(p.kind === 'inventory' || p.kind === 'other') && (
          <label className="wo-label">
            实际表单标识
            <input
              className="wo-field"
              placeholder={p.form}
              value={values.form ?? ''}
              onChange={(e) => {
                show(undefined);
                update('form', e.target.value);
              }}
            />
          </label>
        )}
        <button className="wo-btn" disabled={!!busy} onClick={() => inspect()}>
          读取字段
        </button>
        <button
          className="wo-btn"
          disabled={!!busy}
          onClick={() => {
            set({});
            show(undefined);
          }}
        >
          填入默认映射
        </button>
      </div>
      {info && (
        <>
          <datalist id={'fields-' + id}>
            {info.meta.fields.map((f, i) => (
              <option key={i} value={f.key}>
                {f.name} · {f.entity}
              </option>
            ))}
          </datalist>
          <div className="wo-grid my-3">
            {(Object.keys(p.fields) as Field[]).map((k) => (
              <label className="wo-label" key={k}>
                <span>
                  {caption(id, k)}{' '}
                  {p.optional.includes(k)
                    ? '（可选）'
                    : info.missing.includes(k)
                      ? ' · 缺失'
                      : info.probes.includes(k)
                        ? ' · 需试读'
                        : ''}
                </span>
                <input
                  list={'fields-' + id}
                  className="wo-field"
                  value={values[k] ?? info.fields[k] ?? ''}
                  onChange={(e) => update(k, e.target.value)}
                  placeholder={p.fields[k]}
                />
              </label>
            ))}
          </div>
          <button
            className="wo-btn primary"
            disabled={!!busy}
            onClick={() => inspect(true)}
          >
            试读并保存到本账套
          </button>
        </>
      )}
      {busy && <span className="wo-sub">{busy}中…</span>}
      <Notice>{error}</Notice>
    </details>
  );
}
