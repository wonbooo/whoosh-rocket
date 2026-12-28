import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Card, Table, Notice } from '../office/Common';
import { Field, Pick } from '../management/Kit';
import { DataPane } from './DataPane';
import { calendar, timeline } from './timeline';
import type { Desk } from './context';
import { attach, attachmentContent } from './attachments';
import { download } from '../office/files';
import { shift } from '../procurement/model';
export function Journal({ c }: { c: Desk }) {
  const [month, set] = useState(c.day.slice(0, 7)),
    [date, pick] = useState(''),
    [name, kind] = useState(''),
    [id, select] = useState('');
  const events = calendar(c.book, c.day);
  const visible = events.filter(
    (e) => e.date.startsWith(month) && (!name || e.kind === name),
  );
  const first = month + '-01',
    start = shift(
      first,
      -((new Date(first + 'T00:00:00Z').getUTCDay() + 6) % 7),
    );
  const rows = timeline(c.book, id || c.data.orders[0]?.id);
  return (
    <>
      <Card
        title="采购日历"
        sub="计划下单按最近一次保存的非模拟版本倒排。付款按应付到期日期提示，需核实已付余额。"
        action={
          <button
            className="wo-btn"
            onClick={() =>
              c.output(month + ' 采购日历', [
                {
                  name: '日历',
                  rows: [
                    ['日期', '事件', '关联单号', '事项', '来源'],
                    ...visible.map((v) => [
                      v.date,
                      v.kind,
                      v.ref,
                      v.detail,
                      v.source,
                    ]),
                  ],
                },
              ])
            }
          >
            导出当前日历
          </button>
        }
      >
        <div className="wo-row">
          <Field
            name="月份"
            type="month"
            value={month}
            change={(v) => {
              if (/^\d{4}-\d{2}$/.test(v)) {
                set(v);
                pick('');
              }
            }}
          />
          <Pick
            name="类型"
            items={['', ...new Set(events.map((t) => t.kind))]}
            value={name}
            change={(v) => {
              kind(v);
              pick('');
            }}
          />
          <button
            className="wo-btn sm"
            onClick={() => {
              set(c.day.slice(0, 7));
              pick(c.day);
            }}
          >
            今天
          </button>
          <button className="wo-btn sm" onClick={() => pick('')}>
            全月
          </button>
        </div>
        <div className="sp-calendar">
          {[...'一二三四五六日'].map((w) => (
            <b key={w}>{w}</b>
          ))}
          {Array.from({ length: 42 }, (_, i) => {
            const d = shift(start, i),
              list = visible.filter((t) => t.date === d);
            return (
              <button
                key={d}
                aria-label={d + ' ' + list.length + ' 项'}
                disabled={!d.startsWith(month)}
                onClick={() => pick(d === date ? '' : d)}
                aria-pressed={date === d}
              >
                <strong>
                  {d.slice(8)} {d === c.day ? '今天' : ''}
                </strong>
                {list.length > 0 && (
                  <span>
                    {list[0].kind} · {list.length}
                  </span>
                )}
              </button>
            );
          })}
        </div>
        <Table
          items={date ? visible.filter((v) => v.date === date) : visible}
          columns={['日期', '类型', '编号', '内容', '查看']}
          render={(v) => [
            v.date,
            v.kind,
            v.ref,
            v.detail,
            <Link to={'/work/supply/' + v.path} className="wo-btn sm">
              处理
            </Link>,
          ]}
        />
      </Card>
      <Card
        title="采购执行时间轴"
        sub="按组织、原单和分录匹配。无原单关系的同品询价仅供参考。"
      >
        <select
          className="wo-field"
          aria-label="追踪采购单"
          value={id || c.data.orders[0]?.id || ''}
          onChange={(e) => select(e.target.value)}
        >
          {c.data.orders.map((v) => (
            <option key={v.id} value={v.id}>
              {v.org} · {v.bill} / {v.line} · {v.item}
            </option>
          ))}
        </select>
        <div className="sp-timeline">
          {rows.map((v, i) => (
            <Link to={'/work/supply/' + v.path} key={i}>
              <time>{v.date}</time>
              <b>
                {v.kind} · {v.ref}
              </b>
              <span>{v.detail}</span>
              <small>{v.source}</small>
            </Link>
          ))}
        </div>
      </Card>
    </>
  );
}
export function Files({ c }: { c: Desk }) {
  const [ref, set] = useState(''),
    [kind, select] = useState('合同'),
    [file, pick] = useState<File>(),
    [text, find] = useState('');
  return (
    <>
      <Card
        title="关联单据附件"
        sub="文件在本机按账号和组织保存。支持 8 MB 以内的 PDF、Excel、PNG、JPEG、TXT 和 CSV，下载前自动核对内容。"
      >
        <div className="wo-row">
          <Field name="订单、合同或凭证编号" value={ref} change={set} />
          <Pick
            name="分类"
            items={[
              '合同',
              '报价单',
              '沟通依据',
              '质检报告',
              '送货单',
              '公司标志',
              '其他',
            ]}
            value={kind}
            change={select}
          />
          <input
            type="file"
            aria-label="选择附件"
            accept=".pdf,.xlsx,.png,.jpg,.jpeg,.txt,.csv"
            onChange={(e) => pick(e.target.files?.[0])}
          />
          <button
            className="wo-btn primary"
            disabled={!file || !ref.trim()}
            onClick={() =>
              c.job.run(
                '保存附件',
                async () => {
                  if (file) await attach(c, file, ref, kind);
                  pick(undefined);
                },
                '附件已关联',
              )
            }
          >
            关联附件
          </button>
        </div>
        <Field name="筛选单据编号、文件名或经办人" value={text} change={find} />
        <Table
          items={c.book.files.filter((v) =>
            [v.ref, v.name, v.by].join(' ').includes(text),
          )}
          columns={[
            '单据',
            '分类',
            '文件名',
            '大小',
            '经办',
            '日期',
            '编号',
            '操作',
          ]}
          render={(v) => [
            v.ref,
            v.kind,
            v.name,
            Math.ceil(v.size / 1024) + ' KB',
            v.by,
            v.at.slice(0, 10),
            v.id,
            <button
              className="wo-btn sm"
              onClick={() =>
                c.job.run('读取附件', async () =>
                  download(
                    v.name,
                    new Blob([await attachmentContent(v, c.gen)], {
                      type: v.type,
                    }),
                    c.gen,
                  ),
                )
              }
            >
              核对并另存为
            </button>,
          ]}
        />
      </Card>
      <Notice tone="info">
        知识库可按物料、供应商、标题或标签检索。支持下载模板、批量导入和常用筛选。
      </Notice>
      <DataPane c={c} topic="knowledge" opened />
    </>
  );
}
