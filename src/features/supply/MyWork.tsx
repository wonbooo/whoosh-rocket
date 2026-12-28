import { useMemo } from 'react';
import type { Book } from './records';
import { Link } from 'react-router-dom';
import { useSupply } from './store';
import { watchChanges } from './rules';
import { tracking, bidding } from './business';
import { risks } from './suppliers';
import { buildPlan, standard } from './planning';
import { Card, Table } from '../office/Common';
export default function MyWork({
  role,
  day,
  filter,
}: {
  role: string;
  day: string;
  filter: string;
}) {
  const c = useSupply();
  const focus = useMemo(
    () => (c.ready && !c.demo ? taskRows(c.book, day, role, filter) : []),
    [c.ready, c.demo, c.book, day, role, filter],
  );
  if (!c.ready || c.demo)
    return (
      <Link to="/work/supply" className="wo-btn sm">
        {c.demo ? '供应演练中，查看或退出' : '打开供应与履约'}
      </Link>
    );
  return (
    <Card
      title={role + ' · ' + filter + ' ' + focus.length}
      action={
        <Link className="wo-btn sm" to="/work/supply/data">
          更新业务资料
        </Link>
      }
      sub="仅按本机已载入的供应资料汇总，不主动查询账套。"
    >
      <Table
        items={focus}
        size={5}
        columns={['日期', '业务事项', '来源', '处理']}
        render={(t) => [
          t.due,
          t.name,
          t.origin,
          <Link className="wo-btn sm" to={'/work/supply/' + t.path}>
            查看
          </Link>,
        ]}
      />
    </Card>
  );
}
function taskRows(b: Book, day: string, role: string, filter: string) {
  const tasks: {
    name: string;
    due: string;
    path: string;
    origin: string;
    done: boolean;
  }[] = [];
  const add = (
    who: string,
    name: string,
    due: string,
    path: string,
    origin: string,
    done = false,
  ) => {
    if (who.includes(role) || role === '管理层')
      tasks.push({ name, due, path, origin, done });
  };
  if (['仓库人员', '采购员', '管理层', '销售人员'].includes(role))
    for (const p of buildPlan(b, day, standard)) {
      if (p.qty || p.problems.length)
        add(
          role,
          p.problems[0] || '需补 ' + p.qty + ' ' + p.r.unit,
          p.atRisk || p.end,
          'plan',
          p.r.item + ' · ' + p.r.warehouse,
        );
    }
  for (const t of tracking(b, day))
    if (t.active)
      add(
        '采购员 仓库人员 销售人员 采购主管',
        t.risk || '应到未入库 ' + t.v.pending,
        t.due,
        'execute',
        t.v.bill + ' · ' + t.v.item,
      );
  for (const v of bidding(b, day).rows)
    if (v.issues.length)
      add(
        '采购员 采购主管',
        v.issues.join('、'),
        v.v.until,
        'inquiry',
        v.v.enquiry + ' · ' + v.v.supplier,
      );
  for (const v of b.data.remedy)
    add(
      '采购员 质量人员 采购主管',
      v.risk,
      v.due,
      'partners',
      v.supplier + ' · ' + v.assignee,
      v.state === '已完成',
    );
  for (const v of b.data.cases)
    add(
      '财务人员 采购员',
      v.difference,
      v.due,
      'statements',
      v.doc + ' · ' + v.assignee,
      v.state === '已完成',
    );
  for (const v of b.data.disposal)
    add(
      '仓库人员 采购主管',
      v.method,
      v.due,
      'stock',
      v.item + ' · ' + v.assignee,
      v.state === '已完成',
    );
  for (const v of b.data.ledger)
    if (v.kind === '应付' && v.due)
      add(
        '财务人员',
        '核实付款计划',
        v.due,
        'calendar',
        v.doc + ' · ' + v.supplier,
      );
  if (['采购主管', '管理层', '质量人员'].includes(role))
    for (const v of risks(b, day))
      add(
        role,
        v.code + ' · ' + v.reason,
        '',
        'partners',
        v.supplier + ' · ' + v.item,
      );
  for (const v of watchChanges(b, day))
    if (v.hit)
      add(role, v.label + ' 变化', day, 'watch', v.before + ' → ' + v.value);
  return tasks
    .filter(
      (t) =>
        filter === '全部' ||
        (!t.done &&
          (filter === '待处理' ||
            (filter === '今天到期' ? t.due === day : !!t.due && t.due < day))),
    )
    .sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999'));
}
