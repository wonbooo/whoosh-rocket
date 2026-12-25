import { Fragment, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { groupLines, orderDate, quantityText, type OrderLine } from './types';

function Check({
  lines,
  selected,
  label,
  onChange,
}: {
  lines: OrderLine[];
  selected: Set<string>;
  label: string;
  onChange: (next: Set<string>) => void;
}) {
  const count = lines.reduce((n, r) => n + Number(selected.has(r.id)), 0);
  return (
    <input
      type="checkbox"
      aria-label={label}
      className="h-4 w-4 shrink-0 accent-emerald-700"
      checked={count === lines.length && !!count}
      ref={(el) => {
        if (el) el.indeterminate = count > 0 && count !== lines.length;
      }}
      onChange={(e) => {
        const next = new Set(selected);
        lines.forEach((r) => {
          if (e.target.checked) next.add(r.id);
          else next.delete(r.id);
        });
        onChange(next);
      }}
    />
  );
}

export function PreviewTable({
  lines,
  selected,
  onChange,
}: {
  lines: OrderLine[];
  selected: Set<string>;
  onChange: (next: Set<string>) => void;
}) {
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const [page, setPage] = useState(0);
  const groups = useMemo(() => groupLines(lines), [lines]);
  const { repeatedMaterials, repeatedHeaders } = useMemo(() => {
    const repeated = (values: string[]) => {
      const seen = new Set<string>(),
        result = new Set<string>();
      for (const value of values) {
        if (seen.has(value)) result.add(value);
        seen.add(value);
      }
      return result;
    };
    return {
      repeatedMaterials: repeated(lines.map((r) => r.materialNumber)),
      repeatedHeaders: repeated(
        groups.map(({ rows: [r] }) => ('owner' in r ? r.owner : r.supplier)),
      ),
    };
  }, [lines, groups]);
  const pageSize = 100,
    pages = Math.ceil(lines.length / pageSize);
  let offset = 0;
  return (
    <div className="rounded-lg border">
      <table className="w-full text-left text-xs">
        <thead className="sticky top-0 z-10 bg-muted">
          <tr>
            <th className="p-2">
              <Check
                lines={lines}
                selected={selected}
                onChange={onChange}
                label="全选所有明细"
              />
            </th>
            {[
              '供应商',
              '源行',
              '物料编码',
              '数量',
              '仓库',
              '交付日期',
              '采购员',
            ].map((label) => (
              <th className="p-2" key={label}>
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {groups.map(({ key, supplier, rows }) => {
            const first = rows[0],
              owner = 'owner' in first ? first.owner : '';
            const visible = rows.slice(
              Math.max(0, page * pageSize - offset),
              Math.max(0, (page + 1) * pageSize - offset),
            );
            offset += rows.length;
            if (!visible.length) return null;
            const name = repeatedHeaders.has(owner || supplier)
              ? [
                  owner && '货主 ' + owner,
                  '供应商 ' + supplier,
                  '采购员 ' + (first.purchaser || '未指定'),
                ]
                  .filter(Boolean)
                  .join(' · ') + ' 的'
              : owner
                ? '货主 ' + owner + ' 的'
                : '供应商 ' + supplier;
            const folded = closed.has(key);
            const included = rows.filter((r) => selected.has(r.id));
            return (
              <Fragment key={key}>
                <tr className="border-y bg-muted/40">
                  <td className="p-2">
                    <Check
                      lines={rows}
                      selected={selected}
                      onChange={onChange}
                      label={owner ? '选择' + name + '全部明细' : '选择' + name}
                    />
                  </td>
                  <td className="max-w-36 break-all p-2 font-semibold">
                    {supplier}
                  </td>
                  <td colSpan={6} className="p-2">
                    <button
                      type="button"
                      aria-expanded={!folded}
                      aria-label={(folded ? '展开' : '收起') + name + '明细'}
                      onClick={() => {
                        const next = new Set(closed);
                        if (folded) next.delete(key);
                        else next.add(key);
                        setClosed(next);
                      }}
                    >
                      {folded ? '▸' : '▾'}{' '}
                      {owner ? '货主 ' + owner + ' · ' : ''}
                      {first.purchaser
                        ? '采购员 ' + first.purchaser + ' · '
                        : ''}
                      已选 {included.length} / {rows.length} 行 ·{' '}
                      {quantityText(included)}
                    </button>
                  </td>
                </tr>
                {!folded &&
                  visible.map((r) => (
                    <tr
                      className="border-b last:border-none hover:bg-muted/30"
                      key={r.id}
                    >
                      <td className="p-2">
                        <Check
                          lines={[r]}
                          selected={selected}
                          onChange={onChange}
                          label={
                            '选择 ' +
                            r.materialNumber +
                            (repeatedMaterials.has(r.materialNumber)
                              ? ' · 第 ' + r.sourceRow + ' 行'
                              : '')
                          }
                        />
                      </td>
                      <td className="max-w-36 break-all p-2">{r.supplier}</td>
                      <td className="p-2">{r.sourceRow}</td>
                      <td className="max-w-48 break-all p-2 font-medium">
                        {r.materialNumber}
                        {'materialName' in r && (
                          <p className="font-normal text-muted-foreground">
                            {r.materialName}
                          </p>
                        )}
                      </td>
                      <td className="p-2 tabular-nums">
                        {r.qty}
                        {r.unit}
                      </td>
                      <td className="p-2">
                        {r.warehouse}
                        {'keeper' in r && r.keeper ? (
                          <div className="text-muted-foreground">
                            保管员 {r.keeper}
                          </div>
                        ) : null}
                      </td>
                      <td className="p-2">{orderDate(r)}</td>
                      <td className="p-2">{r.purchaser}</td>
                    </tr>
                  ))}
              </Fragment>
            );
          })}
        </tbody>
      </table>
      {pages > 1 && (
        <div className="flex items-center justify-center gap-3 p-2">
          <Button
            variant="outline"
            disabled={!page}
            onClick={() => setPage(page - 1)}
          >
            上一页
          </Button>
          第 {page + 1} / {pages} 页 · 全选覆盖所有页
          <Button
            variant="outline"
            disabled={page + 1 >= pages}
            onClick={() => setPage(page + 1)}
          >
            下一页
          </Button>
        </div>
      )}
    </div>
  );
}
