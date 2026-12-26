import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { orderLabels, type OrderKind } from '@/features/orders/types';
import { OrderWorkspace } from '@/features/orders/OrderWorkspace';
import { Button } from '@/components/ui/button';

export default function Orders() {
  const [params, setParams] = useSearchParams();
  const [preparing, setPreparing] = useState(false);
  const [failed, setFailed] = useState<OrderKind>();
  const kinds = Object.keys(orderLabels) as OrderKind[];
  const kind = kinds.find((k) => k === params.get('kind')) ?? 'packaging';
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
    <div className="mx-auto flex h-[calc(100dvh-8.5rem)] max-w-7xl flex-col gap-4 p-4 lg:h-[calc(100dvh-4rem)] lg:p-6">
      <h1 className="sr-only">{orderLabels[kind].title}</h1>
      <div className="flex flex-wrap items-center gap-2">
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
      <OrderWorkspace kind={kind} />
    </div>
  );
}
