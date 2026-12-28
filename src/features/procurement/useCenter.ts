import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useKingdeeStore } from '@/store/useKingdeeStore';
import { useWriteBlocked } from '@/apis/kingdee/access';
import { usePendingWork } from '@/lib/usePendingWork';
import { useDecision } from '@/components/shared/useDecision';
import { useJob } from '../management/useJob';
import { useBatches } from '../orders/batches';
import { executeBatch } from '../orders/operations';
import { saveSheets } from '../office/files';
import { committed } from './evidence';
import { change } from './drafts';
import {
  draft,
  scenarios,
  type Draft,
  type Row,
  type Scenario,
  type Field,
} from './model';
import { compareChecks, type Difference } from './changes';
import { usePreview } from './usePreview';
import { currentWorkspace, mutate, saveDraft, useWorkspace } from './workspace';
import { freezeOrder, prepareOrder, type Checked } from './gate';
import { draftSheets, orderSheets } from './export';
import type { Approval } from './ticket';
import { applyEntryDefaults } from './drafts';
export const steps = [
  '准备需求',
  '匹配与编辑',
  '风险预检',
  '分单与预算',
  '核对创建',
  '回执与跟单',
] as const;
export const menus = {
  prepare: '快速下单',
  smart: '智能补货',
  demand: '需求池',
  drafts: '草稿箱',
  lists: '常用清单',
  review: '团队审批',
  history: '历史复购',
  exceptions: '异常处理',
  tracking: '到货跟踪',
  stats: '下单统计',
  settings: '下单设置',
};
export type Menu = keyof typeof menus;
export function useCenter(
  welcome: Draft | undefined,
  initial: Menu,
  initialStep = 0,
) {
  const workspace = useWorkspace(),
    w = workspace.value,
    job = useJob(),
    ask = useDecision(),
    history = useBatches(),
    blocked = useWriteBlocked();
  const session = useKingdeeStore(),
    org = session.orgId ? String(session.orgId) : '',
    online = !!session.sessionId && !!org;
  const actor = session.userName || session.username || '本机离线';
  const [tab, show] = useState<Menu>(initial),
    [step, goto] = useState(initialStep);
  const [d, setDraft] = useState<Draft>(
    () =>
      welcome ??
      w.drafts.find((v) => v.draft.id === w.active && !v.archived)?.draft ??
      draft(),
  );
  const [selected, select] = useState<Set<string>>(new Set());
  const [stack, undoStack] = useState<Draft[]>([]),
    [future, redoStack] = useState<Draft[]>([]);
  const [checked, setChecked] = useState<Checked>();
  const priorCheck = useRef<Checked | undefined>(undefined);
  const [differences, diff] = useState<Difference[]>([]);
  const [approval, setApproval] = useState<Approval>(),
    [confirmed, confirm] = useState(false);
  const [batchId, setBatchId] = useState('');
  const [jump, focus] = useState<{ id: string; field?: Field }>();
  const [saveError, fail] = useState('');
  const [dirty, mark] = useState(!!welcome);
  const booted = useRef(!!welcome || workspace.ready);
  const current = useRef(d);
  useEffect(() => {
    if (workspace.ready && !booted.current) {
      booted.current = true;
      const last = w.drafts.find(
        (v) => v.draft.id === w.active && !v.archived,
      )?.draft;
      if (last) {
        current.current = last;
        setDraft(last);
      }
    }
  }, [workspace.ready, w]);
  usePendingWork('下单草稿保存中', dirty);
  const pending = useRef<Draft | undefined>(undefined);
  const gen = session.generation;
  const save = useCallback(
    async (value: Draft, checkpoint = false) => {
      await saveDraft(value, checkpoint, gen);
      if (current.current === value) {
        pending.current = undefined;
        mark(false);
        fail('');
      }
    },
    [gen],
  );
  useEffect(() => {
    if (!dirty || !workspace.ready || workspace.error || !booted.current)
      return;
    pending.current = d;
    const t = setTimeout(() => {
      void save(d).catch((e) => fail((e as Error).message));
    }, 420);
    return () => clearTimeout(t);
  }, [d, dirty, workspace.ready, workspace.error, save]);
  useEffect(() => {
    const flush = () => {
      if (pending.current)
        void saveDraft(pending.current, false, gen).catch(() => {});
    };
    window.addEventListener('pagehide', flush);
    return () => {
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, [gen]);
  const used = useMemo(() => committed(history.batches), [history.batches]);
  const valid =
    checked?.draft === d &&
    checked?.live.org === org &&
    checked?.basis.settings === w.settings &&
    checked?.basis.demand === w.demand;
  const audit = valid ? checked : undefined;
  const { check, calculating } = usePreview(d, w, org, used, audit?.check);
  function invalidate(reset = false) {
    if (reset) setChecked(undefined);
    setApproval(undefined);
    confirm(false);
  }
  function jumpTo(n: number) {
    job.setError('');
    show('prepare');
    goto(n);
  }
  function locate(id: string, field?: Field) {
    focus({ id, field });
    jumpTo(1);
  }
  function replace(value: Draft, needsSave = true) {
    current.current = value;
    setDraft(value);
    mark(needsSave);
    fail('');
    pending.current = needsSave ? value : undefined;
  }
  function edit(patch: Partial<Draft>, label: string) {
    try {
      const previous = current.current;
      const next = change(previous, patch, actor, label);
      undoStack((v) => [...v.slice(-24), previous]);
      redoStack([]);
      invalidate();
      replace(next);
      job.setError('');
    } catch (e) {
      job.setError((e as Error).message);
    }
  }
  function timeTravel(back: boolean) {
    const value = (back ? stack : future).at(-1);
    if (!value) return;
    if (back) {
      undoStack(stack.slice(0, -1));
      redoStack([...future, d]);
    } else {
      redoStack(future.slice(0, -1));
      undoStack([...stack, d]);
    }
    replace(
      change(d, { ...value, edits: d.edits }, actor, back ? '撤销' : '重做'),
    );
    invalidate();
    select(new Set());
  }
  async function open(next: Draft, n = 1, existing = false) {
    if (dirty) await save(d);
    if (!existing && !next.rows.length && !next.rev) {
      if (w.active)
        await mutate(
          (book) => {
            book.active = '';
          },
          '',
          gen,
        );
    } else if (!existing || w.active !== next.id)
      await saveDraft(next, false, gen);
    invalidate(true);
    replace(next, false);
    undoStack([]);
    redoStack([]);
    select(new Set());
    focus(undefined);
    setBatchId('');
    jumpTo(n);
  }
  function fresh(scene: Scenario = d.scenario) {
    return job.run('新建', () => open(draft(scene), 0));
  }
  function append(rows: Row[], label: string) {
    if (!rows.length) throw new Error('未找到可添加的业务行');
    const updated = change(
      d,
      {
        rows: [
          ...d.rows,
          ...rows.map((r) => applyEntryDefaults(r, d.scenario, w.settings)),
        ],
      },
      actor,
      label,
    );
    undoStack([...stack.slice(-24), d]);
    redoStack([]);
    invalidate();
    replace(updated);
    select(new Set(rows.map((r) => r.id)));
    locate(rows[0].id);
  }
  function verify() {
    return job.start(
      '核验',
      async (signal, progress, guard) => {
        if (dirty) await save(d);
        invalidate(true);
        const next = await prepareOrder(d, signal, progress);
        guard();
        if (current.current !== d) throw new Error('草稿已变化，请重新核验');
        if (next.check.triggers.length) {
          const { recordTriggers } = await import('../supply/triggers');
          await recordTriggers(next, actor, gen);
          guard();
          if (current.current !== d) throw Error('核验期间草稿已变更');
        }
        diff(compareChecks(priorCheck.current, next));
        priorCheck.current = next;
        setChecked(next);
        jumpTo(step === 4 && !next.check.blocked.length ? 4 : 2);
      },
      '已完成在线预检，请查看阻止项与风险',
    );
  }
  const batch = history.batches.find((b) => b.id === batchId);
  const readonly =
    blocked ||
    !!history.error ||
    !history.ready ||
    !online ||
    !!workspace.error ||
    !!saveError;
  async function create() {
    if (!audit || readonly || current.current !== d)
      throw new Error('请先保存并完成在线核对');
    const currentBatch = freezeOrder(
      audit,
      (await currentWorkspace()).settings,
      confirmed,
      approval,
    );
    const list = check.totals.amounts;
    if (
      !(await ask.confirm(
        [
          session.acctName + ' · ' + (session.orgName || org) + ' · ' + actor,
          d.title +
            ' · ' +
            d.rows.length +
            ' 行 · ' +
            currentBatch.documentDate,
          ...list
            .slice(0, 20)
            .map((v) =>
              [
                v.supplier,
                v.department,
                v.currency,
                v.unpriced
                  ? '有 ' + v.unpriced + ' 行未计价'
                  : '含税含运 ' + v.total,
              ]
                .filter(Boolean)
                .join(' / '),
            ),
          list.length > 20
            ? '另有 ' +
              (list.length - 20) +
              ' 项预算，请确保已在分单与预算页逐项核对。'
            : '',
          '仅创建当前预览中的单据。运费、合同与来源分配记录留在本机，不自动提交、审核或下推。若核验结果变化将停止发送。',
          d.comment,
        ]
          .filter(Boolean)
          .join('\n'),
        '确认创建 ' +
          currentBatch.items.length +
          ' 张' +
          scenarios[d.scenario][0] +
          '？',
        '确认创建',
      ))
    )
      return;
    if (current.current !== d) throw new Error('草稿变化，请重新确认');
    let started = false;
    try {
      await executeBatch(
        currentBatch,
        'create',
        currentBatch.items.map((i) => i.id),
        true,
        () => {
          started = true;
          setBatchId(currentBatch.id);
          jumpTo(5);
        },
      );
    } finally {
      invalidate(true);
      if (started) {
        await mutate(
          (book) => {
            const match = book.drafts.find((v) => v.draft.id === d.id);
            if (match) match.archived = true;
            if (book.active === d.id) book.active = '';
          },
          '已登记批次 ' + currentBatch.id,
          gen,
        );
        replace(draft(d.scenario), false);
        undoStack([]);
        redoStack([]);
        select(new Set());
      }
    }
  }
  const template = () =>
    job.run('模板', () =>
      saveSheets(scenarios[d.scenario][0] + '模板', orderSheets(d.scenario)),
    );
  const output = () =>
    job.run('导出', () => {
      if (calculating) throw Error('正在计算复核结果，请稍后导出');
      return saveSheets(d.title + ' · 复核稿', draftSheets(d, check));
    });
  return {
    session,
    actor,
    history,
    used,
    tab,
    show,
    step,
    jumpTo,
    d,
    edit,
    open,
    fresh,
    append,
    verify,
    template,
    output,
    batch,
    batchId,
    job,
    ask,
    w,
    workspace,
    check,
    calculating,
    online,
    org,
    readonly,
    blocked,
    saveError,
    dirty,
    save,
    selected,
    select,
    undo: () => timeTravel(true),
    redo: () => timeTravel(false),
    canUndo: !!stack.length,
    canRedo: !!future.length,
    jump,
    locate,
    checked,
    differences,
    audit,
    invalidate,
    approval,
    setApproval,
    confirmed,
    confirm,
    create,
  };
}
export type Center = ReturnType<typeof useCenter>;
