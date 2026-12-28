import { lineAmount } from '../procurement/amounts';
import { useEffect, useRef, useState } from 'react';
import { Card, Table, Notice } from '../office/Common';
import { DataPane } from './DataPane';
import type { Desk } from './context';
import { by, sum } from './planning';
import { money } from '../procurement/model';
import { attachmentContent, encode } from './attachments';
import { snapshot } from '../office/files';
import type { Entry } from './catalog';
import type { Sheet } from '../office/files';
const printColumns = {
  序号: (v: Entry<'orders'>) => v.line,
  物料编码: (v: Entry<'orders'>) => v.item,
  规格: (v: Entry<'orders'>) => v.spec,
  数量: (v: Entry<'orders'>) => v.qty,
  单位: (v: Entry<'orders'>) => v.unit,
  含税单价: (v: Entry<'orders'>) => v.price,
  含税金额: (v: Entry<'orders'>) => lineAmount(v.qty, v.price),
  交期: (v: Entry<'orders'>) => v.due,
  收货仓库: (v: Entry<'orders'>) => v.warehouse,
  采购员: (v: Entry<'orders'>) => v.buyer,
  合同编号: (v: Entry<'orders'>) => v.contract,
};
function printSheet(rows: Entry<'orders'>[], style?: Entry<'print'>): Sheet {
  if (
    !rows.length ||
    new Set(
      rows.map((v) => JSON.stringify([v.org, v.supplier, v.bill, v.currency])),
    ).size > 1
  )
    throw Error('请选择同组织、币别、供应商、单号的分录');
  const order = rows[0];
  const columns = (
    style?.fields
      ? style.fields.split(/[,，、\s]+/)
      : Object.keys(printColumns).slice(0, 9)
  ) as (keyof typeof printColumns)[];
  if (
    columns.length < 2 ||
    columns.some((k) => !Object.hasOwn(printColumns, k)) ||
    new Set(columns).size !== columns.length
  )
    throw Error('列名无效或重复，请按说明设置模板');
  const end = columns.length - 1;
  return {
    name: style?.title || '采购订单',
    headerRow: 4,
    merges: [0, 1, 2, rows.length + 5, rows.length + 6, rows.length + 7].map(
      (r) => ({ s: { r, c: 0 }, e: { r, c: end } }),
    ),
    footerRows: 4,
    rows: [
      [style?.company || order.org],
      [style?.title || '采购订单'],
      [
        order.supplier +
          ' · ' +
          order.bill +
          ' · ' +
          order.date +
          ' · ' +
          order.currency,
      ],
      columns,
      ...rows.map((r) => columns.map((k) => printColumns[k](r))),
      [
        columns.includes('含税金额')
          ? '含税合计 ' +
            money(sum(rows, (v) => lineAmount(v.qty, v.price))) +
            ' ' +
            order.currency
          : '共 ' + rows.length + ' 行',
      ],
      [style?.terms || ''],
      [style?.sign || '采购方签章                         供方签章'],
      [style?.footer || ''],
    ],
  };
}
export default function PrintPanel({ c }: { c: Desk }) {
  const [id, choose] = useState(''),
    [logo, set] = useState(''),
    [error, fail] = useState(''),
    paper = useRef<HTMLDivElement>(null);
  const batches = by(c.data.orders, (r) =>
    JSON.stringify([r.org, r.supplier, r.bill, r.currency]),
  );
  const records = batches.get(id) ?? [...batches.values()][0] ?? [],
    order = records[0];
  const style = c.data.print.find((v) => v.supplier === order?.supplier);
  const image = c.book.files.find(
    (v) => v.id === style?.logo && v.kind === '公司标志',
  );
  useEffect(() => {
    let active = true;
    set('');
    fail('');
    if (style?.logo) {
      if (!image?.type.startsWith('image/'))
        fail('标志附件必须为已关联的 PNG 或 JPEG 文件');
      else
        void attachmentContent(image, c.gen).then(
          (v) => {
            if (active) set('data:' + image.type + ';base64,' + encode(v));
          },
          () => {
            if (active) fail('公司标志读取失败');
          },
        );
    }
    return () => {
      active = false;
    };
  }, [image, c.gen, style?.logo]);
  let preview: Sheet | undefined,
    warning = '';
  try {
    if (order) preview = printSheet(records, style);
  } catch (e) {
    warning = (e as Error).message;
  }
  const title =
    (c.demo ? '演练·' : '') +
    (style?.title || '采购订单') +
    ' ' +
    (order?.bill || '');
  return (
    <>
      <Card
        title="订单打印设计"
        sub={
          '在供应商打印模板中设置公司抬头、条款、签章、页脚与主题色。列顺序支持以下名称，用逗号隔开。' +
          Object.keys(printColumns).join('、')
        }
      >
        <DataPane c={c} topic="print" />
        <Table
          items={c.book.files.filter((v) => v.kind === '公司标志')}
          columns={['公司标志', '附件编号']}
          render={(v) => [v.name, v.id]}
        />
      </Card>
      <Card
        title="分供方打印预览"
        sub="PDF 保留标志和配色。Excel 按同一列顺序输出可编辑表单。请对照原单确认状态与价格。"
      >
        <div className="wo-row">
          <select
            className="wo-field"
            aria-label="打印订单"
            value={id || batches.keys().next().value || ''}
            onChange={(e) => choose(e.target.value)}
          >
            {[...batches].map(([k, [p]]) => (
              <option key={k} value={k}>
                {p.org} · {p.bill} / {p.supplier} · {p.status}
              </option>
            ))}
          </select>
          <button
            className="wo-btn"
            disabled={!preview}
            onClick={() => preview && c.output(title, [preview])}
          >
            订单 Excel
          </button>
          <button
            className="wo-btn primary"
            disabled={!preview || !!error || (!!style?.logo && !logo)}
            onClick={() =>
              c.job.run('生成 PDF', async () => {
                await document.fonts?.ready;
                return snapshot(title, paper.current, 'pdf');
              })
            }
          >
            导出 PDF
          </button>
          <button
            className="wo-btn"
            disabled={!preview}
            onClick={() => window.print()}
          >
            打印
          </button>
        </div>
        <Notice>{warning || error}</Notice>
        {preview ? (
          <div className="sp-paper-box">
            <div
              className="sp-paper"
              ref={paper}
              style={{
                borderTop:
                  '5px solid ' +
                  (style?.color === '绿色'
                    ? '#166450'
                    : style?.color === '灰色'
                      ? '#475569'
                      : '#174c79'),
              }}
            >
              {logo && <img alt="公司标志" src={logo} width={85} />}
              <strong>{preview.rows[0][0]}</strong>
              <h2>{preview.rows[1][0]}</h2>
              <p>{preview.rows[2][0]}</p>
              <table>
                <thead>
                  <tr>
                    {preview.rows[3].map((v) => (
                      <th key={String(v)}>{v}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {preview.rows.slice(4, -4).map((v, i) => (
                    <tr key={i}>
                      {v.map((value, index) => (
                        <td key={index}>{value}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
              {preview.rows.slice(-4).map(([v], i) => (
                <p key={i} style={{ whiteSpace: 'pre-wrap' }}>
                  {v}
                </p>
              ))}
              {c.demo && <b>演练文件 · 禁止用于真实业务</b>}
            </div>
          </div>
        ) : (
          <p className="wo-empty">请先在业务资料中选择采购执行并导入单据。</p>
        )}
      </Card>
    </>
  );
}
