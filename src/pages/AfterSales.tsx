import { Link, useSearchParams } from 'react-router-dom';
import { AftersaleQualityPanel } from '@/features/supplier/AftersaleQualityPanel';
import { useKingdeeStore, connectionKey } from '@/store/useKingdeeStore';

export default function AfterSales() {
  const scope = useKingdeeStore(connectionKey);
  const online = useKingdeeStore((s) => !!s.sessionId);
  const [params] = useSearchParams();
  const raw = params.get('month') ?? '';
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(raw) ? raw : '';
  return (
    <main
      className="mx-auto max-w-6xl p-5"
      data-help-screen={online ? 'aftersale' : 'offline'}
    >
      <h1 data-guide="aftersale-title" className="text-xl font-semibold">
        售后月表
      </h1>
      {month && (
        <p className="wo-sub">
          当前仅显示 {month}{' '}
          <Link className="underline" to="/aftersale">
            查看全部月份
          </Link>
        </p>
      )}
      <AftersaleQualityPanel key={scope} monthFrom={month} monthTo={month} />
    </main>
  );
}
