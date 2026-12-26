import { useMemo, useRef, useState, useEffect } from 'react';
import { useBusinessDay } from '@/lib/useBusinessDay';
import { useKingdeeStore, connectionKey } from '@/store/useKingdeeStore';
import { useAction } from '../office/useAction';
import { Notice } from '../office/Common';
import { demoRun } from './demo';
import { SceneResults } from './SceneResults';
import { sceneById } from './registry';
import { readScenario } from './run';
import { grainOf, scopeText } from './settings';
import { sources } from './sources';
export default function ScenarioPreview({ id }: { id: string }) {
  const day = useBusinessDay();
  const scene = sceneById(id)!;
  const run = useMemo(() => demoRun({ id }, day), [id, day]);
  return (
    <div className="sc-preview">
      <SceneResults scene={scene} run={run} view={run.options} compact />
    </div>
  );
}
export function ScenarioCheck({ id }: { id: string }) {
  const scope = useKingdeeStore(connectionKey);
  const online = useKingdeeStore((s) => !!s.sessionId && !!s.orgId);
  const scene = sceneById(id)!;
  const { run, error, busy } = useAction();
  const ctl = useRef<AbortController | null>(null);
  const [status, set] = useState('');
  useEffect(() => () => ctl.current?.abort(), [scope, id]);
  return (
    <div className="wo-stack">
      <p className="wo-sub">
        {scene.sources.map((id) => sources[id].label).join('、')} ·{' '}
        {grainOf(scene)} · {scopeText(scene)}
      </p>
      {!online ? (
        <p className="wo-sub">
          离线看板仅在当前会话可用。连接金蝶后可以查询当前组织。
        </p>
      ) : (
        <div className="wo-row">
          <button
            type="button"
            disabled={!!busy}
            className="wo-btn sm"
            onClick={() =>
              run('核对', async () => {
                set('');
                const c = new AbortController();
                ctl.current = c;
                const result = await readScenario(
                  { id },
                  c.signal,
                  undefined,
                  undefined,
                  true,
                );
                c.signal.throwIfAborted();
                const empty = result.perSource.filter((x) => !x.count).length;
                set(
                  empty
                    ? '查询通过，' + empty + ' 张表在预检范围未见有效分录。'
                    : '各来源样本可读取，完整结果以查询为准。',
                );
              })
            }
          >
            {busy ? '核对中…' : '只读预检'}
          </button>
          <span className="wo-sub">默认范围 · 每表最多 3 行</span>
        </div>
      )}
      <Notice>{error}</Notice>
      <Notice tone="ok">{status}</Notice>
    </div>
  );
}
