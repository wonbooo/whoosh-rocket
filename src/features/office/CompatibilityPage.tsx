import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { Link } from 'react-router-dom';
import {
  cancelReadQueue,
  clearReadCache,
  readSnapshot,
  subscribeReads,
} from '@/apis/kingdee/readPool';
import {
  createRecord,
  whenHydrated,
  replaceIfCurrent,
} from '@/lib/persistedRecord';
import { privateNamespace, useKingdeeStore } from '@/store/useKingdeeStore';
import { Card, Page, Table, Notice } from './Common';
import { useJob } from '../management/useJob';
import { useOffice } from './book';
import { saveSheets } from './files';
import {
  checkCompatibility,
  compatibilityForms,
  compatibilitySheets,
  savedCheck,
  comparison,
  type Compatibility,
} from './compatibility';
function ReadPanel() {
  const { active, queued, cached, events } = useSyncExternalStore(
    subscribeReads,
    readSnapshot,
  );
  const fresh = events.filter((v) => v.state !== '复用元数据');
  const average = fresh.length
    ? Math.round(fresh.reduce((n, v) => n + v.elapsed, 0) / fresh.length)
    : 0;
  return (
    <Card
      title="只读查询性能"
      sub={
        '进行中 ' +
        active +
        ' · 排队 ' +
        queued +
        ' · 复用请求 ' +
        events.reduce((n, t) => n + t.shared, 0) +
        ' 次 · 元数据命中 ' +
        (events.length - fresh.length) +
        ' 次 · 平均 ' +
        average +
        ' ms'
      }
    >
      <div className="wo-row">
        <button className="wo-btn sm" onClick={clearReadCache}>
          清除 {cached} 份字段缓存
        </button>
        <button
          className="wo-btn sm"
          disabled={!active && !queued}
          onClick={cancelReadQueue}
        >
          停止普通查询
        </button>
        <span className="wo-sub">
          最近 200 次记录仅保留表单标识、耗时和状态。下单预检独立读取。
        </span>
      </div>
      <details>
        <summary>查看耗时和重试</summary>
        <Table
          items={events}
          columns={[
            '时间',
            '表单',
            '方法',
            '队列 ms',
            '查询 ms',
            '合并',
            '重试',
            '状态',
          ]}
          render={(t) => [
            new Date(t.start).toLocaleTimeString(),
            t.form,
            t.method,
            t.wait,
            t.elapsed,
            t.shared,
            t.retry,
            t.state,
          ]}
        />
      </details>
    </Card>
  );
}
export default function CompatibilityPage() {
  const job = useJob(),
    mapping = useOffice((s) => s.book.mapping);
  const all = useMemo(() => compatibilityForms(mapping), [mapping]);
  const [base, baseline] = useState<Compatibility[]>([]),
    [list, set] = useState<Compatibility[]>([]);
  const [group, select] = useState('下单与资料'),
    [text, find] = useState(''),
    [bad, filter] = useState(false);
  const [raw, last] = useState<string | null | undefined>();
  const ns = privateNamespace('compatibility');
  const online = useKingdeeStore((s) => !!s.sessionId && !!s.orgId);
  useEffect(() => {
    let on = true;
    if (online)
      void whenHydrated(ns)
        .then(() => {
          if (!on) return;
          const value = createRecord(ns).get('latest');
          const rows = value ? savedCheck.parse(JSON.parse(value)) : [];
          baseline(rows);
          set(rows);
          last(value);
        })
        .catch(() => {
          if (on) last(undefined);
        });
    return () => {
      on = false;
    };
  }, [online, ns]);
  const items = all.filter(
    (v) =>
      (group === '全部' ||
        (group === '下单与资料'
          ? v.purchase || v.master
          : group === '分析与洞察'
            ? v.ids.length
            : v.scene)) &&
      [v.label, v.form, ...(v.scene?.scenes.map((s) => s.name) ?? [])]
        .join(' ')
        .toLowerCase()
        .includes(text.toLowerCase()),
  );
  const latest = new Map(list.map((t) => [t.form, t]));
  const visible = items.filter(
    (t) =>
      !bad ||
      !['已验证组织', '仅字段检查'].includes(latest.get(t.form)?.state ?? ''),
  );
  const run = (forms: typeof all) =>
    job.start(
      '自检',
      async (signal, progress, guard) => {
        const result = new Map(latest);
        let n = 0;
        for (const spec of forms) {
          guard();
          progress(
            '只读检查 ' + ++n + ' / ' + forms.length + ' · ' + spec.label,
          );
          const res = await checkCompatibility(spec, signal);
          guard();
          result.set(res.form, res);
          set([...result.values()]);
        }
      },
      '只读自检完成',
    );
  return (
    <Page
      title="账套自检"
      sub="手动读取字段定义和最多一条本组织标识。不会登录其他账套、保存样本、尝试制单或修改金蝶。组织验证通过仍需核对实际业务权限。"
      action={
        <Link className="wo-btn" to="/work/scenes">
          业务场景与映射
        </Link>
      }
    >
      <Notice>{job.error}</Notice>
      <Card
        title={'表单兼容性 · 当前 ' + visible.length + ' 张'}
        sub={
          '已检查 ' +
          list.length +
          ' 张 · 需处理 ' +
          list.filter(
            (t) =>
              t.issues.length ||
              ['未能核实', '权限受限', '组织不符'].includes(t.state),
          ).length +
          ' 张 · 无可见样本 ' +
          list.filter((t) => t.state === '无可见样本').length +
          ' 张'
        }
      >
        <div className="wo-row">
          <select
            aria-label="检查模块"
            className="wo-field"
            value={group}
            onChange={(e) => select(e.target.value)}
          >
            {['下单与资料', '分析与洞察', '业务场景', '全部'].map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
          <input
            className="wo-field"
            aria-label="筛选表单"
            placeholder="表单、编码或场景"
            value={text}
            onChange={(e) => find(e.target.value)}
          />
          <label>
            <input
              type="checkbox"
              checked={bad}
              onChange={(e) => filter(e.target.checked)}
            />{' '}
            隐藏通过项
          </label>
          <button
            className="wo-btn primary"
            disabled={!!job.busy || !online || !visible.length}
            onClick={() => run(visible)}
          >
            检查当前列表
          </button>
          {job.progress && (
            <button className="wo-btn" onClick={job.stop}>
              停止 · {job.progress}
            </button>
          )}
          <button
            className="wo-btn"
            disabled={!list.length || !!job.busy}
            onClick={() =>
              job.run('导出', () =>
                saveSheets('账套自检报告', compatibilitySheets(list, base)),
              )
            }
          >
            导出全部结果
          </button>
          <button
            className="wo-btn"
            disabled={!list.length || !!job.busy || raw === undefined}
            onClick={() =>
              job.run(
                '保存',
                async () => {
                  const next = JSON.stringify(savedCheck.parse(list));
                  if (
                    !(await replaceIfCurrent(
                      createRecord(ns),
                      'latest',
                      raw!,
                      next,
                    ))
                  )
                    throw Error('上次检查记录已变更，请重新打开');
                  baseline(list);
                  last(next);
                },
                '已保存为本机对比基准',
              )
            }
          >
            保存对比基准
          </button>
        </div>
        <Table
          items={visible}
          columns={[
            '表单与编码',
            '覆盖范围',
            '结果',
            '字段数',
            '对比基准',
            '操作',
          ]}
          render={(t) => {
            const v = latest.get(t.form);
            return [
              <>
                {t.label}
                <p className="wo-sub">{t.form}</p>
              </>,
              [
                t.purchase ? '下单' : '',
                t.master ? '资料' : '',
                t.scene ? t.scene.scenes.length + ' 个场景' : '',
                t.ids.length ? t.ids.length + ' 个分析' : '',
              ]
                .filter(Boolean)
                .join(' · '),
              v ? (
                <>
                  <b>{v.state}</b>{' '}
                  <small>{new Date(v.time).toLocaleString()}</small>
                  {v.issues.length + v.tips.length + v.features.length > 0 && (
                    <details>
                      <summary>
                        差异 {v.issues.length} · 建议 {v.tips.length}
                      </summary>
                      <div
                        style={{
                          maxWidth: 460,
                          whiteSpace: 'normal',
                          overflowWrap: 'anywhere',
                        }}
                      >
                        {[...v.issues, ...v.tips].map((s, i) => (
                          <p key={i}>{s}</p>
                        ))}
                        <p className="wo-sub">{v.features.join('、')}</p>
                      </div>
                    </details>
                  )}
                </>
              ) : (
                '未检查'
              ),
              v?.count ?? '—',
              v ? comparison(v, base) : '—',
              <button
                className="wo-btn sm"
                disabled={!online || !!job.busy}
                onClick={() => run([t])}
              >
                只读检查
              </button>,
            ];
          }}
        />
      </Card>
      <ReadPanel />
    </Page>
  );
}
