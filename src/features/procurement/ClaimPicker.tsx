import { useState } from 'react';
import { Link } from 'react-router-dom';
import { businessDay } from '@/lib/businessDate';
import { Table, Notice } from '../office/Common';
import { claimRow, readComplaints, type Complaint } from './claims';
import { shift } from './model';
import type { Center } from './useCenter';

export default function ClaimPicker({ c }: { c: Center }) {
  const [values, show] = useState<Complaint[]>();
  const [month, pick] = useState('');
  const [search, query] = useState('');
  const [choice, select] = useState<Complaint>();
  const [ref, number] = useState('');
  const [reason, note] = useState('');
  const [due, date] = useState(shift(businessDay(), 7));
  const months = [...new Set(values?.map((v) => v.month))];
  const rows = (values ?? []).filter(
    (v) =>
      v.month === month &&
      (v.vendor + ' ' + v.category)
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
  );
  const known = new Set(c.d.rows.map((r) => r.origin.group));
  const used = new Set(c.used.map((u) => u.origin.group));
  const choose = (v?: Complaint) => {
    select(v);
    number('');
    note('');
  };
  return (
    <div className="oc-stack">
      <p className="wo-sub">
        按本机月表的月份和记录序号选择。请另行核实售后单号、物料、供方与实际补发数量。客诉数量与赔付金额不会作为采购量或价格。
      </p>
      <div className="wo-row">
        <button
          className="wo-btn primary"
          disabled={!c.online}
          onClick={() =>
            c.job.run('读取售后月表', async () => {
              choose();
              show(undefined);
              const v = await readComplaints();
              show(v);
              pick(v[0]?.month ?? '');
              query('');
            })
          }
        >
          读取本机月表
        </button>
        <Link to="/aftersale" className="wo-btn">
          查看售后月表
        </Link>
      </div>
      {!c.online && (
        <Notice tone="info">登录月表所属账套和组织后才能读取本机记录。</Notice>
      )}
      {values &&
        (!values.length ? (
          <Notice tone="info">
            本机当前账号没有售后记录。可手工登记补发，或从 Excel 导入。
          </Notice>
        ) : (
          <>
            <div className="wo-filter">
              <label className="wo-label">
                登记月份
                <select
                  value={month}
                  className="wo-field"
                  onChange={(e) => {
                    pick(e.target.value);
                    choose();
                  }}
                >
                  {months.map((m) => (
                    <option key={m}>{m}</option>
                  ))}
                </select>
              </label>
              <label className="wo-label">
                筛选记录
                <input
                  className="wo-field"
                  value={search}
                  onChange={(e) => {
                    query(e.target.value);
                    choose();
                  }}
                  placeholder="厂家或问题大类"
                />
              </label>
            </div>
            <Table
              key={month + search}
              size={6}
              items={rows}
              columns={[
                '序号',
                '登记厂家',
                '问题大类',
                '客诉数量（个）',
                '状态',
                '关联',
              ]}
              render={(v) => [
                v.position,
                v.vendor,
                v.category,
                v.qty,
                v.pending ? '待跟进' : '已登记',
                !v.group ? (
                  '缺少版本，请手工录入'
                ) : known.has(v.group) ? (
                  '已在当前草稿'
                ) : (
                  <button
                    className="wo-btn sm"
                    aria-pressed={v === choice}
                    onClick={() => choose(v)}
                  >
                    {used.has(v.group) ? '已有记录，核对补发' : '选择记录'}
                  </button>
                ),
              ]}
            />
            {choice && (
              <>
                <div className="oc-hint">
                  本机月表 {choice.month} · 第 {choice.position} 条 ·{' '}
                  {choice.vendor}。请勿填写收件人、电话或地址。
                </div>
                <div className="wo-filter">
                  <label className="wo-label">
                    售后单号
                    <input
                      className="wo-field"
                      maxLength={256}
                      value={ref}
                      onChange={(e) => number(e.target.value)}
                    />
                  </label>
                  <label className="wo-label">
                    补发依据
                    <input
                      className="wo-field"
                      maxLength={256}
                      value={reason}
                      onChange={(e) => note(e.target.value)}
                    />
                  </label>
                  <label className="wo-label">
                    补发交期
                    <input
                      className="wo-field"
                      type="date"
                      value={due}
                      onChange={(e) => date(e.target.value)}
                    />
                  </label>
                  <button
                    className="wo-btn primary"
                    disabled={!ref.trim() || !reason.trim() || !due}
                    onClick={() =>
                      c.job.run('核对月表', async () => {
                        const matched = (await readComplaints()).find(
                          (v) => v.group === choice.group,
                        );
                        if (!matched)
                          throw new Error('月表版本变化，请重新读取');
                        c.append(
                          [claimRow(matched, c.org, due, ref, reason)],
                          '关联售后月表',
                        );
                        choose();
                      })
                    }
                  >
                    添加后核实补发明细
                  </button>
                </div>
              </>
            )}
          </>
        ))}
    </div>
  );
}
