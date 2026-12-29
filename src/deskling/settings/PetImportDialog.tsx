import { VideoImportMode, type ImportMode } from './VideoImportMode';
import { convertFileSrc, invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { open } from '@tauri-apps/plugin-dialog';
import { useEffect, useMemo, useRef, useState } from 'react';
import { type PetPackInfo, refreshImportedPacks } from '../config';
import {
  buildImportConfig,
  guessRole,
  IMPORT_ROLES,
  type ImportClip,
  type ImportRole,
} from './import-config';

type ScanFile = {
  file: string;
  name: string;
  extension: string;
};

type ImportedPet = {
  id: string;
  name: string;
  description?: string;
  dir: string;
};

type ImportLog = { kind: 'log'; line: string };

function baseName(path: string): string {
  const parts = path.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] ?? '新宠物';
}

function roleLabel(role: ImportRole): string {
  return IMPORT_ROLES.find((item) => item.id === role)?.label ?? role;
}

function previewUrl(folder: string, file: string): string {
  return convertFileSrc(`${folder.replace(/[/]+$/, '')}/${file}`);
}

function slugId(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return slug || `pet-${Date.now().toString(36)}`;
}

/** 设置页里的“导入宠物”按钮和向导。 */
export function PetImportDialog({
  onImported,
}: {
  onImported: (pack: PetPackInfo) => void;
}) {
  const [openDialog, setOpenDialog] = useState(false);
  const [folder, setFolder] = useState('');
  const [clips, setClips] = useState<ImportClip[]>([]);
  const [name, setName] = useState('');
  const [id, setId] = useState('');
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [mode, setMode] = useState<ImportMode>('auto');
  const [logs, setLogs] = useState<string[]>([]);
  const [done, setDone] = useState<ImportedPet | null>(null);
  const logRef = useRef<HTMLPreElement>(null);

  const idValid = /^[a-z0-9][a-z0-9_-]{0,63}$/.test(id);
  const kept = useMemo(
    () => clips.filter((clip) => clip.role !== 'ignore'),
    [clips],
  );
  const hasIdle = kept.some((clip) => clip.role === 'idle');
  const hasMove = kept.some((clip) => clip.role === 'move');

  useEffect(() => {
    if (logs.length === 0) return;
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [logs]);

  const reset = (): void => {
    setFolder('');
    setClips([]);
    setName('');
    setId('');
    setDescription('');
    setMode('auto');
    setError('');
    setLogs([]);
    setDone(null);
    setBusy(false);
  };

  const chooseFolder = async (): Promise<void> => {
    setError('');
    const selected = await open({
      directory: true,
      multiple: false,
      title: '选择宠物视频文件夹',
    }).catch(() => null);
    if (!selected || Array.isArray(selected)) return;
    try {
      const files = await invoke<ScanFile[]>('import_scan_folder', {
        folder: selected,
      });
      const next = files.map((file) => ({
        ...file,
        role: guessRole(file.file),
      }));
      const petName = baseName(selected);
      setFolder(selected);
      setClips(next);
      setName(petName);
      setId(slugId(petName));
      setDescription('通过 Deskling 导入的宠物');
      setLogs([]);
      setDone(null);
      setError('');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  };

  const updateRole = (file: string, role: ImportRole): void => {
    setClips((prev) =>
      prev.map((clip) => (clip.file === file ? { ...clip, role } : clip)),
    );
  };

  const startImport = async (): Promise<void> => {
    if (!folder || !name.trim() || !idValid || kept.length === 0) return;
    setBusy(true);
    setError('');
    setLogs([]);
    setDone(null);
    let unlisten: (() => void) | undefined;
    try {
      const config = buildImportConfig({ id, name, description, clips });
      unlisten = await listen<ImportLog>('pet-import', (event) => {
        if (event.payload.kind === 'log') {
          setLogs((prev) => [...prev.slice(-200), event.payload.line]);
        }
      });
      const pet = await invoke<ImportedPet>('import_pet', {
        mode,
        folder,
        id,
        name: name.trim(),
        description: description.trim(),
        config,
      });
      await refreshImportedPacks();
      setDone(pet);
      onImported({
        id: pet.id,
        name: pet.name,
        description: pet.description,
        dir: pet.dir,
      });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      unlisten?.();
      setBusy(false);
    }
  };

  const close = (): void => {
    if (busy) return;
    setOpenDialog(false);
    reset();
  };

  return (
    <>
      <button
        type="button"
        className="cute-btn rounded-lg px-3 py-1.5 text-[12px]"
        onClick={() => setOpenDialog(true)}
      >
        导入新宠物…
      </button>

      {openDialog && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/30 p-4">
          <div className="cute-card flex max-h-[88vh] w-[720px] max-w-[calc(100vw-32px)] flex-col gap-3 overflow-hidden p-4">
            <div className="flex items-center gap-2">
              <span className="text-[16px] font-semibold">导入新宠物</span>
              <span className="text-[11px] text-[rgba(43,43,43,0.45)]">
                绿幕 mp4 / 透明 mov / webm · 需要 Bun + ffmpeg
              </span>
              <span className="flex-1" />
              <button
                type="button"
                className="cute-btn !px-2 !py-0.5 text-[12px]"
                onClick={close}
                disabled={busy}
              >
                {busy ? '导入中…' : '关闭'}
              </button>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                className="cute-btn rounded-lg px-3 py-1 text-[12px]"
                onClick={() => void chooseFolder()}
                disabled={busy}
              >
                选择视频文件夹…
              </button>
              <span className="min-w-0 flex-1 truncate text-[11px] text-[rgba(43,43,43,0.5)]">
                {folder || '还没选择文件夹'}
              </span>
            </div>

            {clips.length > 0 && (
              <>
                <VideoImportMode
                  mode={mode}
                  onChange={setMode}
                  disabled={busy}
                />
                <div className="grid grid-cols-2 gap-2">
                  <label className="block">
                    <span className="cute-label">宠物名字</span>
                    <input
                      className="cute-input"
                      value={name}
                      onChange={(event) => setName(event.target.value)}
                      disabled={busy}
                    />
                  </label>
                  <label className="block">
                    <span className="cute-label">宠物 ID（目录名）</span>
                    <input
                      className="cute-input font-mono text-[12px]"
                      value={id}
                      onChange={(event) =>
                        setId(event.target.value.toLowerCase())
                      }
                      disabled={busy}
                    />
                  </label>
                </div>
                <label className="block">
                  <span className="cute-label">描述（可选）</span>
                  <input
                    className="cute-input"
                    value={description}
                    onChange={(event) => setDescription(event.target.value)}
                    disabled={busy}
                  />
                </label>

                <div className="flex flex-wrap items-center gap-2 text-[11px] text-[rgba(43,43,43,0.55)]">
                  <span>
                    共 {clips.length} 个视频，保留 {kept.length} 个
                  </span>
                  {!hasIdle && (
                    <span className="text-[#d97a20]">
                      没有待机项，将用第一个视频兜底
                    </span>
                  )}
                  {hasMove && <span>会启用走路/移动</span>}
                  <span className="flex-1" />
                  <button
                    type="button"
                    className="cute-btn !px-2 !py-0.5 text-[10px]"
                    onClick={() =>
                      setClips((prev) =>
                        prev.map((clip) => ({
                          ...clip,
                          role: guessRole(clip.file),
                        })),
                      )
                    }
                    disabled={busy}
                  >
                    按文件名重新识别
                  </button>
                </div>
                <div className="text-[10px] text-[rgba(43,43,43,0.42)]">
                  文件名里含「待机 / 点击 / 拖拽 / 转身 / 走路 / 睡觉-开始 /
                  工作状态-思考」等会自动识别；识别不准的用右侧下拉改。鼠标悬停缩略图可播放预览。
                </div>

                <div className="min-h-0 flex-1 overflow-y-auto rounded-xl border border-black/[0.08] bg-white/55 p-2">
                  {clips.map((clip) => {
                    const guessed = guessRole(clip.file);
                    return (
                      <div
                        key={clip.file}
                        className="flex items-center gap-3 border-b border-black/[0.05] px-1 py-2 last:border-0"
                      >
                        <div className="relative h-14 w-24 shrink-0 overflow-hidden rounded-lg bg-black/5">
                          <video
                            className="h-full w-full object-cover"
                            src={previewUrl(folder, clip.file)}
                            muted
                            loop
                            playsInline
                            preload="metadata"
                            onMouseEnter={(event) =>
                              void event.currentTarget.play().catch(() => {})
                            }
                            onMouseLeave={(event) => {
                              event.currentTarget.pause();
                              event.currentTarget.currentTime = 0;
                            }}
                          />
                          <span className="pointer-events-none absolute bottom-0.5 right-0.5 rounded bg-black/55 px-1 text-[9px] text-white">
                            悬停预览
                          </span>
                        </div>
                        <div className="min-w-0 flex-1">
                          <div
                            className="break-all text-[12px] font-medium"
                            title={clip.file}
                          >
                            {clip.name}
                            <span className="ml-1 font-normal text-[10px] text-[rgba(43,43,43,0.35)]">
                              .{clip.extension}
                            </span>
                          </div>
                          <div
                            className={`mt-0.5 text-[10px] ${
                              clip.role === 'category'
                                ? 'text-[#d97a20]'
                                : 'text-[rgba(43,43,43,0.45)]'
                            }`}
                          >
                            {clip.role === 'category'
                              ? '未识别（建议手动选择，当前会归入其他分类）'
                              : clip.role === guessed
                                ? `自动识别为 ${roleLabel(clip.role)}`
                                : `手动指定为 ${roleLabel(clip.role)}`}
                          </div>
                        </div>
                        <select
                          className="cute-input shrink-0 text-[12px]"
                          style={{ width: 150 }}
                          value={clip.role}
                          onChange={(event) =>
                            updateRole(
                              clip.file,
                              event.target.value as ImportRole,
                            )
                          }
                          disabled={busy}
                        >
                          {IMPORT_ROLES.map((role) => (
                            <option key={role.id} value={role.id}>
                              {role.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    );
                  })}
                </div>

                {(!idValid || !name.trim()) && (
                  <div className="text-[11px] text-[#d94f3d]">
                    {!name.trim()
                      ? '宠物名字不能为空'
                      : '宠物 ID 只能用小写字母、数字、下划线或短横线'}
                  </div>
                )}
              </>
            )}

            {error && (
              <div className="rounded-xl bg-[#fff0ee] px-3 py-2 text-[12px] text-[#d94f3d]">
                {error}
              </div>
            )}

            {logs.length > 0 && (
              <pre
                ref={logRef}
                className="max-h-[150px] overflow-y-auto rounded-xl bg-[#1e2329] px-3 py-2 text-[10px] leading-snug text-[#cfe3ff]"
              >
                {logs.join('\n')}
              </pre>
            )}

            {done && (
              <div className="rounded-xl bg-[#eef8ea] px-3 py-2 text-[12px] text-[#3d7a32]">
                已导入「{done.name}」，保存设置后会切换到新宠物。
              </div>
            )}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                className="cute-btn rounded-lg px-3 py-1.5 text-[12px]"
                onClick={close}
                disabled={busy}
              >
                取消
              </button>
              <button
                type="button"
                className="cute-btn cute-btn-primary rounded-lg px-4 py-1.5 text-[12px]"
                onClick={() => void startImport()}
                disabled={
                  busy ||
                  !folder ||
                  !idValid ||
                  !name.trim() ||
                  kept.length === 0
                }
              >
                {busy ? '正在导入…' : '开始导入'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
