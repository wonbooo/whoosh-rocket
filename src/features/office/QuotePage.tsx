import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAction } from './useAction';
import { Card, Page, Notice, Table } from './Common';
import { UploadBooks } from './ExcelTools';
import { saveSheets } from './files';
import {
  latestQuote,
  quoteColumns,
  quoteExamples,
  quoteFile,
  parseQuotes,
  plans,
  quoteKey,
  type Quote,
} from './quotes';
import { supplierScores } from './supplierMetrics';
import { readData } from '../insights/read';
import { fmt, group, type Line } from '../insights/lines';
import { offerQuote } from '../orders/quoteDraft';
import { type OrderKind, orderLabels } from '../orders/types';
import { useBusinessDay } from '@/lib/useBusinessDay';
import { move } from '../insights/dates';
import { useDecision } from '@/components/shared/useDecision';
import { useKingdeeStore } from '@/store/useKingdeeStore';
export default function QuotePage() {
  const nav = useNavigate(),
    today = useBusinessDay(),
    decision = useDecision();
  const [rows, set] = useState<Quote[]>([]),
    [selected, choose] = useState<Record<string, string>>({});
  const [history, load] = useState<Line[]>([]),
    [scores, rank] = useState<Awaited<ReturnType<typeof supplierScores>>>();
  const [kind, pick] = useState<OrderKind>('packaging'),
    [info, update] = useState({
      buyer: '',
      warehouse: '',
      owner: '',
      keeper: '',
      date: move(today, 7),
    });
  const { busy, run, error } = useAction(),
    online = useKingdeeStore((s) => !!s.sessionId);
  const groups = useMemo(() => plans(rows), [rows]);
  const list = useMemo(() => groups.flatMap((g) => g.quotes), [groups]);
  const picked = list.filter((q) => selected[quoteKey(q)] === q.id);
  const totals = (items: Quote[]) =>
    [...group(items, (q) => q.currency)]
      .map(
        ([c, g]) =>
          fmt(
            g.reduce((n, q) => n + q.total, 0),
            2,
          ) +
          ' ' +
          c,
      )
      .join(' / ') || '—';
  const ctl = useRef<AbortController | undefined>(undefined);
  useEffect(() => () => ctl.current?.abort(), []);
  const comparisons = useMemo(() => {
    const byCode = group(history, (r) => r.item ?? '');
    return new Map(
      rows.map((r) => [r.id, latestQuote(r, byCode.get(r.code) ?? [])]),
    );
  }, [rows, history]);
  const ordered = useMemo(
    () => new Map(groups.map((g) => [g.id, g.quotes])),
    [groups],
  );
  const cells = (r: Quote) => {
    const quotes = ordered.get(quoteKey(r))!,
      past = comparisons.get(r.id),
      score = scores?.byCode.get(r.vendor);
    const band =
      quotes.length === 1
        ? '仅一家'
        : quotes[0].total === quotes.at(-1)!.total
          ? '同价'
          : quotes[0].total === r.total
            ? '最低'
            : quotes.at(-1)!.total === r.total
              ? '最高'
              : '';
    const rate = (s?: number | null) =>
      s == null ? '—' : fmt(s * 100, 1) + '%';
    return [
      r.code,
      r.name,
      r.spec,
      r.unit,
      r.requested,
      r.vendor,
      r.company,
      r.currency,
      r.price,
      r.minimum,
      r.qty,
      r.shipping,
      r.days,
      r.total,
      band,
      past?.price,
      past?.day,
      past ? fmt((r.price / past.price - 1) * 100, 2) + '%' : '—',
      rate(score?.timeliness),
      rate(score?.quality),
      score?.rating ?? '—',
      r.source,
    ];
  };
  const headers = [
    '物料编码',
    '物料名称',
    '规格',
    '单位',
    '需求量',
    '供应商',
    '名称',
    '币别',
    '含税价',
    '起订量',
    '计价数量',
    '运费',
    '交期（天）',
    '含运总额',
    '同组比较',
    '最近成交价',
    '成交日',
    '较成交价',
    '履约率',
    '合格率',
    '参考评级',
    '来源',
  ];
  async function handoff() {
    const file = quoteFile(picked, kind, info);
    if (
      !(await decision.confirm(
        '将 ' +
          picked.length +
          ' 项选定物料带到“' +
          orderLabels[kind].title +
          '”。按照需求量和起订量的较大者准备数量。请在预检中复核单位。报价及运费仅作参考，不会自动创建、提交或审核单据。',
        '移交预检',
        '继续',
      ))
    )
      return;
    const id = offerQuote(file, kind);
    nav('/orders?kind=' + kind + '&quote=' + id);
  }
  return (
    <Page
      title="询价比价"
      sub="按相同物料、规格、单位、采购数量与币别比较含税落地成本。不同口径单列。"
      action={
        <button
          className="wo-btn"
          onClick={() =>
            run('模板', () =>
              saveSheets('多供应商报价模板', [
                { name: '报价', rows: [quoteColumns] },
                { name: '填写示例', rows: [quoteColumns, ...quoteExamples] },
              ]),
            )
          }
        >
          下载报价模板
        </button>
      }
    >
      {decision.dialog}
      <Card
        title="供应商报价"
        sub="含税单价和未税单价二选一。未税时税率填 13 表示 13%。运费按每条报价的含税运费计入一次，空白按零计。"
      >
        <div className="wo-row">
          <UploadBooks
            title="导入报价工作簿"
            accept={(g) => {
              const r = parseQuotes(g);
              set(r);
              choose({});
            }}
          />
          <button
            className="wo-btn"
            onClick={() =>
              run('试读', () => {
                set(
                  parseQuotes([
                    {
                      title: '示例',
                      headers: quoteColumns,
                      rows: quoteExamples,
                    },
                  ]),
                );
                choose({});
              })
            }
          >
            查看虚构示例
          </button>
          {online && !!rows.length && (
            <>
              <button
                className="wo-btn"
                disabled={!!busy}
                onClick={() =>
                  run(
                    '查历史',
                    async () => {
                      const c = new AbortController();
                      ctl.current = c;
                      load(
                        (
                          await readData(
                            { id: 'prices', scope: 'current' },
                            c.signal,
                          )
                        ).rows,
                      );
                    },
                    '已核对近半年同品历史价格',
                  )
                }
              >
                核对历史价
              </button>
              <button
                className="wo-btn"
                disabled={!!busy}
                onClick={() =>
                  run(
                    '查评价',
                    async () => {
                      const c = new AbortController();
                      ctl.current = c;
                      rank(await supplierScores(c.signal));
                    },
                    '已核对登录采购组织的参考评级',
                  )
                }
              >
                读取履约与质量
              </button>
            </>
          )}
          {busy && <span className="wo-sub">{busy}…</span>}
        </div>
        <Notice>{error}</Notice>
        {scores?.notices.map((n) => (
          <Notice key={n} tone="info">
            {n}
          </Notice>
        ))}
      </Card>
      {!!rows.length && (
        <>
          {rows.some((r) => r.source === '示例') && (
            <Notice tone="info">当前展示虚构报价，不能移交预检。</Notice>
          )}
          <div className="wo-kpis">
            {[
              ['报价', rows.length + ' 条'],
              ['可比组', groups.length + ' 组'],
              ['已选方案', totals(picked)],
              ['各组最低合计', totals(groups.map((g) => g.quotes[0]))],
            ].map(([n, v]) => (
              <div key={n} className="wo-kpi">
                <p className="wo-sub">{n}</p>
                <strong>{v}</strong>
              </div>
            ))}
          </div>
          <Card
            title="选择采购方案"
            sub="同组单选，可取消。总额按含税单价 × 计价数量 + 运费计算。历史价为最近采购日的同品加权含税价，不含本次报价运费。"
            action={
              <div className="wo-row">
                <button
                  className="wo-btn"
                  onClick={() =>
                    choose(
                      Object.fromEntries(
                        groups.map((g) => [g.id, g.quotes[0].id]),
                      ),
                    )
                  }
                >
                  选各组最低
                </button>
                <button
                  className="wo-btn"
                  onClick={() =>
                    run('导出', () =>
                      saveSheets('询价对比', [
                        {
                          name: '全部报价',
                          rows: [headers, ...list.map(cells)],
                        },
                        {
                          name: '已选方案',
                          rows: [headers, ...picked.map(cells)],
                        },
                      ]),
                    )
                  }
                >
                  导出比价结果
                </button>
              </div>
            }
          >
            <Table
              items={list}
              columns={[
                '选择',
                '含运总额',
                '对比',
                ...headers.filter((_, i) => ![13, 14].includes(i)),
              ]}
              render={(r) => {
                const k = quoteKey(r),
                  arr = cells(r);
                return [
                  <input
                    type="checkbox"
                    aria-label={'选择 ' + r.code + ' ' + r.vendor}
                    checked={selected[k] === r.id}
                    onChange={() =>
                      choose({
                        ...selected,
                        [k]: selected[k] === r.id ? '' : r.id,
                      })
                    }
                  />,
                  <b>
                    {fmt(r.total, 2)} {r.currency}
                  </b>,
                  <span
                    className={
                      arr[14] === '最低'
                        ? 'wo-badge'
                        : arr[14] === '最高'
                          ? 'wo-warn'
                          : ''
                    }
                  >
                    {arr[14]}
                  </span>,
                  ...arr
                    .filter((_, i) => ![13, 14].includes(i))
                    .map((v) => (typeof v === 'number' ? fmt(v, 5) : v)),
                ];
              }}
            />
          </Card>
          {!!picked.length && (
            <Card
              title={'已选 ' + picked.length + ' 项 · 转入下单预检'}
              sub="每个物料编码仅能选一组。这里只带入现有下单模板支持的字段，不写入报价、运费或改变金蝶的计价规则。"
            >
              <div className="wo-filter">
                <label className="wo-label">
                  下单类型
                  <select
                    className="wo-field"
                    value={kind}
                    onChange={(e) => pick(e.target.value as OrderKind)}
                  >
                    {(Object.keys(orderLabels) as OrderKind[]).map((k) => (
                      <option key={k} value={k}>
                        {orderLabels[k].title}
                      </option>
                    ))}
                  </select>
                </label>
                {(
                  [
                    ['buyer', '采购员'],
                    ['warehouse', '仓库'],
                    ['owner', '货主'],
                    ['keeper', '保管者'],
                    ['date', '到货 / 完工日期'],
                  ] as const
                )
                  .filter(
                    ([k]) =>
                      kind === 'packaging' || !['owner', 'keeper'].includes(k),
                  )
                  .map(([k, n]) => (
                    <label key={k} className="wo-label">
                      {n}
                      <input
                        className="wo-field"
                        type={k === 'date' ? 'date' : 'text'}
                        value={info[k]}
                        onChange={(e) =>
                          update({ ...info, [k]: e.target.value.trim() })
                        }
                      />
                    </label>
                  ))}
                <button
                  className="wo-btn primary"
                  disabled={!!busy || rows.some((r) => r.source === '示例')}
                  onClick={() => run('移交', handoff)}
                >
                  转入预检
                </button>
              </div>
              <Notice>{error}</Notice>
            </Card>
          )}
        </>
      )}
    </Page>
  );
}
