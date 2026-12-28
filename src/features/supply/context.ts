import { practiceTitle, practiceSheets } from '@/lib/practiceExcel';
import { useNavigate } from 'react-router-dom';
import { useDecision } from '@/components/shared/useDecision';
import { businessDay } from '@/lib/businessDate';
import { useSupply } from './store';
import { useJob } from '../management/useJob';
import { useKingdeeStore } from '@/store/useKingdeeStore';
import { offerDraft } from '../procurement/sources';
import {
  draft,
  draftSchema,
  type Scenario,
  type Row,
} from '../procurement/model';
import { saveSheets, type Sheet } from '../office/files';
import { journal } from './records';
import { usePendingSummary } from '@/lib/usePendingWork';
export const pendingTitle = '业务资料编辑或导入尚未确认';
export function useDesk() {
  const hasPendingData = usePendingSummary().includes(pendingTitle);
  const s = useSupply(),
    job = useJob(),
    ask = useDecision(),
    go = useNavigate(),
    org = useKingdeeStore((v) => v.orgId);
  const handoff = (scene: Scenario, rows: Row[], label: string) =>
    job.run('转入下单', async () => {
      if (s.demo) throw Error('演练资料仅用于模拟');
      if (
        !rows.length ||
        rows.length > 5000 ||
        rows.some((v) => v.org && org && v.org !== String(org))
      )
        throw Error('请选择当前组织的 1–5,000 行有效需求');
      const d = draftSchema.parse(draft(scene, rows, label));
      if (
        !(await ask.confirm(
          label +
            ' · ' +
            rows.length +
            ' 行。将新建草稿，仍需在下单中心核验数量、价格和库存。',
          '转入下单中心？',
          '转入草稿',
        ))
      )
        return;
      await s.save((b) => {
        journal(
          b,
          s.actor,
          '转入草稿',
          d.id,
          label,
          rows
            .slice(0, 30)
            .map((v) => v.material + ' × ' + v.qty)
            .join('、')
            .slice(0, 4096),
        );
      }, '转入草稿 ' + label);
      go(offerDraft(d));
    });
  const output = (name: string, sheets: Sheet[]) =>
    job.run('生成工作簿', () =>
      saveSheets(practiceTitle(name, s.demo), practiceSheets(sheets, s.demo)),
    );
  return {
    ...s,
    hasPendingData,
    org: org ? String(org) : '',
    day: businessDay(),
    ask,
    job,
    go,
    handoff,
    output,
    data: s.book.data,
  };
}
export type Desk = ReturnType<typeof useDesk>;
