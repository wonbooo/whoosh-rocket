import { AftersaleQualityPanel } from '@/features/supplier/AftersaleQualityPanel';
import { useKingdeeStore, connectionKey } from '@/store/useKingdeeStore';

export default function AfterSales() {
  const scope = useKingdeeStore(connectionKey);
  return (
    <main className="mx-auto max-w-6xl p-5">
      <h1 className="text-xl font-semibold">售后月表</h1>
      <AftersaleQualityPanel key={scope} />
    </main>
  );
}
