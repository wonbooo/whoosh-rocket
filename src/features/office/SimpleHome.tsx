import { Link } from 'react-router-dom';
import { ArrowUpRight } from 'lucide-react';
import HomeWelcome from '../guide/HomeWelcome';
import HomeSummary from './HomeSummary';
import { editOffice } from './book';
const tasks = [
  ['我要下单', '/orders', '采购订单和申请'],
  ['我要查库存', '/work/availability', '可用量和预留'],
  ['我要查价格', '/work/price', '历史成交价'],
  ['我要催货', '/work/supply/execute', '到货与供方承诺'],
  ['我要对账', '/work/supply/statements', '供应商对账'],
  ['我要看报表', '/work/reports', '经营和采购报表'],
  ['我的待办', '/work/todos', '跟进到期事项'],
  ['历史记录', '/batches', '回执和未决批次'],
];
export default function SimpleHome({ pending }: { pending: number }) {
  return (
    <div className="wo-wrap" data-help-screen="home-simple">
      <div className="wo-row spread">
        <h1 className="wo-title">采购工作台</h1>
        <button
          className="wo-btn"
          onClick={() =>
            editOffice((b) => {
              b.simple = false;
            })
          }
        >
          查看全部功能
        </button>
      </div>
      <HomeWelcome />
      <div className="mg-cardgrid" data-guide="simple-tasks">
        {tasks.map(([title, path, note]) => (
          <Link className="mg-route justify-between" key={path} to={path}>
            <span>
              <strong>{title}</strong>
              <small>{note}</small>
            </span>
            <ArrowUpRight size={17} />
          </Link>
        ))}
      </div>
      <HomeSummary pending={pending} />
    </div>
  );
}
