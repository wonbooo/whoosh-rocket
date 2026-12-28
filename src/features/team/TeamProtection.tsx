import { useState } from 'react';
import { useDecision } from '@/components/shared/useDecision';
import { useKingdeeStore } from '@/store/useKingdeeStore';
import { writingOrders, actionLabels } from '../orders/batches';
import { batchLabels } from '../orders/types';
import { Card, Table, Notice } from '../office/Common';
import { useJob } from '../management/useJob';
import { useProtection, setProtection } from './orderGuard';
import { Pager } from './TeamTasks';
import { sendTeam, type Team, type TeamLock } from './client';

const states = {
  held: '处理中或中断',
  unknown: '回执待核',
  done: '已完成',
  failed: '明确未完成',
};
export default function TeamProtection({
  d,
  sync,
  page,
  history,
}: {
  d: Team;
  sync: () => Promise<void>;
  page: (value: number) => void;
  history: (id: string) => void;
}) {
  const { protection, error } = useProtection();
  const job = useJob(),
    decision = useDecision(),
    online = useKingdeeStore((s) => !!s.sessionId);
  const [lock, inspect] = useState<TeamLock>(),
    [reason, explain] = useState('');
  function change() {
    const enable = !protection;
    return job.run(
      '设置',
      async () => {
        const text = enable
          ? '启用后创建、提交、审核及下推前，向当前团队登记业务摘要。无法确认授权时将阻止发单。所有相关设备必须各自启用。' +
            (d.access?.needs
              ? '已配置权限或额度。确认后还将发送各行的币别、金额、数量、是否手工调价和部门、供方、仓库、合同、单位编码的摘要。'
              : '')
          : '关闭后此设备只使用原有的单机核单机制，其他设备无法识别新操作。';
        if (
          !(await decision.confirm(
            text,
            enable ? '为本机当前登录身份启用防重？' : '停用本机的团队防重？',
            enable ? '启用' : '停用',
          ))
        )
          return false;
        await setProtection(enable, enable && !!d.access?.needs);
      },
      enable ? '已启用团队防重' : '已停用本机团队防重',
    );
  }
  async function resolve(v: TeamLock, done: boolean) {
    await job.run(
      '核实',
      async () => {
        if (reason.trim().length < 6)
          throw new Error('请填写至少六个字的核实依据');
        if (
          !(await decision.confirm(
            done
              ? '标记后同一业务不允许再次发送。'
              : '确认已核实操作未成功，所有设备均已停止本次发送。释放后其他设备可以重新申请。',
            done ? '已确认成功？' : '确认释放此占用？',
            done ? '标记完成' : '确认未完成',
          ))
        )
          return false;
        await sendTeam('resolve', {
          fingerprint: v.fingerprint,
          attempt: v.attempt,
          status: done ? 'done' : 'failed',
          note: reason.trim(),
        });
        inspect(undefined);
        explain('');
        await sync();
      },
      '已记录核实结果',
    );
  }
  const mine = protection?.space === d.space;
  return (
    <>
      <Card
        title={
          protection
            ? '本机下单保护已启用 · ' + protection.team
            : '本机团队下单保护未启用'
        }
        sub="当前设备与登录身份单独设置。只在连接同一团队、同一账套及组织且均已启用的设备间生效。"
        action={
          <button
            className="wo-btn"
            disabled={
              !online ||
              d.me.role === 'viewer' ||
              !!job.busy ||
              !!error ||
              writingOrders()
            }
            onClick={change}
          >
            {protection ? '停用本机防重' : '启用本机防重'}
          </button>
        }
      >
        {decision.dialog}
        <div className="wo-stack">
          <Notice>
            {job.error ||
              error ||
              (protection && !mine
                ? '本机已绑定其他团队，请连接原团队后操作。'
                : '')}
          </Notice>
          <p className="wo-sub">
            创建时按整张单的类型、供方、采购员、物料、仓库、货主、保管者、数量和交期计算摘要，忽略文件名与行顺序。后续步骤按原单号与动作分别登记。不会上传订单正文或金蝶回单。拆分、合并或修改行后需另行核单。
          </p>
          {!!d.access?.needs && (
            <Notice tone="info">
              组织已配置范围或额度。启用后登记每行币别、金额、数量、手工调价标记和部门、供方、仓库、合同、单位编码摘要，不含物料名称。未定价或单位不符的受限单据会停在发单之前。
              {mine && !protection?.facts && (
                <button
                  className="wo-btn"
                  disabled={!!job.busy}
                  onClick={() =>
                    job.run('更新授权', async () => {
                      if (
                        !(await decision.confirm(
                          '将按上述范围向当前自建团队服务登记每行金额、数量和编码摘要。',
                          '确认额度登记范围？',
                          '同意并启用',
                        ))
                      )
                        return false;
                      await setProtection(true, true);
                    })
                  }
                >
                  确认额度登记范围
                </button>
              )}
            </Notice>
          )}
          <Notice tone="info">
            回执不明不会自动放行。管理员先核对本机尝试编号和金蝶原单，确认没有设备仍在发送后登记结果。中断的占用至少保留
            30 分钟。团队处置不会改变本机批次或金蝶状态。
          </Notice>
        </div>
      </Card>
      {lock && (
        <Card
          title={'核实占用 · ' + lock.attempt}
          sub={batchLabels[lock.kind].title + ' / ' + actionLabels[lock.action]}
        >
          <div className="wo-stack">
            <label className="wo-label">
              核对依据
              <textarea
                className="wo-field"
                maxLength={1000}
                value={reason}
                onChange={(e) => explain(e.target.value)}
              />
            </label>
            <div className="wo-row">
              <button
                className="wo-btn primary"
                disabled={!!job.busy}
                onClick={() => resolve(lock, true)}
              >
                已核成功
              </button>
              <button
                className="wo-btn"
                disabled={!!job.busy}
                onClick={() => resolve(lock, false)}
              >
                确认未成功并释放
              </button>
              <button className="wo-btn" onClick={() => inspect(undefined)}>
                取消
              </button>
            </div>
          </div>
        </Card>
      )}
      <Card title={'业务防重记录 · ' + d.lockCount}>
        <Table
          items={d.locks}
          columns={[
            '业务',
            '动作',
            '经办人',
            '状态',
            '最近更新',
            '尝试编号',
            '操作',
          ]}
          render={(v) => [
            batchLabels[v.kind].title,
            actionLabels[v.action],
            d.members.find((x) => x.id === v.actor)?.name,
            states[v.status],
            new Date(v.at).toLocaleString(),
            v.attempt,
            <div className="wo-row">
              <button
                className="wo-btn sm"
                onClick={() => history(v.fingerprint)}
              >
                历史
              </button>
              {d.me.role === 'admin' &&
                ['unknown', 'held'].includes(v.status) && (
                  <button
                    className="wo-btn sm"
                    onClick={() => {
                      inspect(v);
                      explain('');
                    }}
                  >
                    核实
                  </button>
                )}
            </div>,
          ]}
        />
        <Pager
          page={d.lockPage}
          count={d.lockCount}
          step={d.pageSize}
          move={page}
        />
      </Card>
    </>
  );
}
