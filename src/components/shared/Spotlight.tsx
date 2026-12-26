import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Search, ArrowUpRight } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { navigation } from '@/features/office/routes';
import { useOffice } from '@/features/office/book';
import { useBatches } from '@/features/orders/batches';
import { connectionKey, useKingdeeStore } from '@/store/useKingdeeStore';
import { catalog, subjects } from '@/features/insights/registry';
export function Spotlight({ close }: { close: () => void }) {
  const [q, set] = useState(''),
    [index, point] = useState(0);
  const scope = useKingdeeStore(connectionKey),
    tasks = useOffice((s) => s.book.tickets);
  const [boards, update] = useState<{ name: string; id: string }[]>([]),
    { batches } = useBatches();
  useEffect(() => {
    let active = true,
      unsub: (() => void) | undefined;
    update([]);
    void import('@/features/analysis/store').then(
      ({ useAnalysisStore: store }) => {
        if (!active) return;
        const refresh = () => {
          const s = store.getState();
          update(s.scope === scope ? s.dashboards : []);
        };
        refresh();
        unsub = store.subscribe(refresh);
      },
    );
    return () => {
      active = false;
      unsub?.();
    };
  }, [scope]);
  const [sceneLinks, fill] = useState<string[][]>([]);
  useEffect(() => {
    let live = true;
    void Promise.all([
      import('@/features/scenarios/registry'),
      import('@/features/scenarios/sections'),
      import('@/features/scenarios/flows'),
    ])
      .then(
        ([
          { scenarios, searchable },
          { scenarioPath, sections },
          { workflows, workflowLink },
        ]) => {
          if (live)
            fill([
              ...workflows.map((x) => [
                x.title,
                workflowLink(x),
                '流程 · ' + x.team,
              ]),
              ...scenarios.map((x) => [
                x.name,
                scenarioPath(x),
                '场景 · ' + sections[x.section][0],
                searchable(x),
              ]),
            ]);
        },
      )
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  const term = q.trim().toLowerCase();
  const rows = [
    ...navigation.map((i) => [i.label, i.to, '功能']),
    ...subjects.map((s) => [catalog[s].name, '/work/insight/' + s, '内置分析']),
    ...sceneLinks,
    ...boards.map((b) => [
      b.name,
      '/analysis/board?board=' + encodeURIComponent(b.id),
      '我的看板',
    ]),
    ...tasks.map((t) => [
      t.title + ' ' + t.vendor,
      t.bill ? '/work/follow' : '/work/todos',
      '跟进记录',
    ]),
  ];
  if (term)
    for (const b of batches) {
      const found = b.items.find(
        (i) =>
          i.bills.some((v) => v.billNo.toLowerCase().includes(term)) ||
          i.lines.some((l) =>
            [l.materialNumber, l.supplier]
              .join(' ')
              .toLowerCase()
              .includes(term),
          ),
      );
      if (found || b.filename.toLowerCase().includes(term))
        rows.push([
          b.filename + ' ' + q,
          '/batches/' + encodeURIComponent(b.id),
          '本机批次',
        ]);
    }
  const matches = rows
    .filter((r) => r.join(' ').toLowerCase().includes(term))
    .sort((a, b) => {
      const score = (label: string) =>
        label.toLowerCase() === term
          ? 0
          : label.toLowerCase().includes(term)
            ? 1
            : 2;
      return score(a[0]) - score(b[0]);
    })
    .slice(0, 36);
  if (term)
    matches.unshift([
      '在金蝶查询 “' + q.trim() + '”',
      '/work/find',
      '单号 / 物料 / 供应商',
    ]);
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v) close();
      }}
    >
      <DialogContent className="sm:max-w-xl">
        <DialogTitle>全局搜索</DialogTitle>
        <DialogDescription>
          查找功能、看板和本机记录。选择金蝶检索后手动查询。
        </DialogDescription>
        <label className="wo-search !w-full">
          <Search size={16} />
          <input
            maxLength={100}
            autoFocus
            placeholder="单据、供应商、物料、功能名称…"
            value={q}
            onChange={(e) => {
              set(e.target.value);
              point(0);
            }}
            onKeyDown={(e) => {
              if (
                !['ArrowDown', 'ArrowUp', 'Enter'].includes(e.key) ||
                e.nativeEvent.isComposing
              )
                return;
              e.preventDefault();
              const n =
                e.key === 'Enter'
                  ? index
                  : (index +
                      (e.key === 'ArrowDown' ? 1 : -1) +
                      matches.length) %
                    matches.length;
              point(n);
              const el = document.getElementById('result-' + n);
              if (e.key === 'Enter') el?.click();
              else el?.scrollIntoView({ block: 'nearest' });
            }}
          />
        </label>
        <div className="max-h-[50vh] overflow-auto">
          {matches.map(([label, url, kind], i) => (
            <Link
              key={url + i}
              id={'result-' + i}
              state={url === '/work/find' ? { keyword: q, scope } : undefined}
              onClick={close}
              to={url}
              className={'wo-nav-link ' + (index === i ? 'active' : '')}
            >
              <span className="flex-1 truncate">{label}</span>
              <span className="wo-sub">{kind}</span>
              <ArrowUpRight size={14} />
            </Link>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
