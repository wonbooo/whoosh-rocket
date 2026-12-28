import { freshReads } from '@/apis/kingdee/readPool';
import { kingdeeApi } from '@/apis/kingdee/api';
import { assertGeneration, useKingdeeStore } from '@/store/useKingdeeStore';
import type { OrderLine } from './types';

export interface MasterCheck {
  issues: string[];
  unverified: string[];
  checked: number;
}
export async function checkMasters(
  lines: OrderLine[],
  signal?: AbortSignal,
): Promise<MasterCheck> {
  const { generation, sessionId, orgId } = useKingdeeStore.getState();
  if (!sessionId || !orgId || !Number.isSafeInteger(orgId))
    throw new Error('请先连接金蝶并确认当前组织');
  signal = freshReads(signal ?? new AbortController().signal);
  const result: MasterCheck = { issues: [], unverified: [], checked: 0 };
  const sources = [
    ['BD_Supplier', 'supplier', '供应商'],
    ['BD_MATERIAL', 'materialNumber', '物料'],
    ['BD_STOCK', 'warehouse', '仓库'],
  ] as const;
  for (const [formId, key, label] of sources) {
    const codes = [...new Set(lines.map((r) => r[key]).filter(Boolean))];
    for (let offset = 0; offset < codes.length; offset += 80) {
      signal?.throwIfAborted();
      assertGeneration(generation);
      const set = codes.slice(offset, offset + 80);
      try {
        const filter = set
          .map((s) => "'" + s.replaceAll("'", "''") + "'")
          .join(',');
        const data = await kingdeeApi.queryBill<unknown[]>({
          formId,
          signal,
          fieldKeys: 'FNumber,FDocumentStatus,FForbidStatus',
          filterString:
            'FUseOrgId = ' + orgId + ' AND FNumber IN (' + filter + ')',
          orderString: 'FID ASC',
          topCount: 0,
          limit: 2000,
        });
        signal?.throwIfAborted();
        assertGeneration(generation);
        if (data.truncated) throw new Error('查询超限');
        for (const code of set) {
          const found = data.rows.filter((r) => String(r[0]) === code);
          if (!found.length)
            result.unverified.push(
              label + ' ' + code + ' 在当前组织未查到，请复核资料与查看权限',
            );
          else if (!found.some((r) => r[1] === 'C' && r[2] === 'A'))
            result.issues.push(label + ' ' + code + ' 未审核或已禁用');
          else result.checked++;
        }
      } catch {
        signal?.throwIfAborted();
        assertGeneration(generation);
        result.unverified.push(
          label + '资料查询受限，请在金蝶手工核对 ' + set.length + ' 项',
        );
      }
    }
  }
  return result;
}
