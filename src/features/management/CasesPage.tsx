import { useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { useBusinessDay } from '@/lib/useBusinessDay';
import { connectionKey, useKingdeeStore } from '@/store/useKingdeeStore';
import { Page, Table, SearchBox, Card, Notice } from '../office/Common';
import { updateOffice, useOffice } from '../office/book';
import { useEvents } from '../office/useEvents';
import { move } from '../insights/dates';
import { saveSheets } from '../office/files';
import {
  states,
  type Case,
  type Origin,
  type CaseEvent,
  issueOrigin,
} from './records';
import {
  lastEvent,
  caseSheets,
  sameIssue,
  saveCase,
  transition,
  makeCase,
  overDue,
  recordEvidence,
} from './cases';
import { Field, Pick, Metrics, FindBill } from './Kit';
import { useJob } from './useJob';
import { sceneById } from '../scenarios/registry';
import { scenarioPath } from '../scenarios/sections';

function AutoCase({ actor }: { actor: string }) {
  const current = useOffice((s) => s.book.autoCase);
  const { alerts } = useEvents();
  const [owner, assign] = useState(current?.owner ?? actor),
    [days, set] = useState(String(current?.days ?? 3)),
    [kinds, pick] = useState(current?.kinds ?? []);
  const work = useJob();
  const available = [
    ...new Set([
      ...kinds,
      ...alerts.filter((a) => a.source !== 'task').map((a) => a.kind),
    ]),
  ];
  return (
    <Card>
      <details>
        <summary className="cursor-pointer text-sm font-medium">
          预警自动分派 ·{' '}
          {current
            ? current.kinds.length + ' 类，负责人 ' + current.owner
            : '未开启'}
        </summary>
        <div className="wo-stack mt-3">
          <p className="wo-sub">
            从最近一次已扫描到的预警类型中选取。可在预警中心刷新。仅在后续业务扫描时创建本机异常，同一来源合并，依据改变且再次命中会重开。未命中不会自动关闭。
          </p>
          <div className="wo-row">
            <Field name="默认负责人" value={owner} change={assign} />
            <Field
              type="number"
              min={0}
              max={99}
              name="处理时限（天）"
              value={days}
              change={set}
            />
          </div>
          <div className="wo-row">
            {available.map((k) => (
              <label className="text-sm" key={k}>
                <input
                  type="checkbox"
                  checked={kinds.includes(k)}
                  onChange={(e) =>
                    pick(
                      e.target.checked
                        ? [...kinds, k]
                        : kinds.filter((n) => n !== k),
                    )
                  }
                />{' '}
                {k}
              </label>
            ))}
            <Link className="wo-btn sm" to="/work/alerts">
              到预警中心扫描
            </Link>
          </div>
          <div className="wo-row">
            <button
              className="wo-btn"
              disabled={!kinds.length || !owner.trim() || !days || !!work.busy}
              onClick={() =>
                work.run(
                  '启用',
                  () =>
                    updateOffice((d) => {
                      d.autoCase = {
                        owner: owner.trim(),
                        days: Number(days),
                        kinds,
                      };
                    }),
                  '分派规则已保存',
                )
              }
            >
              保存并启用
            </button>
            {current && (
              <button
                className="wo-btn"
                disabled={!!work.busy}
                onClick={() =>
                  work.run(
                    '停用',
                    () =>
                      updateOffice((d) => {
                        delete d.autoCase;
                      }),
                    '规则已停用',
                  )
                }
              >
                停用分派
              </button>
            )}
          </div>
          <Notice>{work.error}</Notice>
        </div>
      </details>
    </Card>
  );
}
function Editor({
  origin,
  old,
  actor,
  today,
  close,
  saved,
}: {
  origin: Origin;
  old?: Case;
  actor: string;
  today: string;
  close: () => void;
  saved: (c: Case) => void;
}) {
  const previous = old && lastEvent(old);
  const [owner, assign] = useState(previous?.owner ?? actor),
    [due, date] = useState(previous?.due ?? move(today, 3)),
    [note, write] = useState(''),
    [promise, commit] = useState(previous?.promise ?? ''),
    [name, title] = useState(origin.title);
  const [manual, confirm] = useState(false);
  const job = useJob();
  const connected = useKingdeeStore((s) => !!s.sessionId);
  const scene = sceneById(origin.scene);
  const closed = previous?.state === '已关闭';
  const review = previous?.state === '待复核';
  const a = { owner: owner.trim(), due, actor, note: note.trim(), promise };
  async function store(c: Case) {
    if (!c.demo) await updateOffice((d) => saveCase(d, c, old));
    saved(c);
  }
  function submit(state: CaseEvent['state']) {
    return job.run(
      '保存',
      () =>
        store(
          old
            ? transition(old, a, state, undefined, manual)
            : makeCase({ ...origin, title: name.trim() }, a),
        ),
      origin.demo
        ? '已更新虚构演练'
        : connected
          ? '处理记录已保存'
          : '已临时保存，刷新或连接后清除',
    );
  }
  return (
    <Card
      title={old ? old.title : '登记异常 · ' + origin.type}
      sub={
        old
          ? previous?.state +
            ' · ' +
            previous?.check +
            ' · 共 ' +
            old.events.length +
            ' 条记录'
          : '只写本机，团队共享请到团队协作中选择发布。'
      }
      action={
        <button className="wo-btn sm" disabled={!!job.busy} onClick={close}>
          收起
        </button>
      }
    >
      <div className="wo-stack">
        {origin.demo && (
          <Notice tone="info">
            虚构演练 · 不读金蝶、不保存到个人或团队记录。
          </Notice>
        )}
        <div className="mg-panel">
          <div className="wo-row">
            <span className="wo-badge">{origin.type}</span>
            <FindBill value={origin.bill ?? ''} example={!!origin.demo} />
            {origin.vendor}
            {origin.entry && ' · 分录 ' + origin.entry}
            {scene && (
              <Link
                className="wo-btn sm"
                to={
                  origin.type === '对账'
                    ? '/work/accuracy?scene=' + scene.id
                    : scenarioPath(scene)
                }
              >
                回到核对入口
              </Link>
            )}
          </div>
          {origin.evidence && (
            <div className="mg-evidence mt-2">{origin.evidence}</div>
          )}
        </div>
        <fieldset className="wo-stack" disabled={!!job.busy}>
          {!old && (
            <Field
              name="事项名称"
              value={name}
              change={title}
              hint="问题与受影响单据"
            />
          )}
          <div className="mg-fields">
            <Field name="负责人" value={owner} change={assign} />
            <Field name="截止日" type="date" value={due} change={date} />
            <Field
              name="供应商承诺日（选填）"
              type="date"
              value={promise}
              change={commit}
            />
          </div>
          <label className="wo-label">
            处理记录与复核依据
            <textarea
              className="wo-field w-full"
              rows={3}
              value={note}
              onChange={(e) => write(e.target.value)}
              maxLength={1000}
              placeholder="记录沟通结论、措施、凭证号和结果"
            />
          </label>
          {review && previous.check !== '已消除' && (
            <label className="wo-row text-sm">
              <input
                type="checkbox"
                checked={manual}
                onChange={(e) => confirm(e.target.checked)}
              />
              已人工核实原单并在记录中填写依据
            </label>
          )}
          <div className="wo-row">
            {!old ? (
              <button
                className="wo-btn primary"
                onClick={() => submit('待处理')}
              >
                登记并分派
              </button>
            ) : (
              <>
                {!closed && (
                  <>
                    <button className="wo-btn" onClick={() => submit('处理中')}>
                      记录处理 / 改派
                    </button>
                    {!review && (
                      <button
                        className="wo-btn"
                        onClick={() => submit('待复核')}
                      >
                        提交复核
                      </button>
                    )}
                  </>
                )}
                {closed && (
                  <button className="wo-btn" onClick={() => submit('已重开')}>
                    重新打开
                  </button>
                )}
                {origin.demo ? (
                  <button
                    className="wo-btn"
                    onClick={() =>
                      job.run('模拟', () =>
                        store(
                          recordEvidence(
                            old,
                            {
                              check: closed ? '仍有异常' : '已消除',
                              note: closed
                                ? '模拟再次发现欠货'
                                : '模拟回读已收齐',
                              remaining: closed ? 10 : 0,
                            },
                            actor,
                          ),
                        ),
                      )
                    }
                  >
                    模拟回读
                  </button>
                ) : (
                  ['预警', '跟单', '场景', '采购勾稽'].includes(old.type) && (
                    <button
                      className="wo-btn"
                      disabled={
                        !connected ||
                        !!note.trim() ||
                        owner !== previous?.owner ||
                        due !== previous.due ||
                        promise !== (previous.promise ?? '')
                      }
                      title="先保存正在编辑的内容，再读取最新业务状态"
                      onClick={() =>
                        job.start('回读', async (signal, progress, guard) => {
                          const { recheck } = await import('./caseReview');
                          guard();
                          const proof = await recheck(
                            old,
                            today,
                            signal,
                            progress,
                          );
                          guard();
                          if (closed && proof.check !== '仍有异常')
                            throw new Error('已关闭状态未变化 · ' + proof.note);
                          await store(recordEvidence(old, proof, actor));
                        })
                      }
                    >
                      回读原单
                    </button>
                  )
                )}
                {review && (
                  <button
                    className="wo-btn primary"
                    disabled={previous.check !== '已消除' && !manual}
                    onClick={() => submit('已关闭')}
                  >
                    复核并关闭
                  </button>
                )}
              </>
            )}
          </div>
        </fieldset>
        {job.progress && (
          <button className="wo-btn" onClick={job.stop}>
            {job.progress} · 停止
          </button>
        )}
        <Notice>{job.error}</Notice>
        {old && (
          <div className="mg-fold">
            {[...old.events].reverse().map((e, i) => (
              <div className="mg-log" key={i}>
                <strong>
                  {e.state} · {e.check}
                </strong>{' '}
                <small>
                  {new Date(e.at).toLocaleString()} · {e.actor}
                </small>
                <p>
                  负责人 {e.owner} · 截止 {e.due}
                  {e.promise ? ' · 承诺 ' + e.promise : ''}
                  {e.remaining != null ? ' · 待收 ' + e.remaining : ''}
                </p>
                <p>{e.note}</p>
              </div>
            ))}
          </div>
        )}
      </div>
    </Card>
  );
}
export default function CasesPage() {
  const day = useBusinessDay(),
    { state } = useLocation(),
    [params] = useSearchParams();
  const scope = useKingdeeStore(connectionKey),
    online = useKingdeeStore((s) => !!s.sessionId),
    actor = useKingdeeStore((s) => s.userName || s.username || '本机经办人');
  const records = useOffice((s) => s.book.cases) ?? [];
  const [demo, simulate] = useState<Case>();
  const [origin, choose] = useState<Origin | undefined>(() => {
    if (state?.scope === scope) {
      const v = issueOrigin.safeParse(state.origin);
      if (v.success) return v.data;
    }
    return records.find((r) => r.id === params.get('case'));
  });
  const [q, filter] = useState(''),
    [category, pick] = useState('未关闭'),
    [owner, assign] = useState('全部');
  const job = useJob();
  const active = records.filter((c) => lastEvent(c).state !== '已关闭');
  const late = active.filter((c) => overDue(c, day));
  const visible = records.filter((c) => {
    const e = lastEvent(c);
    return (
      (owner === '全部' || e.owner === owner) &&
      (category === '全部' ||
        (category === '未关闭'
          ? e.state !== '已关闭'
          : category === '已逾期'
            ? overDue(c, day)
            : category === e.state)) &&
      [c.type, c.title, c.bill, c.vendor, c.evidence, e.note]
        .join(' ')
        .toLowerCase()
        .includes(q.toLowerCase().trim())
    );
  });
  const edited = origin?.demo
    ? demo
    : origin
      ? records.find((r) => sameIssue(origin, r))
      : undefined;
  function open(o: Origin) {
    simulate(undefined);
    choose(o);
    window.scrollTo({ top: 0, behavior: 'instant' });
  }
  const launch = (sample: boolean) =>
    open({
      type: '手动',
      key: crypto.randomUUID(),
      title: sample ? '示例 · 供应商延期交货' : '',
      evidence: sample ? '虚构来料尚欠 10 件，请联系供应商确认补齐日期。' : '',
      demo: sample,
    });
  return (
    <Page
      title="异常处理中心"
      sub="从预警、采购、对账和供应商记录转入，跟踪责任人、承诺、复核证据和重新打开的原因。"
      action={
        <div className="wo-row">
          <button className="wo-btn" onClick={() => launch(true)}>
            查看虚构示例
          </button>
          <button className="wo-btn primary" onClick={() => launch(false)}>
            新增异常
          </button>
        </div>
      }
    >
      <Metrics
        items={[
          [
            '待处理',
            active.filter((c) => lastEvent(c).state === '待处理').length,
          ],
          [
            '进行中及重开',
            active.filter((c) =>
              ['处理中', '已重开'].includes(lastEvent(c).state),
            ).length,
          ],
          [
            '待复核',
            active.filter((c) => lastEvent(c).state === '待复核').length,
          ],
          ['已逾期', late.length, '仅统计尚未关闭的记录'],
        ]}
      />
      {origin && (
        <Editor
          key={origin.key + '-' + edited?.events.length}
          origin={edited ?? origin}
          old={edited}
          actor={actor}
          today={day}
          close={() => choose(undefined)}
          saved={(c) => {
            if (c.demo) simulate(c);
            choose(c);
          }}
        />
      )}
      {online && <AutoCase actor={actor} />}
      <Card
        title={'本机事项 · ' + visible.length}
        action={
          <div className="wo-row">
            <Link className="wo-btn" to="/work/team">
              团队协作
            </Link>
            <button
              className="wo-btn"
              disabled={!visible.length || !!job.busy}
              onClick={() =>
                job.run('导出', () =>
                  saveSheets('异常与复核历史', caseSheets(visible)),
                )
              }
            >
              导出记录
            </button>
          </div>
        }
      >
        <div className="wo-row mb-3">
          <SearchBox
            value={q}
            onChange={filter}
            placeholder="搜索事项、单号、供应商"
          />
          <Pick
            name="负责人"
            items={['全部', ...new Set(records.map((c) => lastEvent(c).owner))]}
            value={owner}
            change={assign}
          />
          <Pick
            name="处理状态"
            items={['未关闭', '已逾期', '全部', ...states]}
            value={category}
            change={pick}
          />
        </div>
        <Notice>{job.error}</Notice>
        <Table
          columns={[
            '来源',
            '事项',
            '负责人',
            '截止日',
            '状态',
            '最近核对',
            '承诺日',
            '操作',
          ]}
          items={visible}
          render={(c) => {
            const e = lastEvent(c);
            return [
              c.type,
              c.title,
              e.owner,
              <span className={overDue(c, day) ? 'wo-warn' : ''}>{e.due}</span>,
              e.state,
              e.check,
              e.promise,
              <button className="wo-btn sm" onClick={() => open(c)}>
                查看处理
              </button>,
            ];
          }}
          empty="暂无匹配事项。在预警、跟单或对账明细中选择「转为异常」，或新增一项。"
        />
      </Card>
    </Page>
  );
}
