import { lazy, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  ArrowRight,
  ClipboardList,
  ClipboardPaste,
  CloudDownload,
  FileDown,
  FileSpreadsheet,
  FolderClock,
  ListPlus,
  PackagePlus,
  PenLine,
  Upload,
} from 'lucide-react';
import { businessDay } from '@/lib/businessDate';
import { Card, Notice, Table } from '../office/Common';
import { orderLabels } from '../orders/types';
import {
  draft,
  fields,
  row,
  sceneKeys,
  scenarios,
  shift,
  visibleFields,
  type Row,
  type Scenario,
} from './model';
import { replaceScene } from './drafts';
import type { Center } from './useCenter';
import type { ImportSheet } from './workbook';
import { readFiles } from './load';
import { pasteRows } from './text';
import { sourceRows, fromPurchase } from './sources';
const ClaimPicker = lazy(() => import('./ClaimPicker'));
const choices = [
  ['常用采购', 0, 4],
  ['计划与分配', 4, 10],
  ['业务申请', 10, 15],
  ['原有下单', 15, 18],
] as const;
export function ScenarioSelect({
  value,
  change,
  label = '业务场景',
}: {
  value: Scenario;
  change: (s: Scenario) => void;
  label?: string;
}) {
  return (
    <label className="wo-label" data-guide="order-scene">
      {label}
      <select
        className="wo-field"
        value={value}
        onChange={(e) => change(e.target.value as Scenario)}
      >
        {choices.map(([name, i, j]) => (
          <optgroup key={name} label={name}>
            {sceneKeys.slice(i, j).map((s) => (
              <option value={s} key={s}>
                {scenarios[s][0]}
                {scenarios[s][1] ? '' : ' · 线下申请'}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
    </label>
  );
}
const inputs = [
  ['manual', '手工录入', PenLine],
  ['paste', '粘贴表格', ClipboardPaste],
  ['excel', '导入 Excel', FileSpreadsheet],
  ['live', '读取原单', CloudDownload],
  ['claims', '售后月表', ClipboardList],
] as const;
export function Inputs({
  c,
  compact = false,
}: {
  c: Center;
  compact?: boolean;
}) {
  const { state } = useLocation();
  const [mode, pick] = useState<(typeof inputs)[number][0]>(
    compact ? 'paste' : state?.orderEntry === 'excel' ? 'excel' : 'manual',
  );
  const [text, set] = useState(''),
    [sheets, list] = useState<ImportSheet[]>([]);
  const [bill, search] = useState(''),
    [due, date] = useState(shift(businessDay(), 7));
  const [incoming, received] = useState<Row[]>([]);
  const [chosen, select] = useState<Set<string>>(new Set());
  const input = useRef<HTMLInputElement>(null);
  const { d, job, append } = c;
  const source = ['sales', 'production', 'extra'].includes(d.scenario);
  const sourceLabel =
    d.scenario === 'sales' ? '销售订单' : source ? '用料清单' : '采购订单';
  const manual = () =>
    append(
      [
        row(
          { org: c.org, priority: d.scenario === 'urgent' ? '紧急' : '普通' },
          '手工',
          d.rows.length + 1,
        ),
      ],
      '新增明细',
    );
  const importFiles = (files: File[]) =>
    job.start('读取', async (signal, progress, guard) => {
      list([]);
      progress('正在读取 ' + files.length + ' 个工作簿');
      const result = await readFiles(files, signal);
      guard();
      list(result);
    });
  const compactText = text.length > 16000;
  const preview = compactText
    ? text.slice(0, 16000).split(/\r?\n/, 8).join('\n')
    : text;
  const selectedRows = sheets.filter((s) => s.selected).flatMap((s) => s.rows);
  return (
    <div className="oc-inputs" data-help-detail={mode}>
      <div
        data-guide="order-modes"
        className={
          d.scenario === 'reship' ? 'oc-options oc-claims' : 'oc-options'
        }
      >
        {inputs
          .filter(([k]) => k !== 'claims' || d.scenario === 'reship')
          .map(([k, label, Icon]) => (
            <button aria-pressed={k === mode} key={k} onClick={() => pick(k)}>
              <Icon size={16} />
              {label}
            </button>
          ))}
      </div>
      {mode === 'claims' && d.scenario === 'reship' && <ClaimPicker c={c} />}
      {mode === 'manual' && (
        <div className="oc-upload">
          <PenLine size={22} />
          <b>从一条明细开始</b>
          <p>
            填写编码或搜索物料，双击单元格编辑。可选中多行统一填写交期、采购员等字段。
          </p>
          <button className="wo-btn primary" onClick={manual}>
            <ListPlus size={15} />
            新增明细
          </button>
        </div>
      )}
      {mode === 'paste' && (
        <div className="oc-stack">
          <p className="wo-sub">
            可直接粘贴 Excel、WPS
            或聊天中的表格。带表头会自动识别。无表头时，按列顺序填写{' '}
            {visibleFields(d.scenario)
              .slice(0, 6)
              .map((k) => fields[k])
              .join('、')}
            。
          </p>
          {compactText && (
            <div className="oc-hint" role="status">
              已收到 {text.length.toLocaleString()}{' '}
              个字符。仅显示开头片段，识别时将使用完整内容。清空后可重新粘贴。
            </div>
          )}
          <textarea
            rows={5}
            spellCheck={false}
            className="wo-field"
            value={preview}
            readOnly={compactText}
            onPaste={(e) => {
              const v = e.clipboardData.getData('text/plain');
              if (v.length <= 16000 && !compactText) return;
              e.preventDefault();
              const el = e.currentTarget;
              const next = compactText
                ? v
                : text.slice(0, el.selectionStart) +
                  v +
                  text.slice(el.selectionEnd);
              if (next.length > 2_000_000) {
                job.setError('粘贴内容过大，请分批粘贴或从 Excel 导入');
                return;
              }
              job.setError('');
              set(next);
            }}
            onChange={(e) => set(e.target.value)}
            placeholder="在此粘贴表格，列之间可用制表符、逗号或空格"
            aria-label="粘贴表格内容"
          />
          <div className="wo-row">
            <button
              className="wo-btn primary"
              disabled={!text.trim()}
              onClick={() =>
                job.run('粘贴', () => {
                  append(pasteRows(text, d.scenario), '粘贴表格');
                  set('');
                })
              }
            >
              识别并添加
            </button>
            <button className="wo-btn" onClick={() => set('')}>
              清除粘贴内容
            </button>
          </div>
        </div>
      )}
      {mode === 'excel' && (
        <>
          <div
            className="oc-upload"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              if (!job.busy) void importFiles([...e.dataTransfer.files]);
            }}
          >
            <Upload size={22} />
            <b>可同时导入多个文件、多个工作表</b>
            <span>
              .xls / .xlsx · 单个 16 MB 以内，最多 12 个文件，单份草稿不超过
              5,000 行。
            </span>
            <input
              ref={input}
              hidden
              accept=".xlsx,.xls"
              multiple
              type="file"
              aria-label="多文件下单导入"
              onChange={(e) => {
                const files = [...(e.target.files ?? [])];
                e.target.value = '';
                if (files.length) void importFiles(files);
              }}
            />
            <div className="wo-row">
              <button
                className="wo-btn primary"
                onClick={() => input.current?.click()}
              >
                选择文件
              </button>
              <button
                className="wo-btn"
                data-guide="order-template"
                onClick={c.template}
              >
                下载模板与示例
              </button>
            </div>
          </div>
          {!!sheets.length && (
            <div className="oc-stack" data-guide="import-list">
              <Table
                size={8}
                columns={['导入', '文件', '工作表', '明细行', '识别结果']}
                items={sheets}
                render={(s, i) => [
                  <input
                    key={i}
                    type="checkbox"
                    aria-label={'导入 ' + s.file + ' ' + s.name}
                    checked={s.selected}
                    disabled={!!s.error}
                    onChange={() =>
                      list(
                        sheets.map((v) =>
                          v === s ? { ...s, selected: !s.selected } : v,
                        ),
                      )
                    }
                  />,
                  s.file,
                  s.name,
                  s.rows.length,
                  s.error || '可选',
                ]}
              />
              <div className="wo-row">
                <button
                  className="wo-btn"
                  onClick={() =>
                    list(sheets.map((v) => ({ ...v, selected: !v.error })))
                  }
                >
                  全选可用表
                </button>
                <button
                  className="wo-btn primary"
                  disabled={!selectedRows.length}
                  onClick={() =>
                    job.run('合并', () => {
                      append(selectedRows, 'Excel 导入');
                      list([]);
                    })
                  }
                >
                  添加 {selectedRows.length} 行并检查
                </button>
              </div>
            </div>
          )}
        </>
      )}
      {mode === 'live' && (
        <div className="oc-stack">
          <p className="wo-sub">
            按当前组织和完整{sourceLabel}编号只读查询。
            {source
              ? '可用逗号分隔多个编号。未交或未领量仅作为需求上限，请逐项核实实际缺口。'
              : '复制采购明细后仍需重核价格、单位和最新库存。'}
          </p>
          <div className="wo-filter">
            <label className="wo-label">
              {sourceLabel}编号
              <input
                className="wo-field"
                maxLength={256}
                data-guide="source-bill"
                value={bill}
                onChange={(e) => {
                  search(e.target.value);
                  received([]);
                }}
              />
            </label>
            {!source && !['returns', 'change'].includes(d.scenario) && (
              <label className="wo-label">
                新交期
                <input
                  type="date"
                  className="wo-field"
                  value={due}
                  onChange={(e) => {
                    date(e.target.value);
                    received([]);
                  }}
                />
              </label>
            )}
            <button
              className="wo-btn"
              disabled={!bill.trim() || !c.online}
              onClick={() =>
                job.start('查询原单', async (signal, progress, guard) => {
                  progress('读取' + sourceLabel);
                  received([]);
                  select(new Set());
                  const values = source
                    ? await sourceRows(d.scenario, bill, signal)
                    : await fromPurchase(bill.trim(), d.scenario, due, signal);
                  guard();
                  if (!values.length)
                    throw new Error('没有可带入的明细，请检查状态和权限');
                  received(values);
                })
              }
            >
              查询{sourceLabel}
            </button>
          </div>
          {!c.online && (
            <Notice tone="info">连接金蝶后可读取当前组织的原单。</Notice>
          )}
          {d.scenario === 'production' && (
            <Notice tone="info">
              未启用生产模块时可导入线下缺料清单，填写来源单号、分录、已核缺口与业务说明。
            </Notice>
          )}
          {!!incoming.length && (
            <>
              <Table
                columns={[
                  '选择',
                  '原单',
                  '分录',
                  '物料',
                  '数量',
                  '单位',
                  '交期',
                ]}
                items={incoming}
                render={(r) => [
                  <input
                    aria-label={'选择 ' + r.material}
                    key={r.id}
                    type="checkbox"
                    checked={chosen.has(r.id)}
                    onChange={(e) => {
                      const set = new Set(chosen);
                      if (e.target.checked) set.add(r.id);
                      else set.delete(r.id);
                      select(set);
                    }}
                  />,
                  r.ref,
                  r.entry,
                  r.material,
                  r.qty,
                  r.unit,
                  r.due,
                ]}
              />
              <div className="wo-row">
                <button
                  className="wo-btn"
                  onClick={() => select(new Set(incoming.map((r) => r.id)))}
                >
                  全选原单明细
                </button>
                <button
                  className="wo-btn primary"
                  disabled={!chosen.size}
                  onClick={() =>
                    job.run('添加', () => {
                      append(
                        incoming.filter((v) => chosen.has(v.id)),
                        '移交原单',
                      );
                      received([]);
                    })
                  }
                >
                  添加所选 {chosen.size} 行
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
export default function Prepare({ c }: { c: Center }) {
  const { d, w, show, job } = c;
  const [name, kind, form, description] = scenarios[d.scenario];
  const choose = (scene: Scenario) => {
    if (scene === d.scenario) return;
    void job.run('切换', async () => {
      if (d.rows.length) {
        if (
          !(await c.ask.confirm(
            '会保留明细并重新校验目标字段。原有草稿可先保存版本，也可以通过“新建草稿”分别处理。',
            '切换为' + scenarios[scene][0] + '？',
            '切换',
          ))
        )
          return;
      }
      c.edit(replaceScene(d, scene), '切换业务场景');
    });
  };
  return (
    <div className="oc-layout">
      <div className="oc-stack">
        <Card
          title="准备下单需求"
          action={
            <button className="wo-btn sm" onClick={c.template}>
              <FileDown size={14} />
              下载模板与示例
            </button>
          }
        >
          <div className="oc-stack">
            <div className="oc-pair">
              <ScenarioSelect value={d.scenario} change={choose} />
              <label className="wo-label">
                草稿名称
                <input
                  className="wo-field"
                  maxLength={180}
                  value={d.title}
                  onChange={(e) =>
                    c.edit({ title: e.target.value }, '编辑名称')
                  }
                />
              </label>
            </div>
            <div className="oc-hint">
              <span>
                {name} · {form}
              </span>
              <p>
                {description}。
                {kind
                  ? '确认前只保存本机草稿。'
                  : '仅供审核和导出申请，不写入金蝶。'}
              </p>
            </div>
            <Inputs key={d.scenario} c={c} />
            {!!d.rows.length && (
              <div className="wo-row spread">
                <span>
                  当前草稿已有 {d.rows.length} 行，添加明细会继续追加。
                </span>
                <button className="wo-btn primary" onClick={() => c.jumpTo(1)}>
                  继续编辑 <ArrowRight size={14} />
                </button>
              </div>
            )}
          </div>
        </Card>
        <Card
          title="快捷导入"
          sub="保留原有单据模板与首表预检流程。需要编辑或选择多个工作表时，使用上方导入入口。"
        >
          <div className="wo-row">
            {Object.entries(orderLabels).map(([k, v]) => (
              <Link key={k} className="wo-btn" to={'/orders?kind=' + k}>
                {v.title}
                <ArrowRight size={14} />
              </Link>
            ))}
          </div>
        </Card>
      </div>
      <div className="oc-stack">
        <Card title="从已有需求开始">
          <div className="oc-quick">
            {(
              [
                ['smart', '智能补货', '从库存试算选取采购建议', PackagePlus],
                [
                  'demand',
                  '需求池',
                  w.demand.filter((v) => !v.closed).length + ' 条需求可核对',
                  ListPlus,
                ],
                [
                  'history',
                  '历史复购',
                  '复制已核实明细，更新交期',
                  FolderClock,
                ],
                [
                  'lists',
                  '常用清单',
                  w.lists.length + ' 份可复用清单',
                  ClipboardPaste,
                ],
              ] as const
            ).map(([k, label, sub, Icon]) => (
              <button key={k} onClick={() => show(k)}>
                <Icon size={17} />
                <span>
                  <strong>{label}</strong>
                  <small>{sub}</small>
                </span>
                <ArrowRight size={14} />
              </button>
            ))}
          </div>
        </Card>
        <Card
          title="最近草稿"
          action={
            <button className="wo-btn sm" onClick={() => show('drafts')}>
              查看全部
            </button>
          }
        >
          <div className="oc-quick">
            {w.drafts
              .filter((v) => !v.archived)
              .sort((a, b) => b.draft.updated.localeCompare(a.draft.updated))
              .slice(0, 3)
              .map(({ draft: v }) => (
                <button
                  key={v.id}
                  onClick={() =>
                    job.run('草稿', () =>
                      c.open(v.id === d.id ? d : v, 1, true),
                    )
                  }
                >
                  <span>
                    <strong>{v.title}</strong>
                    <small>
                      {v.rows.length} 行 ·{' '}
                      {new Date(v.updated).toLocaleString()}
                    </small>
                  </span>
                  <ArrowRight size={14} />
                </button>
              ))}
            {!w.drafts.some((v) => !v.archived) && (
              <p className="wo-sub">
                录入后会自动保存。使用「保存版本」可以比较前后差异。
              </p>
            )}
          </div>
        </Card>
        <button
          className="wo-btn"
          onClick={() => job.run('新建', () => c.open(draft('request'), 0))}
        >
          新建通用采购申请 <ArrowRight size={14} />
        </button>
      </div>
    </div>
  );
}
