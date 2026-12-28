import { lazy, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { connectionKey, useKingdeeStore } from '@/store/useKingdeeStore';
import { orderLabels, type OrderKind } from '@/features/orders/types';
import { Button } from '@/components/ui/button';

const OrderCenter = lazy(() => import('@/features/procurement/Center'));
const OrderWorkspace = lazy(async () => ({
  default: (await import('@/features/orders/OrderWorkspace')).OrderWorkspace,
}));

export default function Orders() {
  const [params, setParams] = useSearchParams();
  const nav = useNavigate();
  const [preparing, setPreparing] = useState(false);
  const [failed, setFailed] = useState<OrderKind>();
  const kinds = Object.keys(orderLabels) as OrderKind[];
  const kind = kinds.find((k) => k === params.get('kind')) ?? 'packaging';
  if (!params.has('kind') || params.has('center')) return <OrderCenter />;
  const prepare = async () => {
    setPreparing(true);
    setFailed(undefined);
    try {
      const { downloadOrderTemplate } =
        await import('@/features/orders/templates');
      await downloadOrderTemplate(kind);
    } catch {
      setFailed(kind);
    } finally {
      setPreparing(false);
    }
  };
  return (
    <div
      data-help-screen="shortcut"
      className="mx-auto flex h-[calc(100dvh-8.5rem)] max-w-7xl flex-col gap-4 p-4 lg:h-[calc(100dvh-4rem)] lg:p-6"
    >
      <h1 className="sr-only">{orderLabels[kind].title}</h1>
      <div className="flex flex-wrap items-center gap-2">
        <Link className="wo-btn" to="/orders">
          下单中心
        </Link>
        {kinds.map((k) => (
          <Button
            variant={k === kind ? 'default' : 'outline'}
            key={k}
            aria-pressed={k === kind}
            onClick={() => {
              if (k !== kind) setParams({ kind: k });
            }}
          >
            {orderLabels[k].title}
          </Button>
        ))}
        <Button
          className="ml-auto"
          variant="ghost"
          disabled={preparing}
          onClick={() => void prepare()}
        >
          {preparing
            ? '正在生成…'
            : failed === kind
              ? '下载失败，点击重试'
              : '下载模板与示例'}
        </Button>
      </div>
      <OrderWorkspace
        kind={kind}
        onEdit={async (data) => {
          const scope = connectionKey(useKingdeeStore.getState());
          const [{ offerDraft }, { draft }, { fromImport }] = await Promise.all(
            [
              import('@/features/procurement/sources'),
              import('@/features/procurement/model'),
              import('@/features/procurement/drafts'),
            ],
          );
          if (scope !== connectionKey(useKingdeeStore.getState()))
            throw new Error('当前连接已更换，请重新选择文件');
          nav(offerDraft(draft(kind, fromImport(data), data.filename)));
        }}
      />
    </div>
  );
}
