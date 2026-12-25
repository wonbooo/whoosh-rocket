import { OrganizationSelect } from './OrganizationSelect';
import { deadlineBefore, type BoardScope } from './boardScope';
import type { BoardTheme } from './themes';

export function BoardScopeBar({
  scope,
  day,
  followUp,
  theme,
  setScope,
  hasInspection,
}: {
  scope: BoardScope;
  day: string;
  followUp: boolean;
  theme: BoardTheme;
  setScope: (scope: BoardScope) => void;
  hasInspection: boolean;
}) {
  const select =
    'h-8 rounded-md border border-current/20 bg-transparent px-2 text-xs';
  return (
    <section
      aria-label="本次查看范围"
      className="mb-3 space-y-2 border-b pb-3"
      style={{ borderColor: theme.border }}
    >
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs">
        <OrganizationSelect
          scope={scope.organization}
          onChange={(organization) => setScope({ ...scope, organization })}
        />
        {followUp && (
          <>
            <label className="flex items-center gap-2">
              逾期依据
              <select
                aria-label="逾期依据"
                className={select}
                value={scope.basis}
                onChange={(e) =>
                  setScope({
                    ...scope,
                    basis: e.target.value as BoardScope['basis'],
                  })
                }
              >
                <option value="instock">剩余入库量</option>
                <option value="receive">剩余收料量</option>
              </select>
            </label>
            <label className="flex items-center gap-2">
              逾期交期
              <select
                aria-label="逾期交期"
                className={select}
                value={scope.period}
                onChange={(e) =>
                  setScope({
                    ...scope,
                    period: e.target.value as BoardScope['period'],
                  })
                }
              >
                <option value="last6Months">近 6 个自然月</option>
                <option value="all">全部历史积压</option>
              </select>
            </label>
            <label className="flex items-center gap-2">
              逾期宽限
              <select
                aria-label="逾期宽限"
                className={select}
                value={scope.grace}
                onChange={(e) =>
                  setScope({ ...scope, grace: Number(e.target.value) })
                }
              >
                {Array.from({ length: 31 }, (_, i) => (
                  <option key={i} value={i}>
                    {i} 天
                  </option>
                ))}
              </select>
            </label>
          </>
        )}
      </div>
      <p className="text-xs leading-5" style={{ color: theme.textMuted }}>
        以上选项仅本次查看生效。
        {followUp && (
          <>
            交期按采购订单分录的交货日期计算。逾期图表仅看交期早于{' '}
            {deadlineBefore(day, scope.grace)}{' '}
            且仍有欠量的有效分录。张数按单据内码去重。
          </>
        )}
        {hasInspection &&
          scope.organization &&
          (scope.organization.role === 'purchase'
            ? '检验按来源组织筛选。'
            : '检验按质检组织筛选。')}
      </p>
    </section>
  );
}
