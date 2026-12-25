import { useEffect, useRef, useState } from 'react';
import { Settings2 } from 'lucide-react';
import { SelectMenu } from '@/components/shared/SelectMenu';
import { SuggestInput } from '@/components/shared/SuggestInput';
import type { SupplierMatch } from '@/features/supplier/aggregate';
import { MonthPicker } from '@/features/supplier/MonthPicker';
import type { PanelFilter } from '@/features/supplier/panelFilter';

const SUPPLIER_OPS: { value: SupplierMatch; label: string }[] = [
  { value: 'eq', label: '等于' },
  { value: 'neq', label: '不等于' },
  { value: 'contains', label: '包含' },
  { value: 'notContains', label: '不包含' },
];

export function PanelFilterButton({
  filter,
  linked = false,
  suppliers,
  active,
  onChange,
}: {
  filter: PanelFilter;
  linked?: boolean;
  suppliers: { value: string; label: string }[];
  active: boolean;
  onChange: (filter: PanelFilter) => void;
}) {
  const [open, setOpen] = useState(false);
  const container = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    const close = (event: MouseEvent) => {
      if (!container.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const escape = (event: KeyboardEvent) => {
      if (
        event.key === 'Escape' &&
        !container.current?.querySelector(
          '[role=listbox], [role=dialog] [role=dialog], [aria-expanded=true]:not([aria-label=过滤条件])',
        )
      )
        setOpen(false);
    };
    document.addEventListener('keydown', escape);
    document.addEventListener('mousedown', close);
    return () => {
      document.removeEventListener('keydown', escape);
      document.removeEventListener('mousedown', close);
    };
  }, [open]);

  return (
    <div ref={container} className="relative">
      <button
        type="button"
        aria-label="过滤条件"
        aria-expanded={open}
        title={linked ? '联动筛选供应商与期间' : '过滤条件，仅对当前面板生效'}
        className={`inline-flex h-8 w-8 items-center justify-center rounded-lg hover:bg-zinc-100 ${
          active ? 'text-sky-600' : 'text-zinc-400 hover:text-zinc-700'
        }`}
        onMouseDown={(event) => event.stopPropagation()}
        onClick={() => setOpen((current) => !current)}
      >
        <Settings2 className="h-4 w-4" />
      </button>
      {open ? (
        <div
          role="dialog"
          aria-label="面板过滤条件"
          className="absolute right-0 z-30 mt-1 w-80 rounded-xl border border-zinc-200 bg-card p-4 shadow-lg"
          onMouseDown={(event) => event.stopPropagation()}
        >
          <div className="grid grid-cols-[3.5rem_minmax(0,1fr)] items-center gap-x-3 gap-y-3">
            <span className="text-right text-sm text-zinc-600">供应商</span>
            <div className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-2">
              <SelectMenu
                aria-label="供应商比较"
                value={filter.supplierOp}
                options={SUPPLIER_OPS}
                onChange={(value) =>
                  onChange({ ...filter, supplierOp: value as SupplierMatch })
                }
              />
              <SuggestInput
                value={filter.supplier}
                options={suppliers}
                placeholder="搜索供应商"
                onChange={(supplier) => onChange({ ...filter, supplier })}
              />
            </div>
            <span className="text-right text-sm text-zinc-600">时间</span>
            <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-2">
              <span className="text-sm text-zinc-500">从</span>
              <MonthPicker
                label="开始年月"
                value={filter.monthFrom}
                before={filter.monthTo}
                onChange={(monthFrom) => onChange({ ...filter, monthFrom })}
              />
              <span className="text-sm text-zinc-500">到</span>
              <MonthPicker
                label="结束年月"
                value={filter.monthTo}
                after={filter.monthFrom}
                onChange={(monthTo) => onChange({ ...filter, monthTo })}
              />
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
