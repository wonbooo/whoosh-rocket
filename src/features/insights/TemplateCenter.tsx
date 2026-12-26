import { useState } from 'react';
import { ArrowUpRight, Bookmark, Eye } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { editOffice, toggle, useOffice } from '../office/book';
import { SearchBox } from '../office/Common';
import { BOARD_TEMPLATES } from '../analysis/templates';
import { catalog, insightId } from './registry';
import { Sample } from './InsightBoard';
type Card = { id: string; name: string; description?: string };
function details(id: string) {
  const subject = insightId(id);
  if (subject) return catalog[subject];
  const supplier = id === 'supplier-performance';
  return {
    category: supplier ? '供应商管理' : '采购分析',
    role: supplier ? '供应商管理' : '采购跟单',
    source: supplier
      ? '订单、入库、退料与检验'
      : id === 'purchase-inbound'
        ? '采购订单、入库与退料'
        : '采购订单',
    rule: '仅权限内的原单，实际数据按看板中已应用的范围加载。',
  };
}
function Mini({ index }: { index: number }) {
  const n = index % 4;
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 100 44"
      width="82"
      height="38"
      className="shrink-0 text-[var(--wo-mark)]"
    >
      {n === 0 ? (
        <>
          <circle
            cx="73"
            cy="22"
            r="16"
            fill="none"
            stroke="currentColor"
            opacity=".22"
            strokeWidth="9"
          />
          <circle
            cx="73"
            cy="22"
            r="16"
            fill="none"
            stroke="currentColor"
            strokeWidth="9"
            strokeDasharray="66 120"
          />
        </>
      ) : n === 1 ? (
        <>
          <path
            d="M8 35L24 26 38 30 61 14 74 21 96 7V40H8"
            fill="currentColor"
            opacity=".12"
          />
          <path
            d="M8 35L24 26 38 30 61 14 74 21 96 7"
            strokeWidth="2.6"
            fill="none"
            stroke="currentColor"
          />
        </>
      ) : n === 2 ? (
        Array.from({ length: 18 }, (_, i) => (
          <rect
            key={i}
            x={16 + (i % 6) * 13}
            y={4 + Math.floor(i / 6) * 13}
            width={11}
            height={11}
            rx={2}
            fill="currentColor"
            opacity={0.2 + ((i * 7) % 9) / 12}
          />
        ))
      ) : (
        [11, 18, 32, 21, 26, 38, 31].map((v, i) => (
          <rect
            key={i}
            fill="currentColor"
            opacity={0.35 + 0.1 * i}
            x={10 + i * 13}
            y={42 - v}
            width={9}
            height={v}
            rx="2"
          />
        ))
      )}
    </svg>
  );
}
export function TemplateCenter({
  items,
  start,
}: {
  items: Card[];
  start: (t: Card) => void;
}) {
  const [query, search] = useState(''),
    [section, set] = useState('全部'),
    [preview, view] = useState<Card>();
  const { templates, updated } = useOffice((s) => s.book);
  const categories = [
    '全部',
    '已收藏',
    ...new Set(items.map((i) => details(i.id).category)),
  ];
  const visible = items.filter((t) => {
    const d = details(t.id);
    return (
      [t.name, t.description, d.source, d.role]
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase()) &&
      (section === '全部' ||
        (section === '已收藏'
          ? templates.includes(t.id)
          : d.category === section))
    );
  });
  const selected = insightId(preview?.id ?? '');
  return (
    <div className="wo-stack">
      <div className="wo-row spread">
        <div className="wo-row">
          {categories.map((name) => (
            <button
              key={name}
              className="wo-btn sm"
              aria-pressed={name === section}
              onClick={() => set(name)}
            >
              {name}
            </button>
          ))}
        </div>
        <SearchBox
          placeholder="搜索模板、表单或岗位"
          value={query}
          onChange={search}
        />
      </div>
      <div className="wo-grid">
        {visible.map((t, index) => {
          const meta = details(t.id),
            starred = templates.includes(t.id);
          return (
            <article className="wo-selectable flex flex-col" key={t.id}>
              <button
                aria-label={'用' + t.name + '创建看板'}
                onClick={() => start(t)}
                className="flex flex-1 flex-col text-left gap-2"
              >
                <span className="wo-row spread w-full">
                  <span className="wo-badge">{meta.category}</span>
                  <Mini index={index} />
                </span>
                <span className="font-semibold text-[var(--buzz-white)]">
                  {t.name}
                </span>
                <span className="wo-sub">{t.description}</span>
              </button>
              <div className="wo-row spread mt-3 text-xs">
                <span className="wo-sub">
                  {updated[t.id]
                    ? '上次查询 ' + new Date(updated[t.id]).toLocaleDateString()
                    : meta.role}
                </span>
                <div className="wo-row">
                  <button
                    className="wo-btn sm link"
                    aria-label={'收藏 ' + t.name}
                    aria-pressed={starred}
                    onClick={() =>
                      editOffice((b) => {
                        b.templates = toggle(b.templates, t.id);
                      })
                    }
                  >
                    <Bookmark
                      size={14}
                      fill={starred ? 'currentColor' : 'none'}
                    />
                  </button>
                  <button
                    className="wo-btn sm"
                    onClick={() => view(t)}
                    aria-label={'预览 ' + t.name}
                  >
                    <Eye size={14} />
                    预览
                  </button>
                </div>
              </div>
            </article>
          );
        })}
      </div>
      {!visible.length && <p className="wo-empty">没有符合条件的模板</p>}
      <Dialog
        open={!!preview}
        onOpenChange={(open) => {
          if (!open) view(undefined);
        }}
      >
        <DialogContent className="max-h-[90dvh] w-[96vw] max-w-5xl grid-cols-1 overflow-y-auto">
          {preview && (
            <>
              <DialogHeader>
                <DialogTitle>{preview.name}</DialogTitle>
                <DialogDescription>
                  {details(preview.id).role} · {details(preview.id).source} ·{' '}
                  {details(preview.id).rule}
                </DialogDescription>
              </DialogHeader>
              <button
                className="wo-btn primary justify-self-start"
                onClick={() => {
                  view(undefined);
                  start(preview);
                }}
              >
                使用此模板
                <ArrowUpRight size={14} />
              </button>
              {selected ? (
                <Sample id={selected} />
              ) : (
                <>
                  <p className="wo-sub">图表布局示意 · 不读取业务数据</p>
                  <div className="wo-grid">
                    {BOARD_TEMPLATES.find((t) => t.id === preview.id)
                      ?.build()
                      .datasets.map((d, i) => (
                        <div key={d.id} className="wo-selectable">
                          <Mini index={i} />
                          <div>{d.name}</div>
                          <small>{d.formId}</small>
                        </div>
                      ))}
                  </div>
                </>
              )}
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
