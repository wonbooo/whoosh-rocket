import { useKingdeeStore } from '@/store/useKingdeeStore';
import type { OrganizationRole, OrganizationScope } from './sourceRules';

export function OrganizationSelect({
  scope,
  onChange,
}: {
  scope?: OrganizationScope;
  onChange: (scope?: OrganizationScope) => void;
}) {
  const orgId = useKingdeeStore((s) => s.orgId);
  const orgName = useKingdeeStore((s) => s.orgName);
  const ready = !!orgId && Number.isSafeInteger(orgId) && orgId > 0;
  const label = ready ? orgName?.trim() || '组织 ' + orgId : '未获取登录组织';
  return (
    <label className="inline-flex flex-wrap items-center gap-2 text-xs">
      组织范围
      <select
        aria-label="组织范围"
        value={scope?.role ?? 'all'}
        className="h-8 max-w-64 rounded-md border border-current/20 bg-transparent px-2 text-xs"
        onChange={(e) => {
          if (e.target.value === 'all') onChange();
          else if (ready)
            onChange({ role: e.target.value as OrganizationRole, id: orgId });
        }}
      >
        <option value="all">权限内全部组织</option>
        <option disabled={!ready} value="purchase">
          采购组织 · {label}
        </option>
        <option disabled={!ready} value="stock">
          收货组织 · {label}
        </option>
      </select>
    </label>
  );
}
