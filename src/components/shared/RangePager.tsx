import { Button } from '@/components/ui/button';

export function RangePager({
  page,
  size,
  count,
  label,
  onPage,
}: {
  page: number;
  size: number;
  count: number;
  label: string;
  onPage: (next: number) => void;
}) {
  if (count <= size) return null;
  const end = Math.min(count, (page + 1) * size);
  return (
    <nav
      aria-label={label + '分页'}
      className="flex flex-wrap items-center gap-2 py-2 text-xs"
    >
      <Button
        type="button"
        size="sm"
        variant="outline"
        aria-label={'上一页' + label}
        disabled={!page}
        onClick={() => onPage(page - 1)}
      >
        上一页
      </Button>
      <span aria-live="polite">
        {label} {page * size + 1}–{end} / {count}
      </span>
      <Button
        type="button"
        size="sm"
        variant="outline"
        aria-label={'下一页' + label}
        disabled={end >= count}
        onClick={() => onPage(page + 1)}
      >
        下一页
      </Button>
    </nav>
  );
}
