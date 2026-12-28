import { useEffect, useRef, useState } from 'react';
import { supplyLoad } from '../supply/store';
import { localCodes, onlineCodes, scanUpdate, type Candidate } from './scan';
import { directory } from './read';
import type { Center } from './useCenter';
export function Scanner({ c }: { c: Center }) {
  const [barcode, put] = useState(''),
    [choices, set] = useState<Candidate[]>([]),
    [online, remote] = useState(false);
  const [options, change] = useState({
    qty: '1',
    supplier: '',
    warehouse: '',
    due: '',
  });
  const [merge, combine] = useState(true),
    [log, record] = useState<string[]>([]);
  const el = useRef<HTMLInputElement>(null);
  const draft = useRef(c.d);
  useEffect(() => {
    draft.current = c.d;
  }, [c.d]);
  const code = barcode.trim();
  function add(item: Candidate) {
    if (c.d !== draft.current) throw Error('草稿已变动，请重新扫码');
    const { r, replace } = scanUpdate(
      c.d,
      c.w.settings,
      item,
      code,
      {
        qty: options.qty.trim(),
        supplier: options.supplier.trim(),
        due: options.due,
      },
      merge,
    );
    if (replace) {
      c.edit(
        { rows: c.d.rows.map((v) => (v.id === r.id ? r : v)) },
        '连续扫码累计 ' + code,
      );
      c.locate(r.id, 'qty');
    } else c.append([r], '扫码添加 ' + code);
    record(
      [
        code +
          ' · ' +
          r.material +
          ' · ' +
          r.warehouse +
          ' · ' +
          (replace ? '累计 ' : '新增 ') +
          r.qty +
          ' ' +
          r.unit,
        ...log,
      ].slice(0, 20),
    );
    put('');
    set([]);
    el.current?.focus();
  }
  function scan() {
    if (!code || c.job.busy) return;
    void c.job.start('扫码识别', async (signal, _, guard) => {
      const result = online
        ? onlineCodes(
            await directory('material', [], signal, code, '', true),
            code,
            c.org,
            options.warehouse.trim(),
          )
        : localCodes(
            (await supplyLoad()).data.stock,
            code,
            c.org,
            options.warehouse.trim(),
          );
      guard();
      if (el.current?.value.trim() !== code) return;
      if (!result.length) {
        el.current?.select();
        throw Error('没有精确匹配的物料，请核对组织、仓库、条码和库存底表');
      }
      if (result.length === 1) add(result[0]);
      else set(result);
    });
  }
  return (
    <div className="oc-hint">
      <div className="wo-row">
        <label>
          条码或物料编码{' '}
          <input
            autoFocus
            ref={el}
            className="wo-field"
            maxLength={100}
            value={barcode}
            placeholder="扫码后回车"
            onChange={(e) => {
              put(e.target.value);
              set([]);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                e.preventDefault();
                scan();
              }
            }}
          />
        </label>
        <button
          className="wo-btn primary"
          disabled={!code || !!c.job.busy}
          onClick={scan}
        >
          识别并录入
        </button>
        <label>
          <input
            type="checkbox"
            checked={merge}
            onChange={(e) => combine(e.target.checked)}
          />{' '}
          相同扫码行累计
        </label>
        <label>
          <input
            type="checkbox"
            disabled={!c.online}
            checked={online}
            onChange={(e) => {
              remote(e.target.checked);
              set([]);
            }}
          />{' '}
          只读查询金蝶物料
        </label>
      </div>
      <div className="wo-filter">
        {(
          [
            ['qty', '单次数量'],
            ['supplier', '供应商编码'],
            ['warehouse', '仓库编码'],
            ['due', '交货日期'],
          ] as const
        ).map(([k, n]) => (
          <label key={k} className="wo-label">
            {n}
            <input
              type={k === 'due' ? 'date' : 'text'}
              className="wo-field"
              maxLength={128}
              value={options[k]}
              onChange={(e) => {
                change({ ...options, [k]: e.target.value });
                set([]);
              }}
            />
          </label>
        ))}
      </div>
      <p className="wo-sub">
        默认使用正式库存底表。仅添加到当前草稿，带有价格、拆分或关联来源的行单独新增。使用
        Ctrl / ⌘ + Z 撤销最近一次修改。
      </p>
      {choices.length > 1 && (
        <>
          <b>匹配到多条，请选择物料与货主</b>
          <div className="wo-row">
            {choices.map((t, i) => (
              <button
                className="wo-btn"
                key={i}
                onClick={() => c.job.run('扫码录入', () => add(t))}
              >
                {[
                  t.material,
                  t.name,
                  t.spec,
                  t.unit,
                  t.org,
                  t.warehouse,
                  t.owner,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </button>
            ))}
          </div>
        </>
      )}
      {log.length > 0 && (
        <details>
          <summary role="status">最近扫码 · {log[0]}</summary>
          {log.slice(1).map((s, i) => (
            <div className="wo-sub" key={i}>
              {s}
            </div>
          ))}
        </details>
      )}
    </div>
  );
}
