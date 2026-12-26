import { useId, useState } from 'react';
import { Settings2 } from 'lucide-react';
import { Notice } from '../office/Common';
import { useAction } from '../office/useAction';
import { useOffice, updateOffice } from '../office/book';
import { useLookup } from '../office/useLookup';
import { traceCatalog } from '../office/trace';
import { type CatalogField } from '../analysis/catalog';
import { type Operation } from './catalog';
import { fields, type TableId } from './model';
import {
  checkMapping,
  kindNames,
  catalogOptions,
  financial,
  liveTables,
  mappingFields,
  mappingKey,
  type Mapping,
} from './live';

function Edit({ table: t, online }: { table: TableId; online: boolean }) {
  const settings = useOffice((s) => s.book.mapping[mappingKey(t)]);
  const [draft, set] = useState<Mapping>(settings ?? {}),
    [meta, load] = useState<CatalogField[]>();
  const options = meta ? [...catalogOptions(meta)] : [];
  const id = useId();
  const { start } = useLookup(),
    { busy, run, error } = useAction();
  const change = (k: string, v: string) => {
    if (k === 'form') load(undefined);
    set((old) => ({ ...old, [k]: v.trim() }));
  };
  return (
    <div className="wo-stack">
      <div className="wo-sub">
        {fields[t].note}{' '}
        {financial(t)
          ? '来源环节映射原始单据的表单标识或中文环节。审核、作废状态使用金蝶代码。'
          : t === 'policy' || t === 'locations'
            ? '请使用已核实且唯一的有效记录。'
            : '审核和作废状态按金蝶 C 和 A 筛选。'}{' '}
        {t === 'moves' && '流水查询需要先配置库存参数中的流水开始日。'}
        组织请映射内码。带 * 的字段必填。
      </div>
      <div className="wo-row">
        <label className="wo-label">
          表单标识 *
          <input
            className="wo-field"
            disabled={!!busy}
            maxLength={100}
            value={draft.form ?? ''}
            onChange={(e) => change('form', e.target.value)}
            placeholder="输入当前账套的表单标识"
          />
        </label>
        <button
          className="wo-btn self-end"
          disabled={!online || !!busy || !draft.form}
          onClick={() =>
            run('字段', async () => {
              load(await traceCatalog(draft.form, start()));
            })
          }
        >
          {busy === '字段' ? '正在读取…' : '只读查看字段'}
        </button>
        {meta && (
          <span className="wo-sub">
            已读取 {meta.length} 个字段，输入时可按名称选择
          </span>
        )}
      </div>
      <datalist id={id}>
        {options.map(([key, name]) => (
          <option value={key} key={key}>
            {name}
          </option>
        ))}
      </datalist>
      <div className="op-map">
        {mappingFields(t).map((f) => (
          <label key={f.key} className="wo-label">
            {f.label}
            {f.required ? ' *' : ''}
            <input
              className="wo-field"
              list={id}
              disabled={!!busy}
              value={draft[f.key] ?? ''}
              maxLength={160}
              onChange={(e) => change(f.key, e.target.value)}
              placeholder="字段标识"
            />
          </label>
        ))}
      </div>
      {!!kindNames(t).length && (
        <div>
          <p className="wo-sub">
            如果业务类型列返回代码，可以逐项填写对应值。多个值用逗号分隔，中文全称默认识别。代码仅在本机转换。
          </p>
          <div className="op-map mt-2">
            {kindNames(t).map((name) => (
              <label className="wo-label" key={name}>
                {name}对应代码
                <input
                  className="wo-field"
                  disabled={!!busy}
                  maxLength={500}
                  value={draft['code-' + name] ?? ''}
                  onChange={(e) => change('code-' + name, e.target.value)}
                  placeholder="可留空"
                />
              </label>
            ))}
          </div>
        </div>
      )}
      <div className="wo-row">
        <button
          className="wo-btn primary"
          disabled={!!busy || !online}
          onClick={() =>
            run(
              '保存',
              async () => {
                const metadata =
                  meta ?? (await traceCatalog(draft.form || '', start()));
                load(metadata);
                checkMapping(t, draft, metadata);
                await updateOffice((book) => {
                  book.mapping[mappingKey(t)] = draft;
                });
              },
              '字段映射已保存，下次读取时生效',
            )
          }
        >
          验证并保存到本机
        </button>
        <button
          className="wo-btn"
          disabled={!!busy || !settings}
          onClick={() =>
            run(
              '移除',
              async () => {
                await updateOffice((book) => {
                  delete book.mapping[mappingKey(t)];
                });
                set({});
                load(undefined);
              },
              '本机已停用此项字段映射',
            )
          }
        >
          停用映射
        </button>
        <span className="wo-sub">
          {settings ? '已启用 ' + settings.form : '未配置，可改用 Excel 补充'}
        </span>
      </div>
      <Notice>{error}</Notice>
    </div>
  );
}
export function Extensions({ op, online }: { op: Operation; online: boolean }) {
  const tabs = liveTables(op);
  const [tab, pick] = useState(tabs[0]);
  if (!tabs.length) return null;
  return (
    <details className="op-extensions">
      <summary>
        <Settings2 size={15} /> 扩展字段映射
      </summary>
      <div className="wo-stack mt-3">
        <p className="wo-sub">
          金蝶的自定义表单各有不同。请用已经核实口径的表单逐项配置。只读取当前组织，不执行写入。
          {!online ? '连接后可验证并保存到当前账套的本机配置。' : ''}
        </p>
        <div className="wo-row">
          {tabs.map((t) => (
            <button
              className={'wo-btn ' + (tab === t ? 'primary' : '')}
              aria-pressed={tab === t}
              key={t}
              onClick={() => pick(t)}
            >
              {fields[t].title}
            </button>
          ))}
        </div>
        <Edit table={tab} key={tab} online={online} />
      </div>
    </details>
  );
}
