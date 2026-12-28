import { useState } from 'react';
import { X } from 'lucide-react';
import { businessDay } from '@/lib/businessDate';
import { Card, Notice, Table } from '../office/Common';
import { useOffice } from '../office/book';
import {
  fields,
  options,
  num,
  round,
  isPriced,
  type Row,
  type Offer,
} from './model';
import type { Master, Profile } from './evidence';
import { convertUnit, editRow, type Patch } from './drafts';
import { fillProfile } from './sources';
import { directory } from './read';
import { pricingIndex, applyOffer, vendorOffers } from './pricing';
import { mutate } from './workspace';
import type { Center } from './useCenter';

const lookup: Master[] = [
  'material',
  'supplier',
  'buyer',
  'warehouse',
  'department',
  'unit',
  'owner',
  'keeper',
  'destination',
  'currency',
];
export default function Match({
  c,
  r,
  done,
}: {
  c: Center;
  r: Row;
  done: () => void;
}) {
  const { d, w, job, checked } = c;
  const [field, pick] = useState<Master>('material');
  const [type, select] = useState('组织');
  const [keyword, search] = useState(r.material || r.supplierItem || r.name);
  const [results, show] = useState<Profile[]>();
  const events = useOffice((s) => s.book.supplierEvents);
  const previous = c.history.batches.flatMap((v) =>
    v.items.filter((i) => i.verified).flatMap((i) => i.lines),
  );
  const prior = previous.find(
    (t) =>
      t.materialNumber === r.material &&
      (!t.unit || !r.unit || t.unit === r.unit) &&
      (!r.supplier || r.supplier === t.supplier),
  );
  const offers = [
    ...w.settings.offers,
    ...(checked?.live.offers ??
      vendorOffers(events ?? [], businessDay(), w.settings)),
  ];
  const { choices, refs: ref } = pricingIndex(
    w.settings,
    offers,
    checked?.live.history ?? [],
    businessDay(),
  )(r);
  const mapping = w.settings.mappings.filter(
    (m) => m.supplier === r.supplier && m.supplierItem === r.supplierItem,
  );
  const apply = (next: Row, label: string) =>
    c.edit({ rows: d.rows.map((t) => (t.id === r.id ? next : t)) }, label);
  const patch = (changes: Patch, label: string) =>
    apply(editRow(r, changes), label);
  const key = 'owner' === field || 'keeper' === field;
  const matches = [
    ...new Set(
      previous
        .filter((t) => !r.material || t.materialNumber === r.material)
        .map((v) => v.supplier),
    ),
  ].filter((v) => !keyword || v.includes(keyword));

  const selectProfile = (v: Profile) =>
    apply(fillProfile(r, field, v, d.scenario), '匹配' + fields[field]);
  const remember = async () => {
    if (!r.material || !r.supplier || !r.supplierItem)
      throw new Error('请先填写物料、供应商和供应商料号');
    if (
      !(await c.ask.confirm(
        '保存 ' +
          r.supplier +
          ' 的料号 ' +
          r.supplierItem +
          ' → ' +
          r.material +
          ' 到当前本机空间？',
      ))
    )
      return false;
    await mutate((book) => {
      const maps = book.settings.mappings;
      if (
        maps.some(
          (v) =>
            v.supplier === r.supplier &&
            v.supplierItem === r.supplierItem &&
            v.material === r.material,
        )
      )
        throw new Error('相同映射已登记');
      maps.push({
        supplier: r.supplier,
        supplierItem: r.supplierItem,
        material: r.material,
      });
    }, '保存供应商料号映射');
  };
  const recordOffer = async () => {
    if (
      !r.priceRef ||
      !num(r.price) ||
      !r.from ||
      !r.until ||
      !r.unit ||
      !r.material ||
      !r.supplier ||
      !r.currency ||
      num(r.tax) == null
    )
      throw new Error(
        '请填好物料、单位、供应商、币别、税率、价格依据及生效与失效日期',
      );
    if ([r.minimum, r.freight, r.lead].some((v) => v && num(v) == null))
      throw new Error('请先核对起订量、运费、交期天数的格式');
    const v: Offer = {
      id: crypto.randomUUID(),
      source: r.priceSource === '合同' ? '合同' : '报价',
      supplier: r.supplier,
      material: r.material,
      spec: r.spec,
      unit: r.unit,
      price: Number(r.price),
      tax: Number(r.tax),
      basis: r.basis === '含税' ? '含税' : '未税',
      ref: r.priceRef,
      from: r.from,
      until: r.until,
      currency: r.currency,
      minimum: Number(r.minimum) || 0,
      freight: Number(r.freight) || 0,
      lead: Number(r.lead) || 0,
      approved: true,
      evidence: '本机复核 · ' + c.actor,
    };
    const next = applyOffer(r, v);
    if (
      !(await c.ask.confirm(
        '已对照原' +
          v.source +
          ' ' +
          v.ref +
          ' 核实本档价格、适用量、税率、币别、运费与有效期？本机登记不代表金蝶已审批。',
        '登记并应用已核价格',
        '已核实并登记',
      ))
    )
      return false;
    await mutate((book) => book.settings.offers.push(v), '登记价格 ' + v.ref);
    apply(next, '登记价格依据');
  };
  const historyDefaults = () => {
    if (!prior) return;
    const values: Patch = {};
    if (!r.buyer) values.buyer = prior.purchaser;
    if (!r.supplier) values.supplier = prior.supplier;
    if (!r.warehouse) values.warehouse = prior.warehouse;
    if (!r.unit) values.unit = prior.unit;
    if (d.scenario === 'packaging' && !r.owner && 'owner' in prior)
      values.owner = prior.owner;
    patch(values, '引用已核实历史');
  };
  return (
    <Card
      className="oc-match"
      title={'资料匹配 · ' + (r.material || '当前行')}
      sub="手动选取唯一候选。资料与报价只应用到当前行，变更后须再次核验。"
      action={
        <button aria-label="关闭资料匹配" onClick={done}>
          <X size={16} />
        </button>
      }
    >
      <div className="oc-stack">
        <div className="wo-filter">
          <label className="wo-label">
            查找
            <select
              className="wo-field"
              value={field}
              onChange={(e) => {
                const k = e.target.value as Master;
                pick(k);
                search(r[k] || '');
                show(undefined);
              }}
            >
              {lookup.map((k) => (
                <option key={k} value={k}>
                  {fields[k]}
                </option>
              ))}
            </select>
          </label>
          {key && (
            <label className="wo-label">
              资料类型
              <select
                className="wo-field"
                value={type}
                onChange={(e) => {
                  show(undefined);
                  select(e.target.value);
                }}
              >
                {options.ownerType!.map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </label>
          )}
          <label className="wo-label">
            搜索词
            <input
              className="wo-field"
              aria-label="搜索基础资料"
              placeholder={
                field === 'material'
                  ? '编码、名称、规格、条码'
                  : '编码、名称或简称'
              }
              value={keyword}
              onChange={(e) => {
                search(e.target.value);
                show(undefined);
              }}
            />
          </label>
          <button
            className="wo-btn primary"
            disabled={!keyword.trim() || !c.online}
            onClick={() =>
              job.start('匹配', async (signal, progress, guard) => {
                progress('正在搜索' + fields[field]);
                const data = await directory(
                  field,
                  [],
                  signal,
                  keyword,
                  key ? type : '',
                );
                guard();
                show(data);
              })
            }
          >
            查询候选
          </button>
          {prior && (
            <button className="wo-btn" onClick={historyDefaults}>
              按上次采购补空白
            </button>
          )}
        </div>
        {!c.online && (
          <Notice tone="info">
            连接后可搜索当前组织的资料。离线可使用料号映射与本机价格。
          </Notice>
        )}
        {results && (
          <Table
            columns={[
              '编码',
              '名称',
              '规格或简称',
              '基本 / 采购单位',
              '条码',
              '状态',
              '操作',
            ]}
            items={results}
            render={(v) => [
              v.code,
              v.name,
              v.spec || v.short,
              [v.unit, v.buyUnit].filter(Boolean).join(' / '),
              v.barcode,
              v.active ? '可用' : '待审核或禁用',
              <button
                key={v.code}
                className="wo-btn sm"
                disabled={!v.active}
                onClick={() => selectProfile(v)}
              >
                选用
              </button>,
            ]}
          />
        )}
        {field === 'supplier' && !!matches.length && (
          <div className="wo-row">
            历史供应商
            {matches.slice(0, 8).map((v) => (
              <button
                className="wo-btn sm"
                key={v}
                onClick={() =>
                  selectProfile({ name: v, code: v, active: true })
                }
              >
                {v}
              </button>
            ))}
          </div>
        )}
        <div className="wo-row">
          <label className="wo-label">
            供应商料号
            <input
              className="wo-field"
              maxLength={128}
              value={r.supplierItem}
              onChange={(e) =>
                patch({ supplierItem: e.target.value }, '外部料号')
              }
            />
          </label>
          {mapping.map((v) => (
            <button
              key={v.material}
              className="wo-btn sm"
              onClick={() =>
                patch({ material: v.material }, '应用供应商料号映射')
              }
            >
              匹配 {v.material}
            </button>
          ))}
          <button
            className="wo-btn sm"
            disabled={!r.supplierItem || !r.material || !r.supplier}
            onClick={() => job.run('映射', remember, '已保存映射')}
          >
            记住此对应关系
          </button>
          {w.settings.conversions
            .filter((v) => v.material === r.material && v.from === r.unit)
            .map((v) => (
              <button
                key={v.to}
                className="wo-btn sm"
                onClick={() =>
                  job.run('换算', async () => {
                    const next = convertUnit(r, v);
                    if (
                      await c.ask.confirm(
                        v.ref +
                          ' · ' +
                          r.qty +
                          ' ' +
                          r.unit +
                          ' → ' +
                          next.qty +
                          ' ' +
                          next.unit +
                          '，单价同步换算，需重新确认价格依据。',
                        '换算单位',
                      )
                    )
                      apply(next, '单位换算');
                  })
                }
              >
                换算至 {v.to} × {v.ratio}
              </button>
            ))}
          <button className="wo-btn sm" onClick={() => c.show('settings')}>
            维护换算和价格
          </button>
        </div>
        {isPriced(d.scenario) && (
          <>
            <div className="wo-row spread">
              <strong>同供应商、规格、单位和币别的有效价格</strong>
              <div className="wo-row">
                <button
                  className="wo-btn sm"
                  onClick={() =>
                    job.run('登记', recordOffer, '已登记到本机价格库')
                  }
                >
                  登记当前报价或合同
                </button>
                <button
                  className="wo-btn sm"
                  disabled={!c.online}
                  onClick={c.verify}
                >
                  读取金蝶价格与风险
                </button>
              </div>
            </div>
            <p className="wo-sub">
              含税最近成交 {ref.latest ?? '—'} · 30 天均价 {ref.m30 ?? '—'} · 90
              天均价 {ref.m90 ?? '—'} {r.currency}{' '}
              {checked && !c.audit ? ' · 上次查询，仅供参考' : ''}
            </p>
            <Table
              items={choices}
              size={6}
              columns={[
                '来源',
                '依据',
                '有效期',
                '数量区间',
                '价格',
                '税率',
                '运费',
                '操作',
              ]}
              render={(v) => [
                v.source,
                v.ref,
                v.from + ' – ' + (v.until || '仅供参考'),
                v.minimum + ' – ' + (v.maximum ?? '不限'),
                v.basis + ' ' + round(v.price) + ' ' + v.currency,
                v.tax == null ? '需核实' : v.tax + '%',
                v.freight,
                <button
                  className="wo-btn sm"
                  key={v.id}
                  onClick={() => apply(applyOffer(r, v), '选择' + v.source)}
                >
                  应用该价
                </button>,
              ]}
            />
          </>
        )}
      </div>
    </Card>
  );
}
