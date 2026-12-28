import { useMemo, useState } from 'react';
import { Card, Table, Notice } from '../office/Common';
import { Pick, Field } from '../management/Kit';
import { sum } from './planning';
import {
  activeBids,
  allocate,
  assignedRows,
  customize,
  strategies,
  type Strategy,
} from './allocation';
import type { Desk } from './context';
import type { Row } from '../procurement/model';
import { skuKey } from './catalog';
import { journal } from './records';
export default function Distribute({
  c,
  source,
  inquiry = '',
  exclude = '',
}: {
  c: Desk;
  source: Row;
  inquiry?: string;
  exclude?: string;
}) {
  const [strategy, set] = useState<Strategy>('综合'),
    [share, cap] = useState(100),
    [custom, adjust] = useState<Record<string, number>>(),
    [skip, omit] = useState<string[]>([]);
  const { material: item, unit, spec, currency, due } = source,
    target = Number(source.qty);
  const list = useMemo(
    () =>
      activeBids(c.book, c.day).filter(
        (b) =>
          b.supplier !== exclude &&
          skuKey(b) === skuKey({ item, unit, spec }) &&
          currency === b.currency &&
          (!inquiry || inquiry === b.enquiry),
      ),
    [c.book, c.day, item, unit, spec, currency, inquiry, exclude],
  );
  const bids = useMemo(
    () => list.filter((v) => !skip.includes(v.supplier)),
    [list, skip],
  );
  const plan = useMemo(
    () =>
      share > 0 && share <= 100 && target > 0
        ? allocate(bids, target, c.day, due, strategy, share)
        : undefined,
    [bids, c.day, target, due, share, strategy],
  );
  const values =
    custom ??
    Object.fromEntries(plan?.parts.map((v) => [v.bid.id, v.qty]) ?? []);
  const assigned = sum(bids, (b) => values[b.id] || 0);
  const amount = sum(bids, (b) =>
    values[b.id]
      ? Math.round((values[b.id] * b.price + b.freight) * 100) / 100
      : 0,
  );
  const verify = () => customize(bids, values, target, c.day, due, share);
  const label =
    (inquiry || item) +
    ' · ' +
    strategy +
    ' · ' +
    (custom ? '手调' : '推荐') +
    '分配';
  if (!list.length)
    return (
      <Notice tone="info">
        缺少同规格、单位、币别的有效核准报价。可在询价页新增或导入，合同报价须填写余额。
      </Notice>
    );
  return (
    <Card
      title={'分单试算 · ' + item + ' / ' + target + ' ' + unit}
      sub="同一供应商只取一个有效阶梯，先满足数量，再按策略比较。合格率或准时率缺失时按保守值评分。"
    >
      <div className="wo-row">
        <Pick
          name="分配策略"
          value={strategy}
          items={strategies}
          change={(v) => {
            set(v);
            adjust(undefined);
          }}
        />
        <Field
          name="单家最高份额 %"
          type="number"
          min={1}
          max={100}
          value={share}
          change={(v) => {
            cap(Number(v));
            adjust(undefined);
          }}
        />
        <button
          className="wo-btn sm"
          onClick={() => {
            adjust(undefined);
            omit([]);
          }}
        >
          重新分配
        </button>
      </div>
      {!plan && <Notice>请核对需求量与单家上限。</Notice>}
      {plan?.coarse && (
        <Notice tone="info">
          大批量采用抽样搜索可行组合，结果供比较，可能存在更优组合。
        </Notice>
      )}
      <Table
        items={list}
        columns={[
          '参与',
          '供应商',
          '轮次',
          '价阶',
          '包装',
          '含税价',
          '运费',
          '合同余量',
          '合格率 %',
          '准时率 %',
          '建议与理由',
          '实际分配',
        ]}
        render={(b) => {
          const rec = plan?.parts.find((p) => p.bid.id === b.id);
          return [
            <input
              type="checkbox"
              aria-label={'参与 ' + b.supplier}
              checked={!skip.includes(b.supplier)}
              onChange={(e) => {
                omit(
                  e.target.checked
                    ? skip.filter((v) => v !== b.supplier)
                    : [...skip, b.supplier],
                );
                adjust(undefined);
              }}
            />,
            b.supplier,
            b.round,
            b.min + ' – ' + b.max,
            b.pack,
            b.price,
            b.freight,
            b.balance,
            b.quality,
            b.reliable,
            rec ? rec.qty + ' · ' + rec.eta + ' · ' + rec.reason : '未分配',
            <input
              style={{ width: 100 }}
              className="wo-field"
              aria-label={b.supplier + ' 分配量'}
              disabled={skip.includes(b.supplier)}
              type="number"
              min={0}
              value={values[b.id] || 0}
              onChange={(e) =>
                adjust({ ...values, [b.id]: Number(e.target.value) })
              }
            />,
          ];
        }}
      />
      <div className="wo-row">
        <strong>
          已分配 {assigned} / {target} · 含运 {amount} {currency}
        </strong>
        {assigned !== target && (
          <span>
            {assigned < target ? '未分配 ' : '超分配 '}
            {Math.abs(assigned - target)}
          </span>
        )}
        <button
          className="wo-btn"
          onClick={() =>
            c.job.run(
              '保存分配',
              async () => {
                const parts = verify();
                const result = parts
                  .map((p) =>
                    [
                      p.bid.enquiry,
                      p.bid.round,
                      p.bid.supplier,
                      p.qty,
                      p.bid.price,
                      p.amount,
                      p.eta,
                    ].join(' / '),
                  )
                  .join('\n');
                await c.save((b) => {
                  journal(
                    b,
                    c.actor,
                    '分配方案',
                    inquiry || item,
                    label,
                    result,
                    '待复核',
                    { amount, currency },
                  );
                }, label);
              },
              '已保存分配方案',
            )
          }
        >
          校验并保存
        </button>
        <button
          className="wo-btn"
          disabled={!assigned}
          onClick={() =>
            c.output(label, [
              {
                name: '供应商分配',
                rows: [
                  [
                    '物料编码',
                    '供应商',
                    '需求量',
                    '分配数量',
                    '含税单价',
                    '币别',
                    '运费',
                    '预计交期',
                    '策略',
                  ],
                  ...bids
                    .filter((b) => values[b.id] > 0)
                    .map((b) => [
                      item,
                      b.supplier,
                      target,
                      values[b.id],
                      b.price,
                      b.currency,
                      b.freight,
                      plan?.parts.find((p) => p.bid.id === b.id)?.eta,
                      strategy,
                    ]),
                ],
              },
            ])
          }
        >
          导出分配
        </button>
        <button
          className="wo-btn primary"
          disabled={!plan || assigned !== target || c.demo}
          onClick={() => {
            try {
              const parts = verify();
              void c.handoff(
                parts.length > 1 ? 'allocation' : 'purchase',
                assignedRows(source, parts, c.day),
                label,
              );
            } catch (e) {
              c.job.setError((e as Error).message);
            }
          }}
        >
          转采购草稿
        </button>
      </div>
    </Card>
  );
}
