import { lazy, Suspense, useState } from 'react';
import { Link } from 'react-router-dom';
import { BriefcaseBusiness, ArrowUpRight } from 'lucide-react';
import { roles } from './records';
import { editOffice, useOffice } from '../office/book';
import { lastEvent, overDue } from './cases';
import './management.css';
const shortcuts: Record<(typeof roles)[number], string[][]> = {
  通用: [],
  销售人员: [
    ['客户订单', '查询销售交付与剩余量', 'insight/sales'],
    ['销售缺口', '查看明确需求与缺料', 'supply/plan'],
    ['预计到货', '核对供应商交期', 'supply/execute'],
    ['库存可用', '核实货主与可用量', 'availability'],
    ['往来余额', '到期回款与欠款', 'insight/receivable'],
    ['客户跟进', '登记待办', 'todos'],
  ],
  采购员: [
    ['到期未收', '先核对欠货分录', 'insight/arrivals?overdue=1'],
    ['待下单', '请购申请与转单量', 'insight/requests'],
    ['登记催货', '供应商承诺与交期', 'follow'],
    ['询价比价', '比较报价及运费', 'quotes'],
    ['计划补货', '核实可用、消耗和在途', 'replenishment'],
    ['采购核对', '从申请到付款', 'matching'],
  ],
  采购主管: [
    ['采购支出', '看供应商集中度', 'insight/spend'],
    ['降本目标', '同口径拆分量价影响', 'cost'],
    ['交付风险', '检查欠货及承诺', 'supplierRisk'],
    ['供方管理', '准入、整改与索赔', 'vendors'],
    ['团队进展', '分派与复核', 'team'],
    ['经营报告', '查看关键变化', 'reports'],
  ],
  仓库人员: [
    ['今日收货', '核对预计到货', 'insight/arrivals'],
    ['待入库', '按收料日定位滞留', 'insight/receipts'],
    ['库存待核', '核对实际可用量', 'accuracy?scene=biz-stock-check'],
    ['批次效期', '临期与已过期', 'insight/expiry'],
    ['呆滞库存', '核对库龄分层', 'aging'],
    ['盘点差异', '实盘、账面及盈亏', 'business/counting'],
  ],
  财务人员: [
    ['应付款', '查看付款计划', 'insight/payable'],
    ['应收款', '回款计划与逾期', 'insight/receivable'],
    ['资金净额', '按币别对照', 'maturities'],
    ['票款差异', '红票、退料与预付', 'matching'],
    ['报表核对', '比对独立标准明细', 'accuracy'],
    ['凭证检查', '核对过账与科目', 'business/vouchers'],
  ],
  质量人员: [
    ['检验任务', '核对来料与检验进度', 'business/inspection'],
    ['不合格', '供应商检验合格率', 'insight/quality'],
    ['采购退料', '复发与原因', 'insight/returns'],
    ['批次追溯', '收发与效期', 'business/movement'],
    ['整改索赔', '记录处置与改善结果', 'vendors'],
    ['异常复核', '回读处理结果', 'cases'],
  ],
  管理层: [
    ['经营简报', '趋势与行动建议', 'reports'],
    ['采购成本', '量价、税费与节省', 'cost'],
    ['资金安排', '应收应付分币对照', 'maturities'],
    ['库存占用', '库龄、呆滞与金额', 'aging'],
    ['风险清单', '责任人及逾期事项', 'cases'],
    ['团队协作', '查看执行进度', 'team'],
  ],
};
const MyWork = lazy(() => import('../supply/MyWork'));
export default function RoleHome({ day }: { day: string }) {
  const { book, ready } = useOffice();
  const role = book.role ?? '通用';
  const [config, setConfig] = useState(false);
  const layout = book.desk?.[role] ?? {
    order: [],
    hidden: [],
    filter: '待处理' as const,
  };
  const defaults = shortcuts[role].map((v) => v[2]);
  const active = [...new Set([...layout.order, ...defaults])].flatMap((path) =>
    shortcuts[role].filter((v) => v[2] === path),
  );
  const update = (patch: Partial<typeof layout>) =>
    editOffice((b) => {
      b.desk = { ...b.desk, [role]: { ...layout, ...patch } };
    });
  const open = (book.cases ?? []).filter(
    (c) => lastEvent(c).state !== '已关闭',
  );
  return (
    <div className="wo-stack" data-guide="home-role">
      <div className="wo-row spread">
        <div className="wo-row">
          <label className="wo-row text-sm">
            <BriefcaseBusiness size={16} />
            岗位视图
            <select
              className="wo-field"
              value={role}
              disabled={!ready}
              onChange={(e) => {
                const r = roles.find((v) => v === e.target.value);
                editOffice((b) => {
                  b.role = r;
                });
              }}
            >
              {roles.map((r) => (
                <option key={r}>{r}</option>
              ))}
            </select>
          </label>
          {role === '通用' ? (
            <span className="wo-sub">选岗位，显示常用任务</span>
          ) : (
            <span className="wo-sub">只调整快捷入口，数据权限保持不变</span>
          )}
        </div>
        <Link className="wo-btn sm" to="/work/cases">
          未关闭异常 {open.length} · 逾期{' '}
          {open.filter((c) => overDue(c, day)).length}
          <ArrowUpRight size={13} />
        </Link>
      </div>
      {role !== '通用' && (
        <>
          <div className="wo-row">
            <button
              className="wo-btn sm"
              aria-expanded={config}
              onClick={() => setConfig(!config)}
            >
              自定义岗位布局
            </button>
            <select
              className="wo-field"
              aria-label="岗位任务筛选"
              value={layout.filter}
              onChange={(e) =>
                update({ filter: e.target.value as typeof layout.filter })
              }
            >
              {['全部', '待处理', '今天到期', '已逾期'].map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </div>
          {config && (
            <div className="wo-row">
              {active.map(([n, , p], i) => (
                <span key={p}>
                  <label>
                    <input
                      type="checkbox"
                      checked={!layout.hidden.includes(p)}
                      onChange={(e) =>
                        update({
                          hidden: e.target.checked
                            ? layout.hidden.filter((t) => t !== p)
                            : [...layout.hidden, p],
                        })
                      }
                    />{' '}
                    {n}
                  </label>
                  <button
                    className="wo-btn sm"
                    disabled={!i}
                    onClick={() =>
                      update({
                        order: [
                          p,
                          ...active.map((v) => v[2]).filter((t) => t !== p),
                        ],
                      })
                    }
                  >
                    置顶
                  </button>
                </span>
              ))}
              <button
                className="wo-btn"
                onClick={() =>
                  update({ order: [], hidden: [], filter: '待处理' })
                }
              >
                恢复默认
              </button>
            </div>
          )}
          <Suspense fallback={null}>
            <MyWork role={role} day={day} filter={layout.filter} />
          </Suspense>
        </>
      )}
      {role !== '通用' && (
        <div className="mg-cardgrid">
          {active
            .filter(([, , p]) => !layout.hidden.includes(p))
            .map(([name, sub, path]) => (
              <Link
                key={path}
                className="mg-route justify-between"
                to={
                  '/work/' + path + (name === '今日收货' ? '?due=' + day : '')
                }
              >
                <span>
                  <strong>{name}</strong>
                  <small>{sub}</small>
                </span>
                <ArrowUpRight size={16} />
              </Link>
            ))}
        </div>
      )}
    </div>
  );
}
