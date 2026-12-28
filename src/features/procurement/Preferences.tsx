import { useState } from 'react';
import { Card, Notice, Table } from '../office/Common';
import { Field, Pick } from '../management/Kit';
import { businessDay } from '@/lib/businessDate';
import {
  defaultRule,
  fields,
  entryFields,
  visibleFields,
  type Scenario,
  type Field as Cell,
  key,
  sceneKeys,
  scenarios,
  shift,
  type Offer,
  type Settings,
  type Rule,
} from './model';
import type { Center } from './useCenter';
import { mutate } from './workspace';
import { billTypes } from './live';
import { registerRelease, releaseQty, type Release } from './limits';
import { groupingName } from './drafts';

type Update = (fn: (s: Settings) => void, label: string) => void;
function remove<T>(list: T[], i: number) {
  list.splice(i, 1);
}
export default function Preferences({ c }: { c: Center }) {
  const s = c.w.settings,
    job = c.job;
  const [types, set] = useState(c.checked?.live.types ?? []);
  const [rule, change] = useState<Rule>({ ...defaultRule, id: key() });
  const [alias, map] = useState({ currency: '', erp: '' });
  const [period, periodSet] =
    useState<NonNullable<Settings['budgets'][number]['period']>>('单次');
  const [strict, strictSet] = useState(false);
  const [budget, limit] = useState({
    group: '',
    department: '',
    supplier: '',
    currency: '',
    limit: '',
    review: '',
  });
  const [unit, convert] = useState({
    material: '',
    from: '',
    to: '',
    ratio: '',
    ref: '',
  });
  const [section, tab] = useState('单据与审批');
  const update: Update = (fn, label) =>
    job.run(
      '保存',
      async () => {
        await mutate((w) => fn(w.settings), label);
        c.invalidate(true);
      },
      '已保存下单设置',
    );
  const erase = (fn: Parameters<Update>[0]) => {
    void c.ask
      .confirm(
        '仅移除所选配置。新预检将应用更新后的规则，已登记批次的快照会保留。',
        '移除配置？',
        '移除',
      )
      .then((ok) => {
        if (ok) update(fn, '移除下单设置');
      });
  };
  const choice = [
    '单据与审批',
    '风险与预算',
    '价格与合同',
    '单位与编码',
    '分单规则',
    '操作记录',
    '录入规范',
  ];
  return (
    <>
      <nav className="wo-row">
        {choice.map((v) => (
          <button
            className="wo-btn"
            aria-pressed={section === v}
            key={v}
            onClick={() => tab(v)}
          >
            {v}
          </button>
        ))}
        <button className="wo-btn" onClick={() => c.show('prepare')}>
          返回当前草稿
        </button>
      </nav>
      {section === '录入规范' && (
        <EntryRules key={c.d.scenario} c={c} update={update} />
      )}
      {section === choice[0] && (
        <>
          <Card
            title="单据类型与币别"
            sub="只读查询本组织的已审核采购订单，按可见的单据类型选择。请核对单据用途，切勿将委外或退料类型用于普通采购。"
          >
            <div className="oc-stack">
              <div className="wo-filter">
                <label className="wo-label">
                  采购订单类型
                  <select
                    className="wo-field"
                    value={s.poType}
                    onChange={(e) => {
                      const v = e.target.value;
                      update((t) => {
                        t.poType = v;
                      }, '选择采购单类型 ' + v);
                    }}
                  >
                    <option value="">请选择已核实类型</option>
                    {s.poType && !types.some((t) => t.code === s.poType) && (
                      <option value={s.poType}>{s.poType} · 待查询</option>
                    )}
                    {types.map((t) => (
                      <option key={t.code} value={t.code}>
                        {t.name} / {t.code}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  className="wo-btn"
                  disabled={!c.online}
                  onClick={() =>
                    job.start('读取类型', async (signal, progress, guard) => {
                      progress('查询采购单类型');
                      const next = await billTypes(signal);
                      guard();
                      set(next);
                      if (!next.length)
                        throw new Error('当前组织暂无可见已审核的采购单类型');
                    })
                  }
                >
                  读取可见类型
                </button>
                <button
                  className="wo-btn"
                  onClick={async () => {
                    const code = await c.ask.prompt(
                      '请输入已在当前组织核实的采购申请类型编码。',
                      '采购申请类型',
                      s.reqType,
                    );
                    if (code)
                      update((t) => {
                        t.reqType = code;
                      }, '更新申请类型');
                  }}
                >
                  采购申请 · {s.reqType}
                </button>
              </div>
              <div className="wo-filter">
                <Field
                  name="表格币别"
                  value={alias.currency}
                  change={(currency) =>
                    map({ ...alias, currency: currency.trim() })
                  }
                />
                <Field
                  name="金蝶币别编码"
                  value={alias.erp}
                  change={(erp) => map({ ...alias, erp: erp.trim() })}
                />
                <button
                  className="wo-btn"
                  disabled={!alias.currency || !alias.erp}
                  onClick={() =>
                    update((t) => {
                      if (
                        alias.currency === alias.erp ||
                        t.currencies.some((v) =>
                          [alias.currency, alias.erp].some(
                            (c) => c === v.currency || c === v.erp,
                          ),
                        )
                      )
                        throw new Error('该币别或编码已有映射');
                      t.currencies.push(alias);
                    }, '新增币别映射')
                  }
                >
                  添加映射
                </button>
              </div>
              <Table
                columns={['表格币别', '金蝶编码', '操作']}
                items={s.currencies}
                empty="未配置时使用原编码，系统不做汇率换算。"
                render={(v, i) => [
                  v.currency,
                  v.erp,
                  <button
                    className="wo-btn sm"
                    onClick={() => erase((t) => remove(t.currencies, i))}
                  >
                    移除
                  </button>,
                ]}
              />
            </div>
          </Card>
          <Card
            title="本机创建规则"
            sub="规则适用于当前下单中心和本机账号，不改变金蝶权限。开启主管复核后，用户需主动连接团队并提交申请。"
          >
            <div className="oc-stack">
              {(
                [
                  ['requireReview', '每份草稿都需要主管复核'],
                  ['reviewExceptions', '有待确认风险时需要主管复核'],
                  ['allowProvisional', '允许售后包材明确选择 0.01 临时估价'],
                ] as const
              ).map(([k, v]) => (
                <label key={k}>
                  <input
                    type="checkbox"
                    checked={s[k]}
                    onChange={async () => {
                      if (
                        (k === 'allowProvisional' ? !s[k] : s[k]) &&
                        !(await c.ask.confirm(
                          '此变更会影响后续草稿的创建条件，请确认符合当前组织的流程。',
                          '调整创建规则？',
                        ))
                      )
                        return;
                      update(
                        (t) => {
                          t[k] = !s[k];
                        },
                        v + ' · ' + (s[k] ? '关闭' : '开启'),
                      );
                    }}
                  />{' '}
                  {v}
                </label>
              ))}
              <div className="wo-row">
                {(['remindDays', 'staleDays'] as const).map((k) => (
                  <button
                    key={k}
                    className="wo-btn"
                    onClick={async () => {
                      const label =
                        k === 'remindDays' ? '提前提醒天数' : '无进展天数';
                      const n = await c.ask.prompt(
                        '请填写整天数。',
                        label,
                        String(s[k]),
                      );
                      if (n != null)
                        update((t) => {
                          t[k] = Number(n);
                        }, '调整' + label);
                    }}
                  >
                    {k === 'remindDays' ? '提前提醒' : '无进展'} {s[k]} 天
                  </button>
                ))}
              </div>
            </div>
          </Card>
        </>
      )}
      {section === choice[1] && (
        <>
          <Card
            title="风险阈值"
            sub="留空维度表示全部。按供应商、物料分组、场景的顺序优先匹配。默认涨价 10%、数量增加 50%、临近交期 3 天、质量合格率 95%。"
          >
            <div className="wo-filter mb-3">
              <label className="wo-label">
                场景
                <select
                  className="wo-field"
                  value={rule.scenario}
                  onChange={(e) =>
                    change({
                      ...rule,
                      scenario: e.target.value as Rule['scenario'],
                    })
                  }
                >
                  <option value="">全部</option>
                  {sceneKeys.map((k) => (
                    <option key={k} value={k}>
                      {scenarios[k][0]}
                    </option>
                  ))}
                </select>
              </label>
              {(
                [
                  'group',
                  'supplier',
                  'price',
                  'qty',
                  'days',
                  'quality',
                ] as const
              ).map((k, i) => (
                <Field
                  key={k}
                  name={
                    [
                      '物料分组',
                      '供应商',
                      '涨价幅度 %',
                      '数量增幅 %',
                      '临近天数',
                      '合格率 %',
                    ][i]
                  }
                  type={i < 2 ? 'text' : 'number'}
                  min={0}
                  value={rule[k]}
                  change={(v) =>
                    change({ ...rule, [k]: i < 2 ? v.trim() : Number(v) })
                  }
                />
              ))}
              <button
                className="wo-btn"
                onClick={() =>
                  update((t) => {
                    if (
                      t.rules.some(
                        (v) =>
                          v.supplier === rule.supplier &&
                          v.group === rule.group &&
                          v.scenario === rule.scenario,
                      )
                    )
                      throw new Error('相同组合已有阈值，请先移除');
                    t.rules.push({ ...rule, id: key() });
                  }, '添加风险阈值')
                }
              >
                添加阈值
              </button>
            </div>
            <Table
              items={s.rules}
              columns={[
                '场景',
                '分组',
                '供应商',
                '涨价 %',
                '增量 %',
                '临近天数',
                '合格率 %',
                '操作',
              ]}
              render={(v, i) => [
                v.scenario ? scenarios[v.scenario][0] : '全部',
                v.group || '全部',
                v.supplier || '全部',
                v.price,
                v.qty,
                v.days,
                v.quality,
                <button
                  className="wo-btn sm"
                  onClick={() => erase((t) => remove(t.rules, i))}
                >
                  移除
                </button>,
              ]}
            />
          </Card>
          <Card
            title="采购预算与审批线"
            sub="周期额度按本机相同单据类型、部门、供应商、物料分组及币别统计。含当前期间已登记、待核和全部活动草稿，不重复计入请购转采购。达到审批线或该范围内存在待定价行时，需主管复核。"
          >
            <div className="wo-filter mb-3">
              <Pick
                name="预算期间"
                value={period}
                items={['单次', '月', '季', '年']}
                change={(v) => periodSet(v as typeof period)}
              />
              <Field
                name="物料分组（可选）"
                value={budget.group}
                change={(group) => limit({ ...budget, group })}
              />
              <label>
                <input
                  type="checkbox"
                  checked={strict}
                  onChange={(e) => strictSet(e.target.checked)}
                />{' '}
                超额或缺价时阻止
              </label>
              {(
                [
                  'department',
                  'supplier',
                  'currency',
                  'limit',
                  'review',
                ] as const
              ).map((k, i) => (
                <Field
                  key={k}
                  name={
                    [
                      '部门（可选）',
                      '供应商（可选）',
                      '币别',
                      '预算额度',
                      '审批线（可选）',
                    ][i]
                  }
                  min={0}
                  type={i < 3 ? 'text' : 'number'}
                  value={budget[k]}
                  change={(v) => limit({ ...budget, [k]: v.trim() })}
                />
              ))}
              <button
                className="wo-btn"
                disabled={!budget.limit || !budget.currency}
                onClick={() =>
                  update((t) => {
                    t.budgets.push({
                      ...budget,
                      period,
                      strict,
                      id: key(),
                      limit: Number(budget.limit),
                      review: budget.review ? Number(budget.review) : undefined,
                    });
                  }, '新增预算与审批线')
                }
              >
                保存额度
              </button>
            </div>
            <Table
              items={s.budgets}
              columns={[
                '期间',
                '物料分组',
                '部门',
                '供应商',
                '币别',
                '预算',
                '审批线',
                '超额',
                '操作',
              ]}
              render={(v, i) => [
                v.period || '单次',
                v.group || '全部',
                v.department || '全部',
                v.supplier || '全部',
                v.currency,
                v.limit,
                v.review,
                v.strict ? '阻止' : '确认',
                <button
                  className="wo-btn sm"
                  onClick={() => erase((t) => remove(t.budgets, i))}
                >
                  移除
                </button>,
              ]}
            />
          </Card>
          <ReleaseLedger c={c} />
        </>
      )}
      {section === choice[2] && (
        <OfferEditor c={c} update={update} erase={erase} />
      )}
      {section === choice[3] && (
        <>
          <Card
            title="核准的单位换算"
            sub="按单个物料和换算方向维护。使用时数量乘以比例、单价反向换算，差额达到半分会停止。"
          >
            <div className="wo-filter mb-3">
              {(['material', 'from', 'to', 'ratio', 'ref'] as const).map(
                (k, i) => (
                  <Field
                    key={k}
                    name={
                      [
                        '物料编码',
                        '原单位',
                        '目标单位',
                        '1 原单位折合数量',
                        '依据编号',
                      ][i]
                    }
                    type={k === 'ratio' ? 'number' : 'text'}
                    value={unit[k]}
                    change={(v) => convert({ ...unit, [k]: v.trim() })}
                  />
                ),
              )}
              <button
                className="wo-btn"
                disabled={Object.values(unit).some((v) => !v)}
                onClick={() =>
                  update((t) => {
                    if (
                      unit.from === unit.to ||
                      t.conversions.some(
                        (v) =>
                          v.material === unit.material &&
                          v.from === unit.from &&
                          v.to === unit.to,
                      )
                    )
                      throw new Error('换算单位相同或已有此映射');
                    t.conversions.push({ ...unit, ratio: Number(unit.ratio) });
                  }, '维护换算依据 ' + unit.ref)
                }
              >
                登记换算
              </button>
            </div>
            <Table
              items={s.conversions}
              columns={['物料', '原单位', '目标', '比例', '依据', '操作']}
              render={(v, i) => [
                v.material,
                v.from,
                v.to,
                v.ratio,
                v.ref,
                <button
                  className="wo-btn sm"
                  onClick={() => erase((t) => remove(t.conversions, i))}
                >
                  移除
                </button>,
              ]}
            />
          </Card>
          <Card
            title="供应商料号"
            sub="在编辑明细的资料匹配中维护。同一料号有多条映射时需人工选择。"
          >
            <Table
              items={s.mappings}
              columns={['供应商', '外部料号', '内部编码', '操作']}
              render={(v, i) => [
                v.supplier,
                v.supplierItem,
                v.material,
                <button
                  className="wo-btn sm"
                  onClick={() => erase((t) => remove(t.mappings, i))}
                >
                  移除
                </button>,
              ]}
            />
          </Card>
        </>
      )}
      {section === choice[4] && (
        <Card
          title="个人分单规则"
          sub="在分单与预算中保存或使用。主管可在团队审批共享当前分单规则。"
        >
          <Table
            items={s.presets}
            columns={['名称', '配置', '操作']}
            render={(v, i) => [
              v.name,
              groupingName(v.grouping),
              <button
                className="wo-btn sm"
                onClick={() => erase((t) => remove(t.presets, i))}
              >
                移除
              </button>,
            ]}
          />
        </Card>
      )}
      {section === choice[5] && (
        <Card
          title="本机操作记录"
          sub="最近 1,000 条。逐行更正请查草稿版本，金蝶操作请查批次。"
        >
          <Table
            items={c.w.events}
            columns={['时间', '经办人', '事件', '对象']}
            render={(v) => [
              new Date(v.at).toLocaleString(),
              v.actor,
              v.description,
              v.row,
            ]}
          />
        </Card>
      )}
    </>
  );
}

function OfferEditor({
  c,
  update,
  erase,
}: {
  c: Center;
  update: Update;
  erase: (fn: Parameters<Update>[0]) => void;
}) {
  const [v, set] = useState({
    material: '',
    spec: '',
    unit: '',
    supplier: '',
    currency: '',
    minimum: '0',
    maximum: '',
    price: '',
    freight: '0',
    ref: '',
    from: businessDay(),
    until: shift(businessDay(), 30),
    tax: '',
    basis: '含税',
    source: '报价',
    capacity: '',
    ceiling: '',
  });
  return (
    <Card
      title="已核实的合同与报价"
      sub="每个数量阶梯登记一行，数量上下限均包含边界。若同一规格同时命中多档，需逐行指定。"
    >
      <Notice tone="info">
        此处记录线下依据。不会更新金蝶价目表，也不会冲减合同的实际关联量。
      </Notice>
      <div className="wo-filter my-3">
        <Pick
          name="来源"
          items={['报价', '合同']}
          value={v.source}
          change={(source) => set({ ...v, source })}
        />
        <Pick
          name="价格口径"
          items={['含税', '未税']}
          value={v.basis}
          change={(basis) => set({ ...v, basis })}
        />
        {(
          [
            'ref',
            'supplier',
            'material',
            'spec',
            'unit',
            'currency',
            'from',
            'until',
            'minimum',
            'maximum',
            'capacity',
            'ceiling',
            'price',
            'tax',
            'freight',
          ] as const
        ).map((k, i) => (
          <Field
            key={k}
            name={
              [
                '依据编号',
                '供应商',
                '物料',
                '规格',
                '单位编码',
                '币别',
                '生效日期',
                '失效日期',
                '起订量',
                '数量上限（可选）',
                '合同可用量（可选）',
                '合同含税金额上限（不含运费）',
                '单价',
                '税率 %',
                '运费',
              ][i]
            }
            type={i >= 8 ? 'number' : i >= 6 ? 'date' : 'text'}
            value={v[k]}
            min={0}
            change={(t) => set({ ...v, [k]: t.trim() })}
          />
        ))}
        <button
          className="wo-btn primary"
          onClick={async () => {
            if (
              !(await c.ask.confirm(
                '已对照原始文件核实这条价格、数量区间、币别和有效期？',
                '复核登记',
                '确认登记',
              ))
            )
              return;
            update((t) => {
              if (
                !v.tax ||
                !v.from ||
                !v.until ||
                v.from > v.until ||
                (v.maximum && Number(v.maximum) < Number(v.minimum))
              )
                throw new Error('请核对税率、有效期和价格区间');
              const o: Offer = {
                ...v,
                id: key(),
                approved: true,
                source: v.source as Offer['source'],
                basis: v.basis as Offer['basis'],
                minimum: Number(v.minimum),
                maximum: v.maximum ? Number(v.maximum) : undefined,
                ceiling:
                  v.source === '合同' && v.ceiling
                    ? Number(v.ceiling)
                    : undefined,
                capacity: v.capacity ? Number(v.capacity) : undefined,
                price: Number(v.price),
                tax: Number(v.tax),
                freight: Number(v.freight),
                evidence: '线下复核 · ' + c.actor,
              };
              t.offers.unshift(o);
            }, '复核价格 ' + v.ref);
          }}
        >
          登记已核价格
        </button>
      </div>
      <Table
        items={c.w.settings.offers}
        columns={[
          '来源',
          '编号',
          '供应商',
          '物料 / 规格',
          '单位',
          '币别',
          '有效期',
          '数量区间',
          '单价',
          '税率',
          '运费',
          '操作',
        ]}
        render={(o, i) => [
          o.source,
          o.ref,
          o.supplier,
          o.material + ' ' + o.spec,
          o.unit,
          o.currency,
          o.from + ' – ' + o.until,
          o.minimum + ' – ' + (o.maximum ?? '不限'),
          o.basis + ' ' + o.price,
          o.tax,
          o.freight,
          <button
            className="wo-btn sm"
            onClick={() => erase((t) => remove(t.offers, i))}
          >
            移除
          </button>,
        ]}
      />
    </Card>
  );
}

function ReleaseLedger({ c }: { c: Center }) {
  const [kind, choose] = useState<Release['kind']>('已退货');
  const [filter, search] = useState('');
  const s = c.w.settings;
  return (
    <Card
      title="合同和预算占用调整"
      sub="仅调整本机记录。请逐笔核对金蝶凭证，已在金蝶关联仅冲回重复计算的合同占用。退货按原含税单价释放货款，全部冲回时释放运费。"
    >
      <div className="wo-row">
        <Pick
          name="调整原因"
          items={['已关闭', '已取消', '已退货', '已在金蝶关联']}
          value={kind}
          change={(v) => choose(v as typeof kind)}
        />
        <Field name="筛选单号或物料" value={filter} change={search} />
      </div>
      <Table
        items={c.used.filter(
          (u) =>
            u.detail &&
            [u.bill, u.material, u.supplier].join(' ').includes(filter),
        )}
        columns={['单号', '行', '供应商', '物料', '数量', '已调整', '操作']}
        render={(u) => [
          u.bill || '待核',
          u.line,
          u.supplier,
          u.material,
          u.qty,
          releaseQty(s, u),
          <button
            className="wo-btn sm"
            disabled={u.pending || !u.verified || releaseQty(s, u) >= u.qty}
            onClick={() =>
              c.job.run('调整占用', async () => {
                const qty = await c.ask.prompt(
                  '本次核实的调整数量',
                  '调整 ' + u.bill + ' · ' + u.material,
                  String(u.qty - releaseQty(s, u)),
                );
                if (!qty) return false;
                const reason = await c.ask.prompt(
                  '请填写核实单据及依据，保留调整记录',
                  kind + ' · ' + qty,
                  '',
                );
                if (!reason?.trim()) return false;
                await mutate(
                  (w) =>
                    registerRelease(w.settings, u, {
                      kind,
                      reason,
                      at: new Date().toISOString(),
                      qty: Number(qty),
                      actor: c.actor,
                      batch: u.batch,
                      id: u.id,
                      item: u.item,
                    }),
                  kind + ' · ' + u.bill + ' · ' + reason,
                );
                c.invalidate(true);
              })
            }
          >
            登记调整
          </button>,
        ]}
      />
      <details>
        <summary>查看调整历史</summary>
        <Table
          items={s.releases ?? []}
          columns={['时间', '经办', '批次', '原因', '数量', '依据']}
          render={(r) => [r.at, r.actor, r.batch, r.kind, r.qty, r.reason]}
        />
      </details>
    </Card>
  );
}

function EntryRules({ c, update }: { c: Center; update: Update }) {
  const [scene, choose] = useState<Scenario>(c.d.scenario);
  const [changes, revise] = useState(c.w.settings.entryRules ?? {});
  const v = changes[scene] ?? { required: [] as Cell[], defaults: {} },
    cols = visibleFields(scene);
  return (
    <Card
      title="分场景默认值与必填项"
      sub="追加和新导入的明细只补空白，解析错误、已有价格或关联来源受保护。勾选项追加到系统必填项中，预检时统一检查。"
    >
      <div className="oc-stack">
        <div className="wo-row">
          <select
            className="wo-field"
            aria-label="配置录入场景"
            value={scene}
            onChange={(e) => choose(e.target.value as Scenario)}
          >
            {sceneKeys.map((k) => (
              <option key={k} value={k}>
                {scenarios[k][0]}
              </option>
            ))}
          </select>
          <button
            className="wo-btn"
            onClick={() => {
              const n = { ...changes };
              delete n[scene];
              revise(n);
            }}
          >
            恢复本场景默认
          </button>
          <button
            className="wo-btn primary"
            onClick={() =>
              update((s) => {
                s.entryRules = changes;
              }, '保存场景录入规范')
            }
          >
            保存录入规范
          </button>
        </div>
        <div className="wo-filter">
          {entryFields
            .filter((k) => cols.includes(k))
            .map((k) => (
              <Field
                key={k}
                name={'默认' + fields[k]}
                value={v.defaults[k] ?? ''}
                change={(value) =>
                  revise({
                    ...changes,
                    [scene]: {
                      ...v,
                      defaults: { ...v.defaults, [k]: value.trim() },
                    },
                  })
                }
              />
            ))}
        </div>
        <div className="wo-row">
          {cols.map((k) => (
            <label key={k}>
              <input
                type="checkbox"
                checked={v.required.includes(k)}
                onChange={(e) =>
                  revise({
                    ...changes,
                    [scene]: {
                      ...v,
                      required: e.target.checked
                        ? [...v.required, k]
                        : v.required.filter((f) => f !== k),
                    },
                  })
                }
              />{' '}
              必填{fields[k]}
            </label>
          ))}
        </div>
      </div>
    </Card>
  );
}
