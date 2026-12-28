import { practiceTitle, practiceSheets } from '@/lib/practiceExcel';
import { useState } from 'react';
import { Card, Notice, Table } from '../office/Common';
import { cleanName, download, excelBytes } from '../office/files';
import { Field } from '../management/Kit';
import { row, shift } from '../procurement/model';
import { DataPane } from './DataPane';
import { bidding, rfqSheets } from './business';
import { by } from './planning';
import { entry, journal } from './records';
import type { Desk } from './context';
import Distribute from './Distribute';
export default function Inquiry({ c }: { c: Desk }) {
  const [filter, pick] = useState(''),
    [id, set] = useState(''),
    [vendors, put] = useState(''),
    [warehouse, wh] = useState(''),
    [buyer, who] = useState(c.actor);
  const { rows, extras } = bidding(c.book, c.day);
  const list = rows.filter((x) => x.v.enquiry.includes(filter)),
    active = list.find((x) => x.v.id === id) ?? list[0];
  const selected = active?.v;
  const outgoing = list
    .filter(
      (x) => x.v.enquiry === selected?.enquiry && x.v.round === selected.round,
    )
    .map((x) => x.v);
  const packages = by(outgoing, (v) => v.supplier);
  const scope = selected?.enquiry + ' 第 ' + selected?.round + ' 轮';
  const quotes = c.data.quotes.filter(
    (v) => v.enquiry === selected?.enquiry && v.round === selected.round,
  );
  const exportAll = () =>
    c.job.start('生成分供方询价文件', async (signal, progress, guard) => {
      const { zipSync } = await import('fflate');
      const files: Record<string, Uint8Array> = {};
      let i = 0;
      for (const [supplier, lines] of packages) {
        guard();
        progress('生成第 ' + ++i + ' / ' + packages.size + ' 份询价表');
        const name = practiceTitle(
          i + '-' + cleanName(supplier) + '.xlsx',
          c.demo,
        );
        files[name] = new Uint8Array(
          await excelBytes(practiceSheets(rfqSheets(lines), c.demo), signal),
        );
      }
      guard();
      const content = zipSync(files, { level: 0 });
      return download(
        (c.demo ? '演练·' : '') + cleanName(scope) + ' · 逐家询价.zip',
        new Blob([new Uint8Array(content)], { type: 'application/zip' }),
        c.gen,
      );
    });
  return (
    <>
      <Notice tone="info">
        先在询价项目中登记一行，再批量邀请其他供应商。每家只导出自己的需求和空白报价表。回填时导入“供应报价”，核对价格、交期和资质后方可参与分配。
      </Notice>
      <DataPane c={c} topic="invitations" opened={!rows.length} />
      <DataPane c={c} topic="quotes" />
      <Card
        title="询价与多轮议价"
        sub="按物料、规格、单位、币别、供方、轮次匹配。降本金额按同一需求量的含税货款和运费计算。"
      >
        <div className="wo-row">
          <Field name="询价单号" value={filter} change={pick} />
          {selected && (
            <>
              <Field
                name="新增受邀供应商，逗号分隔"
                value={vendors}
                change={put}
              />
              <button
                className="wo-btn"
                disabled={!vendors.trim()}
                onClick={() =>
                  c.job.run(
                    '扩展询价',
                    async () => {
                      const extra = [
                        ...new Set(vendors.split(/[,，\s]+/).filter(Boolean)),
                      ];
                      await c.save((b) => {
                        for (const supplier of extra)
                          b.data.invitations.push(
                            entry(
                              'invitations',
                              { ...selected, supplier, contact: '' },
                              c.actor,
                              '批量邀请',
                            ),
                          );
                      }, scope + ' 增加邀请');
                      put('');
                    },
                    '已登记受邀供应商',
                  )
                }
              >
                批量增加
              </button>
              <button
                className="wo-btn"
                onClick={() =>
                  c.job.run(
                    '新建议价轮次',
                    async () => {
                      const until = await c.ask.prompt(
                        '为本轮所有受邀供方建立新一轮记录，请填写回报截止日',
                        '下一轮回报截止日',
                        shift(c.day, 7),
                      );
                      if (!until) return false;
                      await c.save((b) => {
                        for (const v of outgoing)
                          b.data.invitations.push(
                            entry(
                              'invitations',
                              { ...v, round: v.round + 1, date: c.day, until },
                              c.actor,
                              '新一轮议价',
                            ),
                          );
                      }, scope + ' 新建议价轮次');
                    },
                    '已开启新一轮询价',
                  )
                }
              >
                下一轮
              </button>
            </>
          )}
        </div>
        <Table
          items={list}
          columns={[
            '选择',
            '询价单',
            '轮次',
            '物料',
            '供应商',
            '需求量',
            '上一轮价',
            '本轮价',
            '含运合计',
            '较上轮节省',
            '截止日',
            '反馈',
          ]}
          render={(x) => [
            <button
              className="wo-btn sm"
              aria-pressed={id === x.v.id || x === active}
              onClick={() => set(x.v.id)}
            >
              选择
            </button>,
            x.v.enquiry,
            x.v.round,
            x.v.item,
            x.v.supplier,
            x.v.qty,
            x.prev?.price,
            x.now?.price,
            x.cost == null ? '—' : x.cost + ' ' + x.v.currency,
            x.difference,
            x.v.until,
            x.issues.join('、') || '已核',
          ]}
        />
        {selected && (
          <div className="wo-row">
            <strong>{scope}</strong>
            <button
              className="wo-btn"
              onClick={() =>
                c.output(
                  scope + ' · ' + selected.supplier,
                  rfqSheets(packages.get(selected.supplier)!),
                )
              }
            >
              导出所选供方
            </button>
            <button className="wo-btn primary" onClick={exportAll}>
              逐家打包 · {packages.size} 家
            </button>
          </div>
        )}
        <Notice>
          {extras.length
            ? '有 ' +
              extras.length +
              ' 条报价未匹配询价项目。请检查单号、轮次、币别与物料。'
            : ''}
        </Notice>
      </Card>
      {selected && (
        <>
          <Card
            title="报价复核与定标"
            sub="外部文件一律先标记待核。每次核准仅适用于该报价及该数量阶梯。"
          >
            <Table
              items={quotes}
              columns={[
                '供应商',
                '物料',
                '含税单价',
                '币别',
                '起订量',
                '最大量',
                '交期天数',
                '有效期',
                '状态',
                '处理',
              ]}
              render={(v) => [
                v.supplier,
                v.item,
                v.price,
                v.currency,
                v.min,
                v.max,
                v.lead,
                v.until,
                v.approved,
                <button
                  className="wo-btn sm"
                  disabled={extras.includes(v) && v.approved !== '已核'}
                  onClick={() =>
                    c.job.run(
                      '报价复核',
                      async () => {
                        const status = v.approved === '已核' ? '停用' : '已核';
                        const evidence = await c.ask.prompt(
                          v.item +
                            ' / ' +
                            v.supplier +
                            ' / ' +
                            v.price +
                            ' ' +
                            v.currency +
                            '，请记录核对人和书面依据。',
                          status === '停用' ? '停用原因' : '核准依据',
                        );
                        if (!evidence?.trim()) return false;
                        await c.save((b) => {
                          const line = b.data.quotes.find(
                            (t) => t.id === v.id,
                          )!;
                          line.approved = status;
                          line.by = c.actor;
                          line.at = new Date().toISOString();
                          journal(
                            b,
                            c.actor,
                            '报价复核',
                            v.id,
                            v.enquiry,
                            evidence,
                            status,
                          );
                        }, '报价复核 ' + v.enquiry);
                      },
                      '报价状态已更新',
                    )
                  }
                >
                  {v.approved === '已核' ? '停用' : '核准'}
                </button>,
              ]}
            />
            <div className="wo-row">
              <Field name="目标仓库" value={warehouse} change={wh} />
              <Field name="采购员编码" value={buyer} change={who} />
            </div>
          </Card>
          <Distribute
            key={selected.id}
            c={c}
            inquiry={selected.enquiry}
            source={row(
              {
                org: c.org,
                material: selected.item,
                spec: selected.spec,
                unit: selected.unit,
                currency: selected.currency,
                qty: String(selected.qty),
                due: selected.due,
                warehouse,
                buyer,
                reason: scope,
              },
              '比价',
            )}
          />
          <Card title="定标记录与审批材料">
            <Table
              items={c.book.events.filter(
                (e) => e.kind === '分配方案' && e.ref === selected.enquiry,
              )}
              columns={['时间', '方案', '明细', '金额', '经办人', '操作']}
              render={(e) => [
                e.at.slice(0, 10),
                e.title,
                <span style={{ whiteSpace: 'pre-line' }}>{e.memo}</span>,
                e.amount + ' ' + e.currency,
                e.by,
                <button
                  className="wo-btn sm"
                  onClick={() =>
                    c.output('定标审批 ' + e.title, [
                      {
                        name: '定标结果',
                        rows: [
                          ['询价单号', '方案', '经办人', '含运金额', '币别'],
                          [e.ref, e.title, e.by, e.amount, e.currency],
                          [],
                          [
                            '询价单号',
                            '轮次',
                            '供应商',
                            '分配数量',
                            '单价',
                            '金额',
                            '预计到货',
                          ],
                          ...e.memo
                            .split('\n')
                            .map((line) => line.split(' / ')),
                          [],
                          ['审批意见', '审批人', '审批日期'],
                        ],
                      },
                    ])
                  }
                >
                  导出审批单
                </button>,
              ]}
            />
          </Card>
        </>
      )}
    </>
  );
}
