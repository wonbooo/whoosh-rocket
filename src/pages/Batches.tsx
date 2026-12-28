import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useKingdeeStore, connectionKey } from '@/store/useKingdeeStore';
import {
  findBatchGroup,
  useBatches,
  needsReview,
} from '@/features/orders/batches';
import { BatchDetails } from '@/features/orders/BatchDetails';
import { BatchList } from '@/features/orders/BatchList';
import { RangePager } from '@/components/shared/RangePager';
import { Input } from '@/components/ui/input';

export default function Batches() {
  const key = useKingdeeStore(connectionKey);
  return <AccountBatches key={key} />;
}

function AccountBatches() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const [page, setPage] = useState(0);
  const group = Number(params.get('group')) - 1;
  const { batches, ready, error } = useBatches();
  const connected = useKingdeeStore((s) => !!s.sessionId);
  const [query, setQuery] = useState('');
  const batch = batches.find((b) => b.id === id);
  const needle = query.trim().toLowerCase();
  const review = !id && params.get('review') === '1';
  const filtered = review ? batches.filter((b) => needsReview(b) > 0) : batches;
  const found =
    !needle || id
      ? filtered
      : filtered.filter(
          (b) =>
            [b.id, b.filename].some((t) => t.toLowerCase().includes(needle)) ||
            findBatchGroup(b, needle) >= 0,
        );
  const size = 30;
  const shownPage = Math.min(
    page,
    Math.max(0, Math.ceil(found.length / size) - 1),
  );
  return (
    <div
      className="mx-auto max-w-6xl space-y-4 p-5"
      data-help-screen={
        !connected
          ? 'offline'
          : error
            ? 'load-error'
            : id
              ? batch
                ? 'batch'
                : 'batch-missing'
              : found.length
                ? 'list'
                : 'empty'
      }
    >
      <h1 data-guide="batch-title" className="text-xl font-semibold">
        批次记录
      </h1>
      {review && (
        <div className="wo-row">
          待核实 {filtered.reduce((n, b) => n + needsReview(b), 0)} 组{' '}
          <Link className="wo-btn sm" to="/batches">
            显示全部批次
          </Link>
        </div>
      )}
      {id && (
        <Link
          className="inline-block text-sm text-[var(--metric)]"
          to="/batches"
        >
          ← 全部批次
        </Link>
      )}
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      {!connected ? (
        <p>连接金蝶后查看当前账套、组织与操作人的本机记录。</p>
      ) : error && !batches.length ? null : !ready ? (
        <p>正在读取本机批次…</p>
      ) : id ? (
        batch ? (
          <fieldset disabled={!!error} className="min-w-0">
            <BatchDetails
              key={batch.id + group}
              batch={batch}
              focusGroup={group}
            />
          </fieldset>
        ) : (
          <p>当前账号下没有这条记录。</p>
        )
      ) : (
        <>
          <Input
            placeholder="搜索文件名、批次、金蝶单号或供应商"
            aria-label="搜索批次"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(0);
            }}
          />
          <RangePager
            page={shownPage}
            size={size}
            count={found.length}
            label="批次"
            onPage={setPage}
          />
          <BatchList
            batches={found.slice(shownPage * size, (shownPage + 1) * size)}
            needle={needle}
          />
        </>
      )}
    </div>
  );
}
