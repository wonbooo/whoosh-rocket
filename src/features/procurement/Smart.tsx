import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { businessDay } from '@/lib/businessDate';
import { Card, Notice, Table } from '../office/Common';
import { useOffice } from '../office/book';
import { supplierScores } from '../office/supplierMetrics';
import { summarizeVendors, alternatives } from '../management/vendors';
import type { Center } from './useCenter';
import { dayText, num, round, shift } from './model';
import { editRow } from './drafts';
import { lot, localCurrency } from './pricing';
const pct = (n?: number | null) => (n == null ? '待核' : round(n * 100) + '%');
export default function Smart({ c }: { c: Center }) {
  const day = businessDay(),
    rows = c.d.rows;
  const events = useOffice((s) => s.book.supplierEvents);
  const [id, pick] = useState('');
  const [score, store] = useState<Awaited<ReturnType<typeof supplierScores>>>();
  const profiles = useMemo(
    () =>
      summarizeVendors(
        (events ?? [])
          .filter((v) => !v.demo)
          .map((v) => ({
            ...v,
            currency: localCurrency(c.w.settings, v.currency),
          })),
        day,
        score?.byCode,
      ),
    [events, day, score, c.w.settings],
  );
  const r = rows.find((v) => v.id === id) ?? rows[0];
  const qty = r
    ? lot(num(r.qty) ?? 0, num(r.minimum) ?? 0, num(r.pack) ?? 0)
    : 0;
  const offers = r
    ? alternatives(
        profiles,
        r.material,
        r.spec,
        r.unit,
        localCurrency(c.w.settings, r.currency),
        qty,
        day,
        false,
      )
        .map((o) => {
          const quality = o.p.score?.quality,
            delivery = o.p.score?.timeliness ?? o.p.kept;
          const eta = o.v.lead ? shift(day, o.v.lead) : '';
          const risks = [
            o.eligible ? '' : o.conflict ? '同档多价' : '准入或资质待核',
            !eta ? '缺交期' : eta > dayText(r.due) ? '晚于目标交期' : '',
            quality == null
              ? '质量未核'
              : quality < 0.95
                ? '合格率低于 95%'
                : '',
            delivery == null
              ? '履约未核'
              : delivery < 0.8
                ? '履约率低于 80%'
                : '',
          ].filter(Boolean);
          return { ...o, quality, delivery, eta, risks };
        })
        .sort(
          (a, b) =>
            Number(b.eligible) - Number(a.eligible) ||
            a.risks.length - b.risks.length ||
            a.cost - b.cost ||
            (b.delivery ?? 0) - (a.delivery ?? 0) ||
            (b.quality ?? 0) - (a.quality ?? 0),
        )
    : [];
  return (
    <>
      <Card
        title="从库存缺口准备采购"
        sub="先按组织、货主、物料、仓库和单位核对库存，再把已核实的建议或逐日试算结果转为草稿。"
      >
        <div className="wo-row">
          <Link className="wo-btn primary" to="/work/replenishment">
            打开库存补货清单
          </Link>
          <Link className="wo-btn" to="/work/availability">
            核实可用库存
          </Link>
          <Link className="wo-btn" to="/work/vendors">
            供方档案与报价
          </Link>
          <Link className="wo-btn" to="/work/quotes">
            询价比价
          </Link>
        </div>
      </Card>
      <Card
        title="当前草稿 · 候选供方"
        sub="按已核准入、风险项数量、含运成本、交付与质量排序。不会自动替换供应商。仅使用相同物料、规格、单位、币别和适用档位的实际报价。"
        action={
          <button
            className="wo-btn"
            disabled={!c.online}
            onClick={() =>
              c.job.start('近六月表现', async (signal, update, guard) => {
                update('读取供应商履约与质量');
                const scores = await supplierScores(signal);
                guard();
                store(scores);
              })
            }
          >
            读取近六月表现
          </button>
        }
      >
        {!r ? (
          <p className="wo-sub">
            先从库存补货清单选择已核实的建议，或在快速下单添加物料。
          </p>
        ) : (
          <>
            <div className="wo-row mb-3">
              <select
                className="wo-field"
                value={r.id}
                aria-label="采购需求"
                onChange={(e) => pick(e.target.value)}
              >
                {rows.map((t, i) => (
                  <option value={t.id} key={t.id}>
                    {i + 1} · {t.material} / {t.warehouse} / {t.qty} {t.unit}
                  </option>
                ))}
              </select>
              起订和包装取整后 {qty} {r.unit} · {r.currency || '待补币别'} ·
              期望 {r.due}
              <button className="wo-btn" onClick={() => c.locate(r.id)}>
                编辑需求
              </button>
            </div>
            <Table
              items={offers}
              columns={[
                '供应商',
                '阶梯起点',
                '含运总额',
                '预计到货',
                '合格率',
                '履约',
                '风险',
                '操作',
              ]}
              render={(o) => [
                o.p.name + ' / ' + o.p.code,
                o.v.qty,
                o.cost,
                o.eta,
                pct(o.quality),
                pct(o.delivery),
                o.risks.join('、') || '未命中',
                <button
                  className="wo-btn"
                  disabled={!o.eligible}
                  onClick={() => {
                    const v = o.v;
                    const next = editRow(r, {
                      qty: String(qty),
                      supplier: v.vendor,
                      price: String(v.price),
                      priceSource: '报价',
                      basis: '含税',
                      tax: '',
                      from: v.date,
                      until: v.until,
                      freight: String(v.freight),
                      priceRef: v.ref,
                      lead: String(v.lead),
                      priceNote: '供方档案 · ' + v.ref,
                    });
                    c.edit(
                      {
                        rows: rows.map((x) =>
                          x.id === r.id
                            ? {
                                ...next,
                                offerId: 'vendor/' + v.id,
                                freightId: 'vendor/' + v.id,
                              }
                            : x,
                        ),
                      },
                      '选用候选供方',
                    );
                    c.locate(r.id, 'tax');
                  }}
                >
                  选用并核税
                </button>,
              ]}
            />
            <Notice tone="info">
              报价未注明税率时需核对后填写。预检会再次核验库存与采购在途，缺少依据时不会自动补货。
            </Notice>
          </>
        )}
      </Card>
    </>
  );
}
