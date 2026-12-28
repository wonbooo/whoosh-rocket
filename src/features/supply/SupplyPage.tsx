import { lazy, Suspense, useMemo } from 'react';
import { Link } from 'react-router-dom';
import {
  ClipboardList,
  Database,
  ArrowRight,
  FlaskConical,
  ReceiptText,
  CalendarRange,
  Warehouse,
  Truck,
  ChartNoAxesCombined,
  Handshake,
} from 'lucide-react';
import { Page, Card, Notice, Table } from '../office/Common';
import { useDesk, type Desk } from './context';
import { supplyLoad } from './store';
import { Library } from './DataPane';
import { keys } from './catalog';
import { buildPlan, standard } from './planning';
import { tracking } from './business';
import './supply.css';

const Planning = lazy(() =>
  import('./PlanPanel').then((v) => ({ default: v.Planning })),
);
const Inquiry = lazy(() => import('./Inquiry'));
const Execution = lazy(() =>
  import('./Execution').then((v) => ({ default: v.Execution })),
);
const Suppliers = lazy(() =>
  import('./PartnerPanels').then((v) => ({ default: v.Suppliers })),
);
const Statements = lazy(() =>
  import('./PartnerPanels').then((v) => ({ default: v.Statements })),
);
const Rules = lazy(() =>
  import('./RulePanel').then((v) => ({ default: v.Rules })),
);
const Watch = lazy(() =>
  import('./RulePanel').then((v) => ({ default: v.Watch })),
);
const Analysis = lazy(() =>
  import('./Analysis').then((v) => ({ default: v.Analysis })),
);
const Journal = lazy(() =>
  import('./Journal').then((v) => ({ default: v.Journal })),
);
const Files = lazy(() =>
  import('./Journal').then((v) => ({ default: v.Files })),
);
const Print = lazy(() => import('./PrintPanel'));
const Sandbox = lazy(() => import('./Sandbox'));
const modules = [
  ['plan', '滚动计划', CalendarRange, '按需求试算缺口、比较方案并分配供应商'],
  ['stock', '库存优化', Warehouse, '调拨、物料替代与呆滞处理'],
  ['inquiry', '询价与定标', Handshake, '逐家发询价表，跟踪多轮报价'],
  ['execute', '交付与变更', Truck, '记录承诺，核对订单变更'],
  ['partners', '供方风险', ChartNoAxesCombined, '绩效排名、风险与整改'],
  ['statements', '月度对账', ReceiptText, '逐笔核对供应商回单'],
  [
    'analysis',
    '经营核对',
    ChartNoAxesCombined,
    '指标依据、经营归因、采购员绩效与到仓成本',
  ],
  ['rules', '采购规则', ClipboardList, '设定阈值、动作并试运行'],
  ['watch', '变动订阅', ChartNoAxesCombined, '比较库存、订单和价格的变动'],
  [
    'calendar',
    '日历与时间轴',
    CalendarRange,
    '倒排计划、核对承诺、追踪订单全流程',
  ],
  ['print', '打印模板', ReceiptText, '设计供方专属表头、条款、列和签章'],
  ['files', '附件与知识库', Database, '保存合同、质检凭证与采购经验'],
  ['sandbox', '流程演练', FlaskConical, '模拟审批、断网和核单'],
  ['data', '业务资料', Database, '维护模板、来源与常用操作'],
  ['log', '处理记录', ClipboardList, '追溯经办、版本与依据'],
] as const;
export default function SupplyPage({ id }: { id?: string }) {
  const c = useDesk(),
    { job } = c;
  const locked = c.hasPendingData;
  const active = modules.find((t) => t[0] === id);
  const url = '/work/supply';
  return (
    <Page
      title={active?.[1] || '供应与履约'}
      sub={
        active?.[3] || '从滚动计划到结算，按业务日 ' + c.day + ' 处理采购任务。'
      }
      offlineHint={false}
      action={
        <div className="wo-row">
          <button
            className="wo-btn"
            data-guide="demo-toggle"
            aria-pressed={c.demo}
            disabled={locked || !!job.busy || !c.ready || c.busy}
            onClick={() => c.switchDemo()}
          >
            <FlaskConical size={15} />
            {c.demo ? '退出演练' : '进入演练'}
          </button>
          <Link to="/orders" className="wo-btn">
            下单中心
            <ArrowRight size={14} />
          </Link>
        </div>
      }
    >
      {c.ask.dialog}
      <div className="sp-desk" data-help-screen={c.demo ? 'demo' : 'supply'}>
        {active && (
          <nav className="sp-nav" aria-label="供应与履约">
            <Link to={url}>总览</Link>
            {modules.map(([key, name, Icon]) => (
              <Link
                key={key}
                title={name}
                aria-current={key === id ? 'page' : undefined}
                to={url + '/' + key}
              >
                <Icon size={15} />
                {name}
              </Link>
            ))}
          </nav>
        )}
        {locked && (
          <Notice tone="info">
            业务资料尚未确认。请先保存或取消当前编辑，再切换资料表或演练模式。
          </Notice>
        )}
        <div className="sp-strip">
          <span>
            {c.demo
              ? '演练模式 · 模拟数据与正式记录隔离，禁止转正式单据'
              : c.online
                ? '本机账套 · ' + c.org + ' / ' + c.actor
                : '离线工作区 · 本次会话有效，切换账号前请导出'}
          </span>
          {c.demo && (
            <button
              className="wo-btn sm"
              disabled={locked || c.busy || !!job.busy}
              onClick={async () => {
                if (
                  await c.ask.confirm(
                    '本次练习的修改和模拟记录都会清空，原工作区不受影响。',
                    '重置演练？',
                    '确认重置',
                  )
                )
                  c.switchDemo(true);
              }}
            >
              重置演练
            </button>
          )}
          {job.busy && (
            <span>
              {job.progress || job.busy}{' '}
              {job.progress && (
                <button className="wo-btn sm" onClick={job.stop}>
                  取消
                </button>
              )}
            </span>
          )}
        </div>
        <Notice>{c.error || job.error}</Notice>
        {c.error && (
          <button
            className="wo-btn"
            onClick={() => job.run('重载', () => supplyLoad(true))}
          >
            重新载入本机记录
          </button>
        )}
        {c.ready && (
          <Suspense
            fallback={<div className="wo-empty">正在打开业务资料…</div>}
          >
            <div className="sp-stack" key={String(c.demo) + c.gen}>
              <Body id={id} c={c} />
            </div>
          </Suspense>
        )}
      </div>
    </Page>
  );
}
function Body({ c, id }: { c: Desk; id?: string }) {
  if (id === 'analysis') return <Analysis c={c} />;
  if (id === 'rules') return <Rules c={c} />;
  if (id === 'watch') return <Watch c={c} />;
  if (id === 'calendar') return <Journal c={c} />;
  if (id === 'files') return <Files c={c} />;
  if (id === 'print') return <Print c={c} />;
  if (id === 'sandbox') return <Sandbox c={c} />;
  if (id === 'data') return <Library c={c} />;
  if (id === 'plan' || id === 'stock')
    return <Planning c={c} warehouse={id === 'stock'} />;
  if (id === 'inquiry') return <Inquiry c={c} />;
  if (id === 'execute') return <Execution c={c} />;
  if (id === 'partners') return <Suppliers c={c} />;
  if (id === 'statements') return <Statements c={c} />;
  if (id === 'log')
    return (
      <Card title="本机处理历史">
        <Table
          items={c.book.events}
          columns={['时间', '经办人', '环节', '编号', '摘要', '状态', '依据']}
          render={(e) => [
            new Date(e.at).toLocaleString(),
            e.by,
            e.kind,
            e.ref,
            e.title,
            e.status,
            e.memo,
          ]}
        />
      </Card>
    );
  return <Overview c={c} />;
}
function Overview({ c }: { c: Desk }) {
  const { book, day } = c;
  const loaded = keys.filter((k) => c.data[k].length).length;
  const stats = useMemo(() => {
    const plan = buildPlan(book, day, standard);
    const orders = tracking(book, day).filter((t) => t.active);
    const open = [
      ...book.data.remedy,
      ...book.data.cases,
      ...book.data.disposal,
    ].filter((t) => t.state !== '已完成');
    const known = plan.filter((t) => !t.problems.length);
    const delayed = orders.filter((t) => t.due < day || t.due > t.v.due);
    return [
      [
        '需补货',
        known.length ? known.filter((t) => t.qty > 0).length : undefined,
        known.length ? '组 · 默认 14 天计划' : '请先核对库存与耗用',
        'plan',
      ],
      [
        '资料待核',
        plan.length ? plan.length - known.length : undefined,
        plan.length ? '组 · 暂停试算' : '尚无库存底表',
        'plan',
      ],
      [
        '交期延误',
        book.data.orders.length ? delayed.length : undefined,
        book.data.orders.length ? '行 · 逾期或承诺推迟' : '尚无采购执行资料',
        'execute',
      ],
      [
        '跟进事项',
        open.length,
        open.filter((t) => t.due < day).length + ' 项已逾期 · 整改、差异和处置',
        'calendar',
      ],
    ] as const;
  }, [book, day]);
  return (
    <>
      {loaded > 0 && (
        <section aria-label="本机资料概览" className="sp-focus">
          {stats.map(([name, count, info, path]) => (
            <Link key={name} to={'/work/supply/' + path}>
              <div>
                {name}
                <ArrowRight size={15} />
              </div>
              <strong>{count ?? '—'}</strong>
              <small>{info}</small>
            </Link>
          ))}
        </section>
      )}
      <div className="sp-highlight">
        <div className="wo-row spread">
          <h3>
            {c.demo
              ? '从陶瓷水杯订单的交付延期开始演练'
              : '先核对资料，再生成计划'}
          </h3>
          <span>
            本机已准备 {loaded} / {keys.length} 类资料
          </span>
        </div>
        <p>
          {c.demo
            ? '在滚动计划里查看华东仓何时缺货，再到库存优化试算从华北仓调拨。月度对账中另有一笔回单价差等你核实。'
            : '首次使用可先进入演练。正式使用时，导入库存底表、每日消耗和采购执行，核对货主、单位及覆盖期。只有你主动操作才会查询金蝶。'}
        </p>
        {!loaded && (
          <Link className="wo-btn primary" to="/work/supply/data">
            维护资料 <ArrowRight size={14} />
          </Link>
        )}
      </div>
      <nav className="sp-grid" aria-label="供应与履约">
        {modules.map(([key, name, Icon, note]) => (
          <Link
            key={key}
            aria-label={name}
            to={'/work/supply/' + key}
            className="sp-module"
          >
            <Icon size={21} />
            <h3>{name}</h3>
            <p>{note}</p>
            <ArrowRight className="sp-arrow" size={16} />
          </Link>
        ))}
      </nav>
    </>
  );
}
