import { VideoImportMode, type ImportMode } from './VideoImportMode';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { open } from '@tauri-apps/plugin-dialog';
import { useEffect, useMemo, useRef, useState } from 'react';
import { loadPackBase, type PetConfig, type PetPackInfo } from '../config';
import {
  type ActionTarget,
  addAction,
  referencedActions,
  removeAction,
} from './action-config';
import { useDecision } from '@/components/shared/useDecision';
import { PetImportDialog } from './PetImportDialog';

type OverlayInfo = { config?: string; dir: string; assets: string[] };
type ImportLog = { kind: 'log'; line: string };

const WORK_LABELS = ['思考', '忙碌', '整理', '等待', '成功', '出错'];

const stem = (path: string): string => {
  const file = path.split(/[\\/]/).pop() ?? path;
  return file.replace(/\.[^.]+$/, '');
};

function Group({
  title,
  names,
  labels,
  disabled,
  onDelete,
}: {
  title: string;
  names: string[];
  labels: Record<string, string>;
  disabled: boolean;
  onDelete: (name: string) => void;
}) {
  if (names.length === 0) return null;
  return (
    <div className="rounded-xl border border-black/[0.06] bg-white/50 p-2">
      <div className="mb-1 flex items-center gap-2 px-1">
        <span className="text-[12px] font-semibold">{title}</span>
        <span className="text-[10px] text-[rgba(43,43,43,0.4)]">
          {names.length}
        </span>
      </div>
      <div className="flex flex-col">
        {names.map((name) => (
          <div
            key={name}
            className="flex items-center gap-2 border-t border-black/[0.04] px-1 py-1 first:border-0"
          >
            <span className="min-w-0 flex-1 truncate text-[12px]" title={name}>
              {labels[name] ? `${labels[name]}（${name}）` : name}
            </span>
            <button
              type="button"
              className="cute-btn !px-2 !py-0.5 text-[10px]"
              onClick={() => onDelete(name)}
              disabled={disabled}
            >
              删除
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

/** 设置页的宠物管理：宠物包增删 + 当前宠物动作增删。 */
export function PetManagePanel({
  packs,
  selectedPack,
  onSelectPack,
  onPacksChanged,
  onConfigChanged,
}: {
  packs: PetPackInfo[];
  selectedPack: string;
  onSelectPack: (id: string) => void;
  onPacksChanged: () => void;
  onConfigChanged: () => void;
}) {
  const decision = useDecision();
  const [config, setConfig] = useState<PetConfig | null>(null);
  const [overlay, setOverlay] = useState<OverlayInfo | null>(null);
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [mode, setMode] = useState<ImportMode>('auto');
  const [logs, setLogs] = useState<string[]>([]);
  const [files, setFiles] = useState<string[]>([]);
  const [target, setTarget] = useState<ActionTarget>('idle');
  const logRef = useRef<HTMLPreElement>(null);

  const selectedName =
    packs.find((pack) => pack.id === selectedPack)?.name ?? selectedPack;
  const selectedBuiltin =
    packs.find((pack) => pack.id === selectedPack)?.builtin === true;
  const referenced = useMemo(
    () => (config ? referencedActions(config) : new Set<string>()),
    [config],
  );

  const targets = useMemo(() => {
    const list: { value: ActionTarget; label: string }[] = [
      { value: 'idle', label: '待机' },
      { value: 'turn', label: '转身' },
      { value: 'click', label: '点击回应' },
      { value: 'drag', label: '被拖拽' },
      { value: 'move', label: '走路/移动' },
      { value: 'sleep', label: '睡觉（同一段视频）' },
      ...(config?.animations.categories.map((category) => ({
        value: `category:${category.id}` as ActionTarget,
        label: `分类：${category.id}`,
      })) ?? []),
      { value: 'category:自定义', label: '新分类：自定义' },
      ...WORK_LABELS.map((label, index) => ({
        value: `work:${index}` as ActionTarget,
        label: `工作状态：${label}`,
      })),
    ];
    return list;
  }, [config]);

  useEffect(() => {
    void revision; // 动作保存后强制重读配置
    let alive = true;
    setLoading(true);
    setError('');
    setLogs([]);
    setFiles([]);
    void loadPackBase(selectedPack)
      .then((next) => {
        if (!alive) return;
        setConfig(next);
      })
      .catch((reason: unknown) => {
        if (alive)
          setError(reason instanceof Error ? reason.message : String(reason));
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    void invoke<OverlayInfo>('pet_overlay_info', { pack: selectedPack })
      .then((info) => {
        if (alive) setOverlay(info);
      })
      .catch(() => {
        if (alive) setOverlay(null);
      });
    return () => {
      alive = false;
    };
  }, [selectedPack, revision]);

  useEffect(() => {
    if (targets.some((item) => item.value === target)) return;
    setTarget('idle');
  }, [targets, target]);

  useEffect(() => {
    if (logs.length === 0) return;
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [logs]);

  const refresh = (): void => {
    setRevision((value) => value + 1);
    onConfigChanged();
  };

  const chooseFiles = async (): Promise<void> => {
    setError('');
    const selected = await open({
      multiple: true,
      directory: false,
      title: '选择要添加的动作视频',
      filters: [{ name: '视频', extensions: ['mp4', 'mov', 'webm'] }],
    }).catch(() => null);
    if (!selected) return;
    const list = Array.isArray(selected) ? selected : [selected];
    setFiles(list);
  };

  const addSelected = async (): Promise<void> => {
    if (!config || files.length === 0 || busy) return;
    if (
      (target.startsWith('work:') || target === 'sleep') &&
      files.length > 1
    ) {
      setError('工作状态/睡觉一次只能添加一个动作');
      return;
    }
    const names = files.map(stem);
    const duplicate = names.find((name) => referenced.has(name));
    if (duplicate) {
      setError(`动作已存在：${duplicate}`);
      return;
    }
    let next = config;
    try {
      for (const name of names) next = addAction(next, name, target);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
      return;
    }
    setBusy(true);
    setError('');
    setLogs([]);
    let unlisten: (() => void) | undefined;
    try {
      unlisten = await listen<ImportLog>('pet-import', (event) => {
        if (event.payload.kind === 'log') {
          setLogs((prev) => [...prev.slice(-200), event.payload.line]);
        }
      });
      await invoke('pet_add_actions', {
        mode,
        pack: selectedPack,
        files,
        config: JSON.stringify(next, null, 2),
      });
      setFiles([]);
      refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      unlisten?.();
      setBusy(false);
    }
  };

  const deleteAction = async (name: string): Promise<void> => {
    if (!config || busy) return;
    if (
      !(await decision.confirm(
        '会从所有动作池移除。',
        `删除动作「${name}」？`,
        '删除动作',
      ))
    )
      return;
    let result: ReturnType<typeof removeAction>;
    try {
      result = removeAction(config, name);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
      return;
    }
    setBusy(true);
    setError('');
    try {
      await invoke('pet_save_config', {
        pack: selectedPack,
        config: JSON.stringify(result.config, null, 2),
        deleteAssets: result.deleteAsset ? [name] : [],
      });
      refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setBusy(false);
    }
  };

  const deletePet = async (pack: PetPackInfo): Promise<void> => {
    if (pack.builtin || busy) return;
    if (
      !(await decision.confirm(
        '动画和配置会一起删除。',
        `删除宠物「${pack.name}」？`,
        '删除宠物',
      ))
    )
      return;
    setBusy(true);
    setError('');
    try {
      await invoke('delete_imported_pet', { pack: pack.id });
      onPacksChanged();
      if (selectedPack === pack.id) onSelectPack('lulu');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setBusy(false);
    }
  };

  const resetOverlay = async (): Promise<void> => {
    if (!selectedBuiltin || busy) return;
    if (
      !(await decision.confirm(
        '用户覆盖里的新增动作和配置会被删除。',
        '恢复内置宠物的原版动作？',
        '恢复原版',
      ))
    )
      return;
    setBusy(true);
    setError('');
    try {
      await invoke('pet_reset_overlay', { pack: selectedPack });
      refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      {decision.dialog}
      <div className="rounded-2xl border border-black/[0.08] bg-white/55 p-3">
        <div className="mb-2 flex items-center gap-2">
          <span className="text-[13px] font-semibold">宠物</span>
          <span className="text-[11px] text-[rgba(43,43,43,0.42)]">
            默认宠物不能删除；其他宠物可删除
          </span>
          <span className="flex-1" />
          <PetImportDialog
            onImported={(pack) => {
              onPacksChanged();
              onSelectPack(pack.id);
            }}
          />
        </div>
        <div className="flex flex-col gap-1">
          {packs.map((pack) => (
            <div
              key={pack.id}
              className={`flex items-center gap-2 rounded-xl border px-2 py-1.5 ${
                pack.id === selectedPack
                  ? 'border-[#e8a33d]/60 bg-[#fff8e8]'
                  : 'border-transparent'
              }`}
            >
              <button
                type="button"
                className="min-w-0 flex-1 truncate text-left text-[12px]"
                onClick={() => onSelectPack(pack.id)}
              >
                {pack.name}
                <span className="ml-1 font-mono text-[10px] text-[rgba(43,43,43,0.35)]">
                  {pack.id}
                </span>
              </button>
              {pack.id === 'lulu' && (
                <span className="rounded-full bg-[#e8a33d]/15 px-2 py-0.5 text-[10px] text-[#9a6110]">
                  默认
                </span>
              )}
              {pack.builtin && pack.id !== 'lulu' && (
                <span className="rounded-full bg-black/[0.05] px-2 py-0.5 text-[10px]">
                  内置
                </span>
              )}
              {!pack.builtin && (
                <button
                  type="button"
                  className="cute-btn !px-2 !py-0.5 text-[10px]"
                  onClick={() => void deletePet(pack)}
                  disabled={busy}
                >
                  删除
                </button>
              )}
            </div>
          ))}
        </div>
      </div>

      <div className="rounded-2xl border border-black/[0.08] bg-white/55 p-3">
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <span className="text-[13px] font-semibold">
            动作 · {selectedName}
          </span>
          {selectedBuiltin && (
            <span className="text-[10px] text-[rgba(43,43,43,0.42)]">
              内置宠物的修改保存在用户覆盖里，不修改原素材
            </span>
          )}
          <span className="flex-1" />
          {overlay?.config && selectedBuiltin && (
            <button
              type="button"
              className="cute-btn !px-2 !py-0.5 text-[10px]"
              onClick={() => void resetOverlay()}
              disabled={busy}
            >
              恢复原版动作
            </button>
          )}
        </div>

        {loading && (
          <div className="text-[12px] text-[rgba(43,43,43,0.45)]">
            读取配置…
          </div>
        )}
        {error && (
          <div className="mb-2 rounded-xl bg-[#fff0ee] px-3 py-2 text-[11px] text-[#d94f3d]">
            {error}
          </div>
        )}
        {config && !loading && (
          <>
            <div className="mb-2 max-h-[300px] overflow-y-auto rounded-xl border border-black/[0.06] bg-black/[0.015] p-2">
              <div className="flex flex-col gap-1.5">
                <Group
                  title="待机"
                  names={config.animations.idle}
                  labels={config.animations.labels}
                  disabled={busy}
                  onDelete={(name) => void deleteAction(name)}
                />
                <Group
                  title="转身"
                  names={config.animations.turn}
                  labels={config.animations.labels}
                  disabled={busy}
                  onDelete={(name) => void deleteAction(name)}
                />
                <Group
                  title="点击回应"
                  names={config.animations.clicks}
                  labels={config.animations.labels}
                  disabled={busy}
                  onDelete={(name) => void deleteAction(name)}
                />
                <Group
                  title="被拖拽"
                  names={config.animations.drag}
                  labels={config.animations.labels}
                  disabled={busy}
                  onDelete={(name) => void deleteAction(name)}
                />
                <Group
                  title="走路/移动"
                  names={config.animations.moves.actions.map(
                    (action) => action.name,
                  )}
                  labels={config.animations.labels}
                  disabled={busy}
                  onDelete={(name) => void deleteAction(name)}
                />
                {config.animations.categories.map((category) => (
                  <Group
                    key={category.id}
                    title={`分类 · ${category.id}`}
                    names={category.actions}
                    labels={config.animations.labels}
                    disabled={busy}
                    onDelete={(name) => void deleteAction(name)}
                  />
                ))}
                {config.animations.sleep && (
                  <Group
                    title="睡觉"
                    names={[
                      config.animations.sleep.start,
                      config.animations.sleep.loop,
                      config.animations.sleep.end,
                    ]}
                    labels={config.animations.labels}
                    disabled={busy}
                    onDelete={(name) => void deleteAction(name)}
                  />
                )}
                <div className="rounded-xl border border-black/[0.06] bg-white/50 p-2">
                  <div className="mb-1 px-1 text-[12px] font-semibold">
                    工作状态
                  </div>
                  <div className="grid grid-cols-2 gap-1">
                    {WORK_LABELS.map((label, index) => {
                      const name = config.animations.workStatus[index];
                      return (
                        <div
                          key={label}
                          className="flex items-center gap-1 px-1 py-0.5"
                        >
                          <span className="w-[32px] text-[10px] text-[rgba(43,43,43,0.45)]">
                            {label}
                          </span>
                          {name ? (
                            <>
                              <span
                                className="min-w-0 flex-1 truncate text-[11px]"
                                title={name}
                              >
                                {name}
                              </span>
                              <button
                                type="button"
                                className="cute-btn !px-1.5 !py-0 text-[10px]"
                                onClick={() => void deleteAction(name)}
                                disabled={busy}
                              >
                                ×
                              </button>
                            </>
                          ) : (
                            <span className="text-[10px] text-[rgba(43,43,43,0.3)]">
                              未配置
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>

            <VideoImportMode mode={mode} onChange={setMode} disabled={busy} />
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                className="cute-btn rounded-lg px-3 py-1 text-[12px]"
                onClick={() => void chooseFiles()}
                disabled={busy}
              >
                选择动作视频…
              </button>
              <select
                className="cute-input w-[160px] text-[12px]"
                value={target}
                onChange={(event) =>
                  setTarget(event.target.value as ActionTarget)
                }
                disabled={busy}
              >
                {targets.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="cute-btn cute-btn-primary rounded-lg px-3 py-1 text-[12px]"
                onClick={() => void addSelected()}
                disabled={busy || files.length === 0}
              >
                {busy ? '处理中…' : '添加动作'}
              </button>
            </div>

            {files.length > 0 && (
              <div className="mt-1 text-[11px] text-[rgba(43,43,43,0.55)]">
                将添加：{files.map(stem).join('、')}
              </div>
            )}
            {logs.length > 0 && (
              <pre
                ref={logRef}
                className="mt-2 max-h-[130px] overflow-y-auto rounded-xl bg-[#1e2329] px-3 py-2 text-[10px] leading-snug text-[#cfe3ff]"
              >
                {logs.join('\n')}
              </pre>
            )}
          </>
        )}
      </div>
    </div>
  );
}
