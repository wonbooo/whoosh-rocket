import { type ReactNode } from 'react';
import {
  FileSpreadsheet,
  ClipboardList,
  CloudOff,
  ShieldCheck,
  FileCheck2,
  PackageOpen,
} from 'lucide-react';
import { lineAmount } from '../procurement/amounts';
import { normalizeAmount, type Answers } from './exercises';
import type { LessonId } from './course';

function Sheet({ headers, rows }: { headers: string[]; rows: ReactNode[][] }) {
  return (
    <div
      className="learn-table"
      role="region"
      aria-label="练习资料"
      tabIndex={0}
    >
      <table>
        <thead>
          <tr>
            {headers.map((label) => (
              <th key={label} scope="col">
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i}>
              {row.map((cell, j) => (
                <td key={j}>{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
const orders = [
  { vendor: '青禾瓷业', qty: 100, amount: 550, item: '杯子', month: '4 月' },
  { vendor: '南风制造', qty: 70, amount: 854, item: '杯子', month: '5 月' },
  { vendor: '云杉供应', qty: 120, amount: 360, item: '杯盖', month: '5 月' },
];
function ChartExample({ index, answers }: { index: number; answers: Answers }) {
  const key = index
    ? 'vendor'
    : answers.group === 'name'
      ? 'item'
      : answers.group === 'month'
        ? 'month'
        : answers.group === 'vendor'
          ? 'vendor'
          : undefined;
  const metric = index === 2 || answers.metric === 'amount' ? 'amount' : 'qty';
  const rows = new Map<string, number>();
  if (key)
    for (const row of orders)
      rows.set(row[key], (rows.get(row[key]) ?? 0) + row[metric]);
  const unit = metric === 'amount' ? '元' : '个';
  return (
    <>
      <div className="learn-source">
        <FileSpreadsheet size={17} />
        第二季度采购记录 · 模拟
      </div>
      {index === 0 && (
        <Sheet
          headers={['月份', '供应商', '物料', '数量（个）', '金额（元）']}
          rows={orders.map((o) => [o.month, o.vendor, o.item, o.qty, o.amount])}
        />
      )}
      {!index && key && (
        <p className="learn-caption" role="status">
          分成 {rows.size} 组 · {[...rows.keys()].join('、')}
        </p>
      )}
      {index > 0 && (
        <div
          className="learn-bars"
          aria-label="供应商对比图"
          aria-live="polite"
        >
          <b>
            采购{metric === 'amount' ? '金额' : '数量'}（{unit}）
          </b>
          {[...rows].map(([name, n]) => (
            <div key={name}>
              <span>{name}</span>
              <i aria-hidden>
                <i
                  style={{
                    width: (100 * n) / Math.max(...rows.values()) + '%',
                  }}
                />
              </i>
              <strong>
                {n} {unit}
              </strong>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
function Bad({ children }: { children: ReactNode }) {
  return <span className="learn-invalid">{children}</span>;
}
export default function Example({
  id,
  index,
  answers,
  passed,
}: {
  id: LessonId;
  index: number;
  answers: Answers;
  passed: boolean;
}) {
  const amount = Number(normalizeAmount(answers.price || ''));
  if (id === 'order' && index < 2)
    return (
      <>
        <div className="learn-source">
          <PackageOpen size={18} /> 华东仓 · T-101 陶瓷杯 350 ml
        </div>
        <div className="learn-stock">
          <div>
            活动需求
            <strong>
              20 <small>个</small>
            </strong>
          </div>
          <div>
            仓库账面
            <strong>
              12 <small>个</small>
            </strong>
          </div>
          <div>
            已预留
            <strong>
              4 <small>个</small>
            </strong>
          </div>
        </div>
        <div className="learn-units" aria-label="12 个杯子中最后 4 个已预留">
          {Array.from({ length: 12 }, (_, i) => (
            <span aria-hidden key={i} className={i >= 8 ? 'reserved' : ''} />
          ))}
        </div>
        <p className="learn-caption">
          <i /> {index || passed ? '可用 8 个' : '可以用'}
          <i className="reserved" /> 已预留 4 个
        </p>
      </>
    );
  if (id === 'order')
    return (
      <>
        <div className="learn-source">
          <ClipboardList size={17} />
          供应商报价单 · S-02 青禾瓷业
        </div>
        <Sheet
          headers={['物料编码', '名称及规格', '采购数量', '含税单价']}
          rows={[['T-101', '陶瓷杯 350 ml', '12 个', '6.50 元 / 个']]}
        />
        {index === 3 && (
          <div className="learn-caption" role="status">
            {passed ? <b>预检通过</b> : <Bad>阻止 · 请核对含税单价</Bad>}
            <span>
              本次合计{' '}
              {Number.isFinite(amount) && amount > 0 && amount < 1e8
                ? lineAmount(12, amount).toFixed(2) + ' 元'
                : '待计算'}
            </span>
          </div>
        )}
      </>
    );
  if (id === 'excel')
    return (
      <>
        <div className="learn-source">
          <FileSpreadsheet size={17} />
          活动采购.xlsx · 第一张表预览
        </div>
        <Sheet
          headers={['行', '物料编码', '物料名称', '数量', '单位']}
          rows={[
            [
              1,
              index > 1 || (index === 1 && passed) ? (
                '00123'
              ) : index === 1 ? (
                <Bad>123</Bad>
              ) : (
                '123'
              ),
              '杯子',
              12,
              '个',
            ],
            [
              2,
              '00124',
              '杯盖',
              index === 2 && passed ? 6 : <Bad>空白</Bad>,
              '个',
            ],
          ]}
        />
        <p className="learn-caption">
          原始清单 · 00123 杯子 12 个，00124 杯盖 6 个
        </p>
      </>
    );
  if (id === 'receipt')
    return (
      <>
        <div className="learn-source">
          {index === 2 ? <FileCheck2 size={18} /> : <CloudOff size={18} />}
          {index === 2
            ? '模拟原单 PO-07 · 已创建，未提交'
            : '模拟批次 07 · 创建后网络中断'}
        </div>
        {index === 2 ? (
          <Sheet
            headers={['来源', '供应商', '物料', '数量', '仓库']}
            rows={['本机记录', '原单'].map((source) => [
              source,
              '青禾瓷业',
              'T-101',
              '12 个',
              '华东仓',
            ])}
          />
        ) : (
          <>
            <p>青禾瓷业 · T-101 陶瓷杯 · 12 个 · 华东仓</p>
            <p className="learn-caption">
              <Bad>待核实</Bad>还没收到系统的处理结果
            </p>
          </>
        )}
      </>
    );
  if (id === 'statement')
    return (
      <>
        <div className="learn-source">
          <FileCheck2 size={17} /> 青禾瓷业 · 当月对账单
        </div>
        <Sheet
          headers={['凭证号', '业务', '我方（元）', '供方（元）', '差异（元）']}
          rows={[
            [
              'IN-10',
              '入库',
              '550',
              '560',
              index === 2 || (index === 1 && passed) ? '−10' : '待算',
            ],
            ['AP-7', '应付', '550', '—', '—'],
          ]}
        />
        <p className="learn-caption">差异 = 我方金额 − 供方金额</p>
      </>
    );
  if (id === 'chart') return <ChartExample index={index} answers={answers} />;
  return (
    <>
      <div className="learn-source">
        <ShieldCheck size={17} />
        模拟开通通知 · 仅供练习
      </div>
      {index === 0 ? (
        <Sheet
          headers={['公司名称', '账套 ID', '用户名']}
          rows={[['示例商贸公司', 'TEST-01', 'sample02']]}
        />
      ) : index === 1 ? (
        <Sheet
          headers={['负责区域', '当前组织']}
          rows={[['华东分部', <Bad>华北分部</Bad>]]}
        />
      ) : (
        <p>本次任务 · 查看库存并导出报表，暂时不需要创建或修改单据。</p>
      )}
    </>
  );
}
