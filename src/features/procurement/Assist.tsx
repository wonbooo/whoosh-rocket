import { useState } from 'react';
import { Card, Table, Notice } from '../office/Common';
import { fields, type Field, type Row } from './model';
import { suggest, applySuggestions } from './suggestions';
import type { Center } from './useCenter';

export default function Assist({
  c,
  chosen,
  done,
}: {
  c: Center;
  chosen: Row[];
  done: () => void;
}) {
  const [history, include] = useState(false);
  const [view, preview] = useState<Awaited<ReturnType<typeof suggest>>>();
  const [selected, pick] = useState(new Set<string>());
  const { d, job } = c;
  const available =
    view?.items.filter(
      (v) => !v.issues.length && Object.keys(v.changes).length,
    ) ?? [];
  const ready = new Set(available.map((t) => t.row.id));
  const match = () =>
    job.start('匹配', async (signal, progress, guard) => {
      preview(undefined);
      progress('核对料号、物料和采购员资料');
      const result = await suggest(
        chosen,
        d.scenario,
        c.w.settings,
        c.online ? c.org : '',
        c.history.batches,
        history,
        signal,
      );
      guard();
      preview(result);
      pick(
        new Set(
          result.items
            .filter((t) => !t.issues.length && Object.keys(t.changes).length)
            .map((t) => t.row.id),
        ),
      );
    });
  const apply = () =>
    job.run(
      '补全',
      async () => {
        if (!view) return;
        if (
          !(await c.ask.confirm(
            '将补全 ' +
              selected.size +
              ' 行的空白资料，保留已有值。可在明细页撤销。',
            '应用所选建议？',
            '补全空白',
          ))
        )
          return false;
        c.edit(
          { rows: applySuggestions(d.rows, view.items, selected) },
          '批量匹配空白资料',
        );
        done();
      },
      '已补全，请确认单位与采购口径',
    );
  return (
    <Card
      className="oc-match"
      title="批量匹配空白资料"
      sub="只补空白。数量、单价、税率和供应商须由经办人确认。候选有歧义、已有数量但单位缺失或原表有错误的行留给手工处理。"
      action={
        <button className="wo-btn sm" onClick={done}>
          收起
        </button>
      }
    >
      <div className="oc-stack">
        <div className="wo-row">
          <label>
            <input
              type="checkbox"
              checked={history}
              onChange={(e) => {
                include(e.target.checked);
                preview(undefined);
              }}
            />{' '}
            同时参考已核实的同场景、物料、规格、单位和供应商历史
          </label>
          <button
            className="wo-btn primary"
            disabled={!chosen.length}
            onClick={match}
          >
            匹配 {chosen.length} 行
          </button>
        </div>
        {!c.online && (
          <Notice tone="info">
            当前离线，仅使用本机料号映射和勾选的历史资料。
          </Notice>
        )}
        {view && (
          <>
            {!!view.missing.length && (
              <Notice>{view.missing.join('。')}</Notice>
            )}
            <Table
              items={view.items}
              columns={[
                '补全',
                '物料 / 料号',
                '来源',
                '空白字段建议',
                '待核原因',
              ]}
              render={(t) => [
                <input
                  key={t.row.id}
                  aria-label={'补全 ' + (t.row.material || t.row.supplierItem)}
                  type="checkbox"
                  disabled={!ready.has(t.row.id)}
                  checked={selected.has(t.row.id)}
                  onChange={(e) => {
                    const next = new Set(selected);
                    if (e.target.checked) next.add(t.row.id);
                    else next.delete(t.row.id);
                    pick(next);
                  }}
                />,
                t.row.material || t.row.supplierItem,
                t.sources.join('、'),
                Object.entries(t.changes)
                  .map(([f, v]) => fields[f as Field] + ' ' + v)
                  .join('、') || '没有可补字段',
                t.issues.join('、') || '—',
              ]}
            />
            <div className="wo-row">
              <button
                className="wo-btn"
                disabled={!ready.size}
                onClick={() =>
                  pick(selected.size === ready.size ? new Set() : ready)
                }
              >
                {selected.size === ready.size ? '清空' : '全选可用项'}
              </button>
              <button
                className="wo-btn primary"
                disabled={!selected.size}
                onClick={apply}
              >
                预览并应用 {selected.size} 行
              </button>
            </div>
          </>
        )}
      </div>
    </Card>
  );
}
