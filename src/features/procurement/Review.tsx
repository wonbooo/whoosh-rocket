import { useState } from 'react';
import { ArrowRight, ClipboardCheck, ShieldCheck } from 'lucide-react';
import { Card, Table, Notice } from '../office/Common';
import { Metrics } from '../management/Kit';
import {
  fields,
  isPriced,
  scenarios,
  dimensions,
  splitDate,
  formatOrigin,
  num,
  round,
  type Row,
  type Grouping,
} from './model';
import { editRow } from './drafts';
import { mutate } from './workspace';
import { amountOf, requiredFields } from './plan';
import { riskNotes } from './riskNotes';
import { calcPrice } from './pricing';
import type { Center } from './useCenter';

function Inspection({ c }: { c: Center }) {
  const { check, d, job, audit } = c;
  const [filter, select] = useState('');
  const positions = new Map(d.rows.map((r, i) => [r.id, i]));
  const blocked = check.blocked.length,
    confirm = check.confirm.length;
  const rows = check.issues.filter((v) => !filter || v.level === filter);
  const fact = (r: Row) => check.facts.get(r.id);
  return (
    <>
      <Metrics
        items={[
          ['待下单明细', d.rows.length, '含全部草稿行'],
          ['阻止创建', blocked, '须先修正'],
          ['需要确认', confirm, '须填写采购依据'],
          [
            '提醒',
            check.issues.length - blocked - confirm,
            audit ? '已核对当前版本' : '尚未完成金蝶核验',
          ],
        ]}
      />
      {audit && c.differences.length > 0 && (
        <Card
          title={'与上次核验对比 · ' + c.differences.length + ' 项变化'}
          sub="数量及价格变化只作影响说明。调整数据后需重新核验。"
        >
          <Table
            items={c.differences}
            columns={['物料', '变化项', '上次', '当前', '影响', '操作']}
            render={(v) => [
              v.item,
              v.label,
              v.before,
              v.after,
              v.impact,
              positions.has(v.row) ? (
                <button
                  className="wo-btn sm"
                  onClick={() => c.locate(v.row, v.field)}
                >
                  定位
                </button>
              ) : (
                '已移除'
              ),
            ]}
          />
          <button
            className="wo-btn sm"
            onClick={() => {
              c.select(
                new Set(
                  c.differences
                    .filter((v) => positions.has(v.row))
                    .map((v) => v.row),
                ),
              );
              c.jumpTo(1);
            }}
          >
            勾选变化行并批量处理
          </button>
        </Card>
      )}
      <Card
        title="预检问题"
        sub={
          audit
            ? '核验于 ' +
              new Date(audit.live.at).toLocaleString() +
              ' · 创建时将重新查询'
            : '当前为本机检查。连接金蝶后核验资料、库存、订单、合同价格和供方风险。'
        }
        action={
          <div className="wo-row">
            <select
              className="wo-field"
              aria-label="风险等级"
              data-guide="risk-level"
              value={filter}
              onChange={(e) => select(e.target.value)}
            >
              <option value="">全部级别</option>
              {['阻止', '确认', '提醒'].map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
            <button
              className="wo-btn primary"
              disabled={!c.online || !d.rows.length}
              data-guide="order-verify"
              onClick={c.verify}
            >
              <ShieldCheck size={15} />
              {audit ? '刷新核验' : '在线核验'}
            </button>
          </div>
        }
      >
        <Table
          size={10}
          items={rows}
          empty={audit ? '当前筛选没有问题' : '尚未在线核验'}
          columns={['级别', '行', '物料', '字段', '核对内容', '处理']}
          render={(v, i) => {
            const index = positions.get(v.row),
              r = index == null ? undefined : d.rows[index];
            const field = v.field === '单据' ? undefined : v.field;
            return [
              <span
                key={i}
                className={
                  v.level === '阻止'
                    ? 'oc-red'
                    : v.level === '确认'
                      ? 'oc-orange'
                      : 'wo-sub'
                }
              >
                {v.level}
              </span>,
              index == null ? '—' : index + 1,
              r?.material,
              field ? fields[field] : '单据',
              v.message,
              r ? (
                <button
                  className="wo-btn sm"
                  onClick={() => c.locate(r.id, field)}
                >
                  定位
                </button>
              ) : ['billtype', 'poType', 'budget'].includes(v.code) ? (
                <button
                  className="wo-btn sm"
                  onClick={() => c.show('settings')}
                >
                  设置
                </button>
              ) : null,
            ];
          }}
        />
      </Card>
      <Card
        title="库存与未结采购"
        sub="仅计同组织、同仓、同单位，业务日后至交期内的已审核在途。来源可用已扣预留，不再次扣除。未核到库存时留空。"
      >
        <Table
          columns={[
            '物料',
            '仓库',
            '单位',
            '需求',
            '账面',
            '预留',
            '来源可用',
            '在途',
            '预计可用',
            '库存状态',
            '核对',
            '处理',
          ]}
          items={d.rows}
          render={(r) => {
            const v = fact(r)?.stock,
              p = fact(r)?.proposed;
            return [
              r.material,
              r.warehouse,
              r.unit,
              r.qty,
              v?.qty,
              v?.locked,
              v?.stockMissing ? '待核实' : v?.reported,
              v?.unknown ? '待核实' : v?.transit,
              v?.message ? '暂无法计算' : v?.expected,
              v?.state,
              v?.open.length || v?.uncertain.length ? (
                <details>
                  <summary>{v.message || '数量核对一致'} · 在途明细</summary>
                  {[...v.open, ...v.uncertain].map((t) => (
                    <p key={t.id + '-' + t.entry}>
                      {t.ref} / {t.entry} · 货主 {t.owner || '待核'} · {t.due} ·{' '}
                      {t.pending} {t.unit}
                    </p>
                  ))}
                </details>
              ) : (
                v?.message || (!audit ? '待核验' : '数量核对一致')
              ),
              <div className="wo-row">
                <button
                  className="wo-btn sm"
                  onClick={() => c.locate(r.id, 'qty')}
                >
                  查看
                </button>
                {p != null && p !== num(r.qty) && p > 0 && (
                  <button
                    className="wo-btn sm"
                    onClick={() =>
                      job.run('取整', async () => {
                        if (
                          await c.ask.confirm(
                            '根据起订量和包装倍数，将 ' +
                              r.qty +
                              ' 改为 ' +
                              p +
                              ' ' +
                              r.unit +
                              '。修改后需要重新核验。',
                          )
                        )
                          c.edit(
                            {
                              rows: d.rows.map((v) =>
                                v === r ? editRow(r, { qty: String(p) }) : v,
                              ),
                            },
                            '按包装倍数取整',
                          );
                      })
                    }
                  >
                    取整为 {p}
                  </button>
                )}
              </div>,
            ];
          }}
        />
      </Card>
      <Card
        title="价格与供方"
        sub="近 90 天含税采购金额按同物料、单位、供应商、规格和币别加权。质量合格率按同单位已检数量计算。"
      >
        <Table
          columns={[
            '物料',
            '供应商',
            '价格依据',
            '本次含税价',
            '最近成交',
            '30 天均价',
            '90 天均价',
            '币别',
            '准入',
            '合格率',
            '可选价格',
          ]}
          items={d.rows}
          render={(r) => {
            const v = audit?.live.vendors.find(
                (t) => t.supplier === r.supplier,
              ),
              p = fact(r)?.prices;
            return [
              r.material,
              r.supplier,
              r.priceRef || r.priceSource,
              calcPrice(r)?.gross,
              p?.latest,
              p?.m30,
              p?.m90,
              r.currency,
              v?.status,
              v?.quality == null ? '待核' : round(v.quality * 100) + '%',
              <button
                className="wo-btn sm"
                onClick={() => c.locate(r.id, 'price')}
              >
                {fact(r)?.choices.length} 条 · 编辑
              </button>,
            ];
          }}
        />
      </Card>
    </>
  );
}
function Budget({ c }: { c: Center }) {
  const { check } = c;
  const { amounts, checks } = check.totals;
  return (
    <Card
      guide="order-budget"
      title={isPriced(c.d.scenario) ? '本次预算' : '本机参考预算'}
      sub={
        (isPriced(c.d.scenario) ? '' : '此单据不写入价格。') +
        '按部门、供应商、币别分别合计。运费按来源只计一次。临时估价和未计价行不计入金额。'
      }
    >
      <Table
        columns={[
          '供应商',
          '部门',
          '币别',
          '明细行',
          '含税货款',
          '运费',
          '含运预算',
          '未计价行',
        ]}
        items={amounts}
        render={(v) => [
          v.supplier,
          v.department || '未分部门',
          v.currency || '未指定',
          v.count,
          v.amount,
          v.freight,
          v.unpriced ? '已知 ' + v.total : v.total,
          v.unpriced,
        ]}
      />
      {!!checks.length && (
        <Table
          columns={[
            '期间',
            '预算范围',
            '币别',
            '本次',
            '其他草稿',
            '待核实',
            '已登记',
            '累计',
            '余额',
            '额度',
            '需复核金额',
            '状态',
          ]}
          items={checks}
          render={(v) => [
            v.period,
            [
              v.rule.group || '全部分组',
              v.rule.department || '全部部门',
              v.rule.supplier || '全部供方',
            ].join(' / '),
            v.rule.currency,
            v.parts.本次,
            v.parts.草稿,
            v.parts.待核,
            v.parts.已登记,
            v.sum,
            v.remaining,
            v.rule.limit,
            v.rule.review,
            [
              v.over ? '超预算' : '',
              v.review ? '需主管复核' : '',
              v.missing ? '存在待定价' : '',
            ]
              .filter(Boolean)
              .join(' · ') || '额度内',
          ]}
        />
      )}
      {!!check.totals.contracts.length && (
        <details open>
          <summary>合同额度 · 数量按分录、含税货款按合同编号与币别统计</summary>
          <Table
            columns={[
              '合同',
              '物料',
              '本次',
              '其他草稿',
              '待核',
              '已登记',
              '剩余量',
              '单位',
              '累计含税额',
              '金额余额',
              '币别',
              '状态',
            ]}
            items={check.totals.contracts}
            render={(v) => [
              v.ref,
              v.material,
              v.parts.本次,
              v.parts.草稿,
              v.parts.待核,
              v.parts.已登记,
              v.remaining,
              v.unit,
              v.amount,
              v.balance,
              v.currency,
              v.over ? '额度不足' : '正常',
            ]}
          />
        </details>
      )}
      {!checks.length && (
        <button className="wo-btn sm mt-3" onClick={() => c.show('settings')}>
          配置部门与供应商额度
        </button>
      )}
    </Card>
  );
}
function Split({ c }: { c: Center }) {
  const { d, w, job } = c,
    g = d.grouping;
  const apply = (patch: Partial<Grouping>) =>
    c.edit({ grouping: { ...g, ...patch } }, '调整分单规则');
  const required = requiredFields(d.scenario);
  return (
    <Card
      guide="order-split"
      title="分单规则"
      sub={
        '固定维度包括 ' +
        required.map((v) => fields[v]).join('、') +
        '。' +
        (splitDate(d.scenario) ? '当前场景按交期分单。' : '')
      }
      action={
        <button
          className="wo-btn sm"
          onClick={() =>
            job.run(
              '存为规则',
              async () => {
                const name = await c.ask.prompt(
                  '把附加分组、每单行数和合并设置保存为个人规则。',
                  '分单规则名称',
                );
                if (!name) return false;
                await mutate((w) => {
                  if (w.settings.presets.some((t) => t.name === name))
                    throw new Error('规则名称重复');
                  w.settings.presets.push({ name, grouping: g });
                }, '保存分单规则 ' + name);
              },
              '已保存个人分单规则',
            )
          }
        >
          存为个人规则
        </button>
      }
    >
      <div className="oc-stack">
        <div className="wo-row">
          {dimensions.map((k) => (
            <label className="oc-check" key={k}>
              <input
                type="checkbox"
                disabled={required.includes(k)}
                checked={required.includes(k) || g.fields.includes(k)}
                onChange={(e) =>
                  apply({
                    fields: e.target.checked
                      ? [...g.fields, k]
                      : g.fields.filter((v) => v !== k),
                  })
                }
              />
              {fields[k]}
            </label>
          ))}
        </div>
        <div className="wo-row">
          <label>
            每单最多{' '}
            <select
              className="wo-field"
              value={g.limit}
              onChange={(e) => apply({ limit: Number(e.target.value) })}
            >
              {[...new Set([1, 10, 20, 50, 100, 200, g.limit])].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>{' '}
            行
          </label>
          <label>
            <input
              type="checkbox"
              checked={g.merge}
              onChange={() => apply({ merge: !g.merge })}
            />{' '}
            合并字段完全相容的行
          </label>
          {w.settings.presets.map((v) => (
            <button
              className="wo-btn sm"
              key={v.name}
              onClick={() => apply(v.grouping)}
            >
              使用 {v.name}
            </button>
          ))}
        </div>
      </div>
    </Card>
  );
}
function Groups({ c }: { c: Center }) {
  const { check } = c;
  return (
    <Card
      title={'预计 ' + check.plan.length + ' 张单据'}
      sub="展开分组可核对每一行的数量、单价和原始分配关系。"
    >
      <Table
        size={12}
        columns={[
          '组',
          '必需表头与附加分组',
          '分页',
          '行数',
          '币别',
          '货款',
          '运费',
          '明细',
        ]}
        items={check.plan}
        render={(g, i) => {
          const p = amountOf(g.entries, check.totals.charges);
          return [
            i + 1,
            g.title,
            g.part + ' / ' + g.count,
            g.entries.length,
            g.entries[0].row.currency || '—',
            p.unpriced ? '已计 ' + p.goods : p.goods,
            p.freight,
            <details key={g.key}>
              <summary>逐行核对</summary>
              <div className="oc-break">
                {g.entries.map(({ row: r, sources }) => (
                  <p key={r.id}>
                    {[
                      r.material,
                      r.qty + ' ' + r.unit,
                      r.due,
                      r.warehouse,
                      r.price && '单价 ' + r.price + ' ' + r.currency,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                    <br />
                    {sources.map((t) => formatOrigin(t.origin)).join('，')}
                  </p>
                ))}
              </div>
            </details>,
          ];
        }}
      />
    </Card>
  );
}
export default function Review({ c }: { c: Center }) {
  const { audit, check, d, job } = c;
  const [, kind, form] = scenarios[d.scenario];
  const ok =
    !!audit &&
    !check.blocked.length &&
    (!check.confirm.length || (c.confirmed && !!d.comment.trim())) &&
    (!check.review || c.approval?.fingerprint === audit.fingerprint);
  return (
    <>
      {c.step === 2 ? (
        <Inspection c={c} />
      ) : (
        <>
          {c.step === 3 && <Split c={c} />}
          <Budget c={c} />
          <Groups c={c} />
        </>
      )}
      <Card
        guide="order-final"
        title={c.step === 4 ? '最终确认' : '复核意见'}
        sub="风险说明会与版本一起保存。修改草稿、说明、分单或价格后，请重新核验。"
      >
        <div className="oc-stack">
          <label className="wo-label">
            异常采购依据与复核意见
            <textarea
              className="wo-field"
              rows={2}
              value={d.comment}
              maxLength={2048}
              placeholder="如价格变更依据、重复采购原因、超预算说明、临时供方许可…"
              onChange={(e) =>
                c.edit({ comment: e.target.value }, '编辑复核意见')
              }
            />
          </label>
          {c.step === 4 && (
            <>
              <Notice tone="info">
                {kind
                  ? '创建目标 ' +
                    form +
                    ' · ' +
                    (c.session.acctName || '未登录') +
                    ' · ' +
                    (c.session.orgName || c.org || '未确认组织') +
                    ' · 经办 ' +
                    c.actor +
                    '。' +
                    (isPriced(d.scenario)
                      ? '申请单上的价格为估价，采购订单将带入核实的含税单价。'
                      : '仅带入业务明细，参考价格不会写入此单据。')
                  : '此场景仅生成申请复核稿。申请原因、原单和分录保留在导出文件，不会直接写入金蝶。'}
              </Notice>
              {check.confirm.length > 0 && (
                <details open>
                  <summary>{check.confirm.length} 项待确认</summary>
                  <ol className="oc-issues">
                    {riskNotes(d, check.confirm).map((v, i) => (
                      <li key={i}>{v}</li>
                    ))}
                  </ol>
                </details>
              )}
              {check.blocked.length > 0 && (
                <Notice>
                  尚有 {check.blocked.length} 项阻止创建，请先处理。{' '}
                  <button className="wo-btn sm" onClick={() => c.jumpTo(2)}>
                    查看问题
                  </button>
                </Notice>
              )}
              {audit && !!check.confirm.length && (
                <label>
                  <input
                    type="checkbox"
                    checked={c.confirmed}
                    onChange={(e) => c.confirm(e.target.checked)}
                  />{' '}
                  我已核对上述风险及本次采购依据。
                </label>
              )}
              {check.review && (
                <Notice tone="info">
                  {c.approval
                    ? '已关联主管复核，创建时将再核实版本。'
                    : '命中审批条件，请先将本次版本提交团队主管复核。'}
                </Notice>
              )}
              {c.blocked && (
                <Notice tone="info">金蝶只读保护已生效，禁止创建。</Notice>
              )}
            </>
          )}
          <div className="wo-row spread">
            <div className="wo-row">
              <button
                className="wo-btn"
                disabled={!c.online}
                onClick={c.verify}
              >
                {audit ? '刷新核验' : '核验金蝶资料与风险'}
              </button>
              <button className="wo-btn" onClick={() => c.show('review')}>
                <ClipboardCheck size={14} />
                团队复核
              </button>
            </div>
            {c.step < 4 ? (
              <button
                className="wo-btn primary"
                onClick={() => c.jumpTo(c.step + 1)}
              >
                {c.step === 2 ? '查看分单与预算' : '核对创建'}
                <ArrowRight size={14} />
              </button>
            ) : kind ? (
              <button
                className="wo-btn primary"
                disabled={!ok || c.readonly}
                onClick={() => job.run('创建', c.create)}
              >
                创建 {check.plan.length} 张
                {kind === 'purchase'
                  ? '采购订单'
                  : kind === 'packaging'
                    ? '入库申请单'
                    : kind === 'subcontract'
                      ? '委外订单'
                      : '采购申请单'}
              </button>
            ) : (
              <button className="wo-btn primary" onClick={c.output}>
                导出线下申请
              </button>
            )}
          </div>
        </div>
      </Card>
    </>
  );
}
