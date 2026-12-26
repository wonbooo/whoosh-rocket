import { useMemo, useState } from 'react';
import { Upload, FileSpreadsheet, X } from 'lucide-react';
import { useAction } from './useAction';
import { Card, Page, GridPreview, Notice } from './Common';
import { copyText, saveSheets, textFile, type Sheet } from './files';
import {
  readBooks,
  renameGrid,
  mergeGrids,
  splitGrid,
  reconcile,
  transformText,
  type Grid,
  type Pair,
} from './workbooks';
import { usePendingWork } from '@/lib/usePendingWork';
export function UploadBooks({
  accept,
  number = 0,
  title = '选择 Excel',
  multiple = true,
}: {
  accept: (items: Grid[]) => void;
  number?: number;
  title?: string;
  multiple?: boolean;
}) {
  const { run, busy, error } = useAction();
  return (
    <div>
      <label className="wo-btn primary">
        <Upload size={15} />
        {busy || title}
        <input
          className="sr-only"
          disabled={!!busy}
          type="file"
          multiple={multiple}
          accept=".xls,.xlsx"
          onChange={(e) => {
            const files = Array.from(e.target.files ?? []);
            e.target.value = '';
            if (files.length)
              void run('读取中…', async () => {
                if (number && files.length !== number)
                  throw new Error('请选择 ' + number + ' 份表格');
                accept(await readBooks(files));
              });
          }}
        />
      </label>
      <Notice>{error}</Notice>
    </div>
  );
}
export function ColumnSelect({
  columns,
  label,
  value,
  change,
  empty,
}: {
  columns: string[];
  label: string;
  value: string;
  change: (p: string) => void;
  empty?: string;
}) {
  return (
    <label className="wo-label">
      {label}
      <select
        className="wo-field"
        value={value}
        onChange={(e) => change(e.target.value)}
      >
        {empty != null && <option value="">{empty}</option>}
        {columns.map((c) => (
          <option key={c} value={c}>
            {c}
          </option>
        ))}
      </select>
    </label>
  );
}
function Merge() {
  const [books, load] = useState<Grid[]>([]),
    [names, map] = useState<string[][]>([]),
    [split, setSplit] = useState(''),
    [source, toggle] = useState(true),
    [keys, set] = useState<string[]>([]);
  const [output, show] = useState<Sheet[]>(),
    { run, error, busy } = useAction();
  const columns = Array.from(
    new Set(
      names
        .flat()
        .map((n) => n.trim())
        .filter(Boolean),
    ),
  );
  function prepare() {
    const merged = mergeGrids(
      books.map((g, i) => renameGrid(g, names[i])),
      keys,
      source,
    );
    if (split && !merged.headers.includes(split))
      throw new Error('请重新选择拆分字段');
    return splitGrid(merged, split);
  }
  usePendingWork(
    '表格字段映射',
    books.some((g, i) => g.headers.some((v, j) => v !== names[i][j])),
  );
  return (
    <Page
      title="Excel 合并与拆分"
      sub="仅处理首张工作表，按表头名称对齐列。合并结果为值，原文件和公式不会被更改。"
      action={
        <UploadBooks
          title="载入一个或多个文件"
          accept={(files) => {
            load(files);
            map(files.map((g) => g.headers));
            show(undefined);
            set([]);
            setSplit('');
          }}
        />
      }
    >
      {books.length ? (
        <>
          <Card
            title="字段映射"
            sub="把不同表格中含义相同的字段改为同一个名称。"
          >
            {books.map((g, i) => (
              <details key={i} className="wo-hr">
                <summary>
                  {g.title} · {g.rows.length} 行
                </summary>
                <div className="wo-filter mt-3">
                  {g.headers.map((h, j) => (
                    <label className="wo-label" key={j}>
                      {h}
                      <input
                        className="wo-field"
                        value={names[i][j]}
                        onChange={(e) => {
                          const arr = names.map((row) => row.slice());
                          arr[i][j] = e.target.value;
                          map(arr);
                          show(undefined);
                          set([]);
                          setSplit('');
                        }}
                      />
                    </label>
                  ))}
                </div>
                <div className="mt-3">
                  <GridPreview data={[g.headers, ...g.rows.slice(0, 5)]} />
                </div>
              </details>
            ))}
          </Card>
          <Card title="生成规则">
            <p className="wo-sub">
              可勾选多个去重字段。相同键保留第一条，键缺失的行全部保留。默认不去重。
            </p>
            <div className="wo-row my-3">
              {columns.map((c) => (
                <label className="wo-btn sm" key={c}>
                  <input
                    type="checkbox"
                    checked={keys.includes(c)}
                    onChange={() => {
                      set(
                        keys.includes(c)
                          ? keys.filter((k) => k !== c)
                          : [...keys, c],
                      );
                      show(undefined);
                    }}
                  />
                  {c}
                </label>
              ))}
            </div>
            <div className="wo-filter">
              <ColumnSelect
                label="按列拆分为多个工作表"
                value={split}
                empty="不拆分"
                change={(v) => {
                  setSplit(v);
                  show(undefined);
                }}
                columns={columns}
              />
              <label className="wo-btn">
                <input
                  type="checkbox"
                  checked={source}
                  onChange={(e) => {
                    toggle(e.target.checked);
                    show(undefined);
                  }}
                />
                保留来源文件名
              </label>
              <button
                className="wo-btn primary"
                disabled={!!busy}
                onClick={() => run('预览', () => show(prepare()))}
              >
                生成预览
              </button>
              {output && (
                <button
                  className="wo-btn"
                  disabled={!!busy}
                  onClick={() =>
                    run('导出', () => saveSheets('合并与拆分', output))
                  }
                >
                  下载全部工作表
                </button>
              )}
            </div>
            <Notice>{error}</Notice>
          </Card>
          {output && (
            <Card
              title={
                output.length +
                ' 个工作表 · ' +
                output.reduce((n, s) => n + s.rows.length - 1, 0) +
                ' 行'
              }
            >
              {output.map((s, i) => (
                <details key={s.name} open={i === 0} className="wo-hr">
                  <summary>
                    {s.name} · {s.rows.length - 1} 行
                  </summary>
                  <GridPreview data={s.rows} />
                </details>
              ))}
            </Card>
          )}
        </>
      ) : (
        <Card title="将多份采购明细汇总到一张表，或按供应商拆分">
          <p className="wo-sub">
            每份文件首行需有唯一表头，支持 .xls 和
            .xlsx。先预览结果，再导出到新工作簿。
          </p>
        </Card>
      )}
    </Page>
  );
}
const pairLabels: Record<Pair['type'], string> = {
  key: '匹配键',
  sum: '数值求和',
  text: '文本核对',
};
function Reconcile() {
  const [a, left] = useState<Grid>(),
    [b, right] = useState<Grid>(),
    [pairs, map] = useState<Pair[]>([]),
    [tol, tolerance] = useState('0');
  const [result, show] = useState<ReturnType<typeof reconcile>>(),
    [differences, filter] = useState(true);
  const { run, error, busy } = useAction();
  function choose(A?: Grid, B?: Grid) {
    left(A);
    right(B);
    show(undefined);
    const names = A?.headers.filter((c) => B?.headers.includes(c)) ?? [];
    const identity = names.find((c) => /单号|编码|编号/.test(c)) ?? names[0];
    map(
      names
        .filter((c) => c === identity || /数量|金额/.test(c))
        .map((c) => ({
          left: c,
          right: c,
          type: c === identity ? 'key' : 'sum',
        })),
    );
  }
  function edit(i: number, v: Partial<Pair>) {
    map(pairs.map((p, n) => (n === i ? { ...p, ...v } : p)));
    show(undefined);
  }
  const changed = result?.rows.filter((r) => r[0] !== '一致') ?? [];
  return (
    <Page
      title="Excel 对账助手"
      sub="选择左右表，按一个或多个键对齐，数值按键求和，文本按排序后的完整列表比较。"
    >
      <div className="wo-pair">
        {[a, b].map((g, i) => (
          <Card
            key={i}
            title={(i ? '右表' : '左表') + (g ? ' · ' + g.title : '')}
            sub={g ? g.rows.length + ' 行' : '首行放置表头'}
            action={
              <UploadBooks
                number={1}
                multiple={false}
                title={i ? '选择右表' : '选择左表'}
                accept={([x]) => (i ? choose(a, x) : choose(x, b))}
              />
            }
          >
            {g && <GridPreview data={[g.headers, ...g.rows.slice(0, 3)]} />}
          </Card>
        ))}
      </div>
      {a && b && (
        <Card
          title="对账字段"
          sub="请先确认单位与币别可比，必要时将单位、币别和组织一起选为匹配键。"
        >
          {pairs.map((p, i) => (
            <div className="wo-filter mb-3" key={i}>
              <ColumnSelect
                label="左表列"
                value={p.left}
                columns={a.headers}
                change={(left) => edit(i, { left })}
              />
              <ColumnSelect
                label="右表列"
                value={p.right}
                columns={b.headers}
                change={(right) => edit(i, { right })}
              />
              <label className="wo-label">
                对比方式
                <select
                  className="wo-field"
                  value={p.type}
                  onChange={(e) =>
                    edit(i, { type: e.target.value as Pair['type'] })
                  }
                >
                  {Object.entries(pairLabels).map(([type, label]) => (
                    <option key={type} value={type}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <button
                className="wo-btn"
                aria-label="移除字段"
                onClick={() => {
                  map(pairs.filter((_, j) => i !== j));
                  show(undefined);
                }}
              >
                <X size={13} />
              </button>
            </div>
          ))}
          <div className="wo-filter">
            <button
              className="wo-btn"
              onClick={() => {
                map([
                  ...pairs,
                  {
                    left:
                      a.headers.find((h) => !pairs.some((p) => p.left === h)) ??
                      a.headers[0],
                    right:
                      b.headers.find(
                        (h) => !pairs.some((p) => p.right === h),
                      ) ?? b.headers[0],
                    type: pairs.length ? 'sum' : 'key',
                  },
                ]);
                show(undefined);
              }}
            >
              增加字段
            </button>
            <label className="wo-label">
              数值绝对容差
              <input
                className="wo-field"
                type="number"
                min="0"
                step="any"
                value={tol}
                onChange={(e) => {
                  tolerance(e.target.value);
                  show(undefined);
                }}
              />
            </label>
            <button
              className="wo-btn primary"
              disabled={!!busy}
              onClick={() =>
                run('对账', () => show(reconcile(a, b, pairs, Number(tol))))
              }
            >
              开始对账
            </button>
          </div>
          <Notice>{error}</Notice>
        </Card>
      )}
      {result && (
        <Card
          title={
            '共 ' + result.rows.length + ' 组 · 差异 ' + changed.length + ' 组'
          }
          action={
            <div className="wo-row">
              <label className="wo-btn">
                <input
                  type="checkbox"
                  checked={differences}
                  onChange={() => filter(!differences)}
                />
                仅看差异
              </label>
              <button
                className="wo-btn"
                onClick={() =>
                  run('导出', () =>
                    saveSheets('对账结果', [
                      { name: '差异', rows: [result.headers, ...changed] },
                      { name: '全部', rows: [result.headers, ...result.rows] },
                      {
                        name: '字段口径',
                        headerRow: 4,
                        rows: [
                          ['左表', a?.title],
                          ['右表', b?.title],
                          ['容差', tol],
                          ['左表字段', '右表字段', '对比方式'],
                          ...pairs.map((p) => [
                            p.left,
                            p.right,
                            pairLabels[p.type],
                          ]),
                        ],
                      },
                    ]),
                  )
                }
              >
                <FileSpreadsheet size={15} />
                导出
              </button>
            </div>
          }
        >
          <GridPreview
            data={[result.headers, ...(differences ? changed : result.rows)]}
          />
        </Card>
      )}
    </Page>
  );
}
function TextTools() {
  const [raw, input] = useState(''),
    [delimiter, sep] = useState('\\n'),
    [options, set] = useState([true, true, false, false, false]);
  const out = useMemo(
    () =>
      transformText(
        raw,
        delimiter.replaceAll('\\n', '\n').replaceAll('\\t', '\t'),
        options[0],
        options[1],
        options[2],
        options[3],
        options[4] ? 'line' : 'delimiter',
      ),
    [raw, delimiter, options],
  );
  const { run, error } = useAction();
  return (
    <Page
      title="文本处理"
      sub="物料编码、供应商编号和单号批量清洗，保留前导零。"
    >
      <Card>
        <div className="wo-row">
          {['去首尾空格', '去重', '转大写', '自然排序', '仅按行拆分'].map(
            (n, i) => (
              <label key={i} className="wo-btn">
                <input
                  type="checkbox"
                  checked={options[i]}
                  onChange={() =>
                    set(options.map((v, j) => (i === j ? !v : v)))
                  }
                />
                {n}
              </label>
            ),
          )}
          <label className="wo-label">
            输出分隔符
            <input
              className="wo-field"
              placeholder="支持换行或制表符"
              maxLength={50}
              value={delimiter}
              onChange={(e) => sep(e.target.value)}
            />
          </label>
          <button className="wo-btn sm" onClick={() => sep('\\n')}>
            换行
          </button>
          <button className="wo-btn sm" onClick={() => sep(',')}>
            逗号
          </button>
        </div>
      </Card>
      <div className="wo-pair">
        <Card title="原文">
          <textarea
            className="wo-field font-mono"
            rows={16}
            maxLength={1000000}
            placeholder="粘贴以空格、换行、逗号、分号或竖线分开的编码"
            value={raw}
            onChange={(e) => input(e.target.value)}
          />
        </Card>
        <Card
          title={out.count + ' 项'}
          action={
            <div className="wo-row">
              <button
                className="wo-btn"
                onClick={() => run('复制', () => copyText(out.text), '已复制')}
              >
                复制
              </button>
              <button
                className="wo-btn"
                onClick={() => textFile('整理结果.txt', out.text)}
              >
                下载 TXT
              </button>
            </div>
          }
        >
          <textarea
            aria-label="整理结果"
            className="wo-field font-mono"
            readOnly
            rows={16}
            value={out.text}
          />
          <Notice>{error}</Notice>
        </Card>
      </div>
    </Page>
  );
}
export default function ExcelTools({ tool }: { tool: string }) {
  return tool === 'reconcile' ? (
    <Reconcile />
  ) : tool === 'excel' ? (
    <Merge />
  ) : (
    <TextTools />
  );
}
