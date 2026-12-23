import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  loadConfig,
  loadPacks,
  type PetConfig,
  type PetPackInfo,
} from '../config';
import { voiceProviderOptions } from '../voice/providers';
import type { VoiceAudio, VoiceInfo, VoiceStatus } from '../voice/useVoice';
import { AnimationMultiPicker, AnimationSinglePicker } from './AnimationPicker';
import { MarketSettingsPanel } from './MarketSettingsPanel';
import { PetManagePanel } from './PetManagePanel';
import type {
  AppSettings,
  Corner,
  PetSettings,
  PositionSettings,
} from './types';
import { useSettings } from './useSettings';

const isTauri = '__TAURI_INTERNALS__' in window;

type Tab =
  'look' | 'pet' | 'voice' | 'chat' | 'behavior' | 'model' | 'market' | 'data';

const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: 'look', label: '外观', icon: '🎨' },
  { id: 'pet', label: '宠物', icon: '🐾' },
  { id: 'voice', label: '语音', icon: '🔊' },
  { id: 'chat', label: '聊天', icon: '💬' },
  { id: 'behavior', label: '行为', icon: '💭' },
  { id: 'model', label: '模型服务', icon: '🔌' },
  { id: 'market', label: '行情', icon: '📈' },
  { id: 'data', label: '数据', icon: '🗂️' },
];

const CORNERS: { value: Corner; label: string }[] = [
  { value: 'bottom-right', label: '右下' },
  { value: 'bottom-left', label: '左下' },
  { value: 'top-right', label: '右上' },
  { value: 'top-left', label: '左上' },
];

const DEFAULT_POSITION = {
  corner: 'bottom-right' as Corner,
  marginX: 24,
  marginY: 24,
};

function Section({
  title,
  children,
  note,
}: {
  title: string;
  children: React.ReactNode;
  note?: string;
}) {
  return (
    <section className="rounded-2xl border border-black/[0.07] bg-white/80 p-4 shadow-[0_1px_3px_rgba(0,0,0,0.04)]">
      <h2 className="mb-3 text-[15px] font-semibold text-[#2b2b2b]">{title}</h2>
      <div className="flex flex-col gap-3">{children}</div>
      {note && (
        <p className="mt-2 text-[11px] leading-relaxed text-[rgba(43,43,43,0.45)]">
          {note}
        </p>
      )}
    </section>
  );
}

function Row({
  label,
  desc,
  children,
}: {
  label: string;
  desc?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-center gap-3">
      <div className="min-w-0 flex-1">
        <div className="text-[13px] text-[#2b2b2b]">{label}</div>
        {desc && (
          <div className="mt-0.5 text-[11px] leading-snug text-[rgba(43,43,43,0.45)]">
            {desc}
          </div>
        )}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

function Toggle({
  checked,
  onChange,
  label,
  desc,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  label: string;
  desc?: string;
}) {
  return (
    <Row label={label} desc={desc}>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        className={`relative h-6 w-11 rounded-full transition-colors ${
          checked ? 'bg-[#4a7dff]' : 'bg-black/[0.14]'
        }`}
        onClick={() => onChange(!checked)}
      >
        <span
          className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-[left] ${
            checked ? 'left-[22px]' : 'left-0.5'
          }`}
        />
      </button>
    </Row>
  );
}

function Slider({
  value,
  min,
  max,
  step = 1,
  suffix = '',
  onChange,
}: {
  value: number;
  min: number;
  max: number;
  step?: number;
  suffix?: string;
  onChange: (value: number) => void;
}) {
  return (
    <div className="flex items-center gap-2">
      <input
        type="range"
        className="h-1.5 w-36 accent-[#4a7dff]"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
      />
      <span className="w-14 text-right text-[12px] tabular-nums text-[rgba(43,43,43,0.6)]">
        {Number.isInteger(value) ? value : value.toFixed(2)}
        {suffix}
      </span>
    </div>
  );
}

function TextInput({
  value,
  onChange,
  placeholder,
  type = 'text',
  className = '',
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  type?: string;
  className?: string;
}) {
  return (
    <input
      type={type}
      className={`cute-input ${className}`}
      value={value}
      placeholder={placeholder}
      spellCheck={false}
      onChange={(event) => onChange(event.target.value)}
    />
  );
}

type RuntimeStatus = {
  bundled: boolean;
  ready: boolean;
  node: string | null;
  bun: string | null;
  ffmpeg: string | null;
  ffprobe: string | null;
  pipeline: boolean;
};

export function SettingsApp() {
  const store = useSettings();
  const { settings, ready, saving, error, save, reset } = store;
  const [draft, setDraft] = useState<AppSettings>(settings);
  const [tab, setTab] = useState<Tab>('look');
  const [status, setStatus] = useState('');
  const [packs, setPacks] = useState<PetPackInfo[]>([
    { id: 'lulu', name: 'Lulu' },
  ]);
  const [packConfig, setPackConfig] = useState<PetConfig | null>(null);
  const [voiceList, setVoiceList] = useState<VoiceInfo[]>([]);
  const [voiceStatus, setVoiceStatus] = useState<VoiceStatus | null>(null);
  const [voiceTest, setVoiceTest] = useState('');
  const [aiBase, setAiBase] = useState('');
  const [aiModel, setAiModel] = useState('');
  const [aiKey, setAiKey] = useState('');
  const [aiStatus, setAiStatus] = useState('');
  const [runtimeStatus, setRuntimeStatus] = useState<RuntimeStatus | null>(
    null,
  );

  useEffect(() => {
    setDraft(settings);
  }, [settings]);

  useEffect(() => {
    document.documentElement.style.setProperty(
      '--font-scale',
      String(draft.appearance.fontScale || 1),
    );
  }, [draft.appearance.fontScale]);

  useEffect(() => {
    if (!isTauri) return;
    const refresh = (): void => {
      void invoke<RuntimeStatus>('runtime_status')
        .then(setRuntimeStatus)
        .catch(() => {});
    };
    refresh();
    let unlisten: (() => void) | undefined;
    void listen('bootstrap-done', refresh).then((stop) => {
      unlisten = stop;
    });
    return () => {
      unlisten?.();
    };
  }, []);

  useEffect(() => {
    let alive = true;
    void loadPacks()
      .then((list) => {
        if (alive) setPacks(list);
      })
      .catch(() => {});
    void loadConfig(draft.pet.pack, draft.pet.outfit)
      .then((config) => {
        // 切宠物时可能有旧的请求晚回来；只接受最后一次。
        if (alive) setPackConfig(config);
      })
      .catch(() => {
        if (alive) setPackConfig(null);
      });
    return () => {
      alive = false;
    };
  }, [draft.pet.pack, draft.pet.outfit]);

  useEffect(() => {
    if (!isTauri) return;
    void invoke<VoiceInfo[]>('voice_voices')
      .then(setVoiceList)
      .catch(() => {});
    void invoke<VoiceStatus>('voice_status')
      .then(setVoiceStatus)
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (tab !== 'model' || !isTauri) return;
    void (async () => {
      try {
        const value = await invoke<{ base_url: string; model: string }>(
          'ai_get_settings',
        );
        setAiBase(value.base_url);
        setAiModel(value.model);
        const hasKey = await invoke<boolean>('ai_has_key');
        setAiStatus(hasKey ? '已保存 Key（内置路由会自动读取）' : '还没有 Key');
      } catch (reason) {
        setAiStatus(String(reason));
      }
    })();
  }, [tab]);

  const patchPet = useCallback((patch: Partial<PetSettings>) => {
    setDraft((value) => ({ ...value, pet: { ...value.pet, ...patch } }));
  }, []);

  const patchExtra = useCallback(
    (index: number, patch: Partial<PetSettings>) => {
      setDraft((value) => ({
        ...value,
        extras: value.extras.map((extra, i) =>
          i === index ? { ...extra, ...patch } : extra,
        ),
      }));
    },
    [],
  );

  const addExtra = useCallback(() => {
    setDraft((value) => {
      if (value.extras.length >= 2) return value;
      const corner = value.extras.length === 0 ? 'bottom-left' : 'top-left';
      const extra: PetSettings = {
        ...value.pet,
        size: value.pet.size ?? packConfig?.size ?? 460,
        position: {
          ...(value.pet.position ?? {
            corner: 'bottom-right',
            marginX: 24,
            marginY: 24,
            remember: false,
            x: null,
            y: null,
          }),
          corner,
          marginX: 24,
          marginY: 24,
        },
        roam: { ...value.pet.roam, enabled: false },
      };
      return { ...value, extras: [...value.extras, extra] };
    });
  }, [packConfig]);

  const removeExtra = useCallback((index: number) => {
    setDraft((value) => ({
      ...value,
      extras: value.extras.filter((_, i) => i !== index),
    }));
  }, []);

  const effectivePosition: PositionSettings = draft.pet.position ?? {
    ...DEFAULT_POSITION,
    corner: packConfig?.position.corner ?? DEFAULT_POSITION.corner,
    marginX: packConfig?.position.marginX ?? DEFAULT_POSITION.marginX,
    marginY: packConfig?.position.marginY ?? DEFAULT_POSITION.marginY,
    remember: false,
    x: null,
    y: null,
  };
  const effectivePhysics = draft.pet.physics ??
    packConfig?.physics ?? {
      gravity: 1400,
      restitution: 0.78,
      groundFriction: 2.5,
      throwPower: 1,
      maxThrowSpeed: 3600,
      deadZoneSpeed: 500,
    };
  const effectiveSize = draft.pet.size ?? packConfig?.size ?? 460;
  const effectiveAnimations = draft.pet.animations ?? {
    idle: packConfig?.animations.idle ?? [],
    clicks: packConfig?.animations.clicks ?? [],
    drag: packConfig?.animations.drag ?? [],
    sleepStart: packConfig?.animations.sleep?.start ?? null,
    sleepLoop: packConfig?.animations.sleep?.loop ?? null,
    sleepEnd: packConfig?.animations.sleep?.end ?? null,
  };
  const outfits = useMemo(() => {
    const map = packConfig?.outfits ?? {};
    const list = Object.entries(map).map(([id, value]) => ({
      id,
      name: value.name ?? id,
    }));
    return list.length > 0 ? list : [{ id: 'default', name: '默认' }];
  }, [packConfig]);

  const availableAnimations = useMemo(() => {
    const names = new Set<string>();
    const add = (
      list: Array<string | null | undefined> | null | undefined,
    ): void => {
      for (const name of list ?? []) if (name) names.add(name);
    };
    if (packConfig) {
      const animations = packConfig.animations;
      add(animations.idle);
      add(animations.turn);
      add(animations.clicks);
      add(animations.drag);
      add(animations.moves.actions.map((action) => action.name));
      for (const category of animations.categories) add(category.actions);
      add(animations.workStatus);
      if (animations.sleep) {
        add([
          animations.sleep.start,
          animations.sleep.loop,
          animations.sleep.end,
        ]);
        for (const pose of animations.sleep.poses ?? []) {
          add([pose.start, pose.loop, pose.end]);
        }
      }
      add(Object.keys(animations.labels));
      for (const outfit of Object.values(packConfig.outfits)) {
        add(outfit.animations?.idle ?? []);
        add(outfit.animations?.clicks ?? []);
        add(outfit.animations?.drag ?? []);
      }
    }
    add(effectiveAnimations.idle);
    add(effectiveAnimations.clicks);
    add(effectiveAnimations.drag);
    add([
      effectiveAnimations.sleepStart,
      effectiveAnimations.sleepLoop,
      effectiveAnimations.sleepEnd,
    ]);
    return [...names].sort((a, b) => a.localeCompare(b, 'zh-CN'));
  }, [packConfig, effectiveAnimations]);

  const setField = <K extends keyof AppSettings>(
    key: K,
    value: AppSettings[K],
  ) => {
    setDraft((current) => ({ ...current, [key]: value }));
  };

  const onSave = async () => {
    setStatus('保存中…');
    const saved = await save(draft);
    setStatus(saved ? '已保存，宠物会立即应用。' : '保存失败');
  };

  const close = async () => {
    if (isTauri) {
      try {
        await invoke('hide_window');
      } catch {
        void getCurrentWindow().close();
      }
    } else {
      window.close();
    }
  };

  const testVoice = async () => {
    if (!isTauri) return;
    setVoiceTest('合成中…');
    try {
      const result = await invoke<VoiceAudio>('voice_speak', {
        text: '你好呀，我是 Deskling。',
        voice: draft.voice.voice,
        rate: draft.voice.rate,
      });
      const audio = new Audio(result.dataUrl);
      audio.volume = Math.max(0, Math.min(1, draft.voice.volume));
      setVoiceTest('播放中…');
      audio.onended = () => setVoiceTest('播放完成');
      await audio.play();
    } catch (reason) {
      setVoiceTest(`失败：${String(reason)}`);
    }
  };

  const checkVoice = async () => {
    if (!isTauri) return;
    setVoiceTest('启动语音服务…');
    try {
      const value = await invoke<VoiceStatus>('voice_start');
      setVoiceStatus(value);
      setVoiceTest(
        value.ready ? '语音服务已就绪' : (value.error ?? '启动失败'),
      );
    } catch (reason) {
      setVoiceTest(`失败：${String(reason)}`);
    }
  };

  const saveAi = async () => {
    if (!isTauri) return;
    setAiStatus('保存中…');
    try {
      await invoke('ai_set_settings', {
        settings: {
          base_url: aiBase.trim(),
          model: aiModel.trim(),
          temperature: 0.8,
        },
      });
      if (aiKey.trim()) {
        await invoke('ai_set_key', { key: aiKey.trim() });
        setAiKey('');
      }
      const hasKey = await invoke<boolean>('ai_has_key');
      setAiStatus(hasKey ? '已保存' : '已保存，但还没有 Key');
    } catch (reason) {
      setAiStatus(`保存失败：${String(reason)}`);
    }
  };

  const testAi = async () => {
    if (!isTauri) return;
    setAiStatus('测试中…');
    try {
      await saveAi();
      setAiStatus(await invoke<string>('ai_test'));
    } catch (reason) {
      setAiStatus(`测试失败：${String(reason)}`);
    }
  };

  const clearHistory = async () => {
    if (!isTauri || !window.confirm('清空全部聊天记录和图片？')) return;
    try {
      await invoke('ai_clear_history');
      setStatus('聊天记录已清空。');
    } catch (reason) {
      setStatus(`清空失败：${String(reason)}`);
    }
  };

  const clearKey = async () => {
    if (!isTauri) return;
    try {
      await invoke('ai_set_key', { key: '' });
      setAiStatus('API Key 已清除。');
    } catch (reason) {
      setAiStatus(`清除失败：${String(reason)}`);
    }
  };

  const onReset = async () => {
    if (!window.confirm('恢复默认设置？宠物、语音、聊天偏好都会重置。')) return;
    await reset();
    setStatus('已恢复默认设置。');
  };

  if (!ready) {
    return (
      <div className="cute flex h-full items-center justify-center bg-[#f3f1eb] text-[14px] text-[rgba(43,43,43,0.5)]">
        读取设置中…
      </div>
    );
  }

  return (
    <div className="cute flex h-full flex-col bg-[#f3f1eb] text-[#2b2b2b]">
      <header className="flex h-[52px] shrink-0 items-center gap-3 border-b border-black/[0.07] px-5">
        <span className="text-[18px] font-semibold">Deskling 设置</span>
        <span className="text-[12px] text-[rgba(43,43,43,0.4)]">
          {settings.updatedAt ? '已保存的偏好' : '还没有保存过，使用默认值'}
        </span>
        <span className="flex-1" />
        <button type="button" className="cute-btn" onClick={() => void close()}>
          关闭
        </button>
      </header>

      <div className="flex min-h-0 flex-1">
        <nav className="flex w-[150px] shrink-0 flex-col gap-1 border-r border-black/[0.07] p-3">
          {TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`flex items-center gap-2 rounded-xl px-3 py-2 text-left text-[14px] ${
                tab === item.id
                  ? 'bg-white text-[#2b2b2b] shadow-sm'
                  : 'text-[rgba(43,43,43,0.55)] hover:bg-white/60'
              }`}
              onClick={() => setTab(item.id)}
            >
              <span>{item.icon}</span>
              {item.label}
            </button>
          ))}
          <span className="flex-1" />
          <div className="rounded-xl bg-white/50 px-3 py-2 text-[11px] leading-relaxed text-[rgba(43,43,43,0.4)]">
            修改后点右下角「保存」。
            <br />
            宠物会立即应用并回到底部。
          </div>
        </nav>

        <main className="cute-scroll min-h-0 flex-1 overflow-y-auto p-5">
          {tab === 'look' && (
            <div className="flex max-w-[620px] flex-col gap-4">
              <Section
                title="字号"
                note="只放大界面文字，不改变宠物和窗口尺寸。"
              >
                <Row
                  label="界面字号"
                  desc="聊天、气泡、浮层和设置页都会跟着变。"
                >
                  <Slider
                    value={draft.appearance.fontScale}
                    min={0.85}
                    max={1.3}
                    step={0.05}
                    suffix="×"
                    onChange={(value) =>
                      setField('appearance', {
                        ...draft.appearance,
                        fontScale: value,
                      })
                    }
                  />
                </Row>
                <div className="rounded-xl border border-dashed border-black/10 bg-white/60 px-4 py-3">
                  <div className="text-[17px]">今天也要好好的哦。</div>
                  <div className="mt-1 text-[13px] text-[rgba(43,43,43,0.5)]">
                    这是 13px 说明文字，字号变化会实时预览。
                  </div>
                </div>
              </Section>
              <Section title="窗口">
                <Row
                  label="设置窗口"
                  desc="独立窗口，关闭后从右键菜单或聊天齿轮重新打开。"
                >
                  <span className="text-[12px] text-[rgba(43,43,43,0.4)]">
                    独立窗口
                  </span>
                </Row>
              </Section>
            </div>
          )}

          {tab === 'pet' && (
            <div className="flex max-w-[620px] flex-col gap-4">
              <Section
                title="宠物包与换装"
                note="默认宠物 Lulu 首次启动时下载到应用数据目录；也可以直接选择视频文件夹导入新宠物，自动抠像、生成配置。"
              >
                <Row label="宠物包">
                  <select
                    className="cute-input w-[190px]"
                    value={draft.pet.pack}
                    onChange={(event) =>
                      patchPet({
                        pack: event.target.value,
                        outfit: 'default',
                        size: null,
                      })
                    }
                  >
                    {packs.map((pack) => (
                      <option key={pack.id} value={pack.id}>
                        {pack.name}
                      </option>
                    ))}
                  </select>
                </Row>
                <Row label="换装">
                  <select
                    className="cute-input w-[190px]"
                    value={draft.pet.outfit}
                    onChange={(event) =>
                      patchPet({ outfit: event.target.value })
                    }
                  >
                    {outfits.map((outfit) => (
                      <option key={outfit.id} value={outfit.id}>
                        {outfit.name}
                      </option>
                    ))}
                  </select>
                </Row>
              </Section>

              <PetManagePanel
                packs={packs}
                selectedPack={draft.pet.pack}
                onSelectPack={(id) =>
                  patchPet({ pack: id, outfit: 'default', size: null })
                }
                onPacksChanged={() => {
                  void loadPacks()
                    .then((list) => {
                      setPacks(list);
                      const ids = new Set(list.map((item) => item.id));
                      setDraft((prev) => ({
                        ...prev,
                        extras: prev.extras.map((extra) =>
                          ids.has(extra.pack)
                            ? extra
                            : { ...extra, pack: 'lulu' },
                        ),
                      }));
                    })
                    .catch(() => {});
                }}
                onConfigChanged={() => {
                  void loadConfig(draft.pet.pack, draft.pet.outfit)
                    .then(setPackConfig)
                    .catch(() => setPackConfig(null));
                }}
              />

              <Section
                title="多宠物"
                note="再加 1–2 只陪玩，各自一个透明窗口；同一角落会重叠，记得错开位置。碎碎念和待办提醒只由主宠物负责。"
              >
                {draft.extras.length === 0 && (
                  <div className="rounded-xl border border-dashed border-black/10 px-3 py-2 text-[12px] text-[rgba(43,43,43,0.45)]">
                    现在只有一只。点下面「再加一只」可以让它有个伴。
                  </div>
                )}
                {draft.extras.map((extra, index) => (
                  <div
                    key={`extra-${index}`}
                    className="flex flex-col gap-2 rounded-xl border border-black/[0.07] bg-white/60 p-3"
                  >
                    <div className="flex items-center gap-2">
                      <span className="text-[13px] font-semibold">
                        陪玩 {index + 1}
                      </span>
                      <span className="text-[11px] text-[rgba(43,43,43,0.4)]">
                        窗口 pet-{index + 2}
                      </span>
                      <span className="flex-1" />
                      <button
                        type="button"
                        className="cute-btn !px-2 !py-0.5 text-[11px]"
                        onClick={() => removeExtra(index)}
                      >
                        移除
                      </button>
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      <label className="block">
                        <span className="cute-label">宠物包</span>
                        <select
                          className="cute-input"
                          value={extra.pack}
                          onChange={(event) =>
                            patchExtra(index, {
                              pack: event.target.value,
                              outfit: 'default',
                            })
                          }
                        >
                          {packs.map((pack) => (
                            <option key={pack.id} value={pack.id}>
                              {pack.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="block">
                        <span className="cute-label">换装</span>
                        <select
                          className="cute-input"
                          value={extra.outfit}
                          onChange={(event) =>
                            patchExtra(index, { outfit: event.target.value })
                          }
                        >
                          {!outfits.some(
                            (outfit) => outfit.id === extra.outfit,
                          ) && (
                            <option value={extra.outfit}>{extra.outfit}</option>
                          )}
                          {outfits.map((outfit) => (
                            <option key={outfit.id} value={outfit.id}>
                              {outfit.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="block">
                        <span className="cute-label">停靠角落</span>
                        <select
                          className="cute-input"
                          value={extra.position?.corner ?? 'bottom-left'}
                          onChange={(event) =>
                            patchExtra(index, {
                              position: {
                                ...(extra.position ?? {
                                  marginX: 24,
                                  marginY: 24,
                                  remember: false,
                                  x: null,
                                  y: null,
                                }),
                                corner: event.target.value as Corner,
                              },
                            })
                          }
                        >
                          {CORNERS.map((item) => (
                            <option key={item.value} value={item.value}>
                              {item.label}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                    <Toggle
                      checked={extra.roam.enabled}
                      onChange={(value) =>
                        patchExtra(index, {
                          roam: { ...extra.roam, enabled: value },
                        })
                      }
                      label="这只也可以漫游"
                      desc="每只各自在当前屏幕工作区里走动。"
                    />
                  </div>
                ))}
                <button
                  type="button"
                  className="cute-btn self-start"
                  disabled={draft.extras.length >= 2}
                  onClick={addExtra}
                >
                  {draft.extras.length >= 2 ? '最多 3 只' : '再加一只'}
                </button>
              </Section>

              <Section title="大小与位置">
                <Row label="宠物大小" desc="窗口会跟着调整，位置回到底部锚点。">
                  <Slider
                    value={effectiveSize}
                    min={200}
                    max={620}
                    step={10}
                    suffix="px"
                    onChange={(value) => patchPet({ size: value })}
                  />
                </Row>
                <Row label="停靠角落">
                  <select
                    className="cute-input w-[120px]"
                    value={effectivePosition.corner}
                    onChange={(event) =>
                      patchPet({
                        position: {
                          ...effectivePosition,
                          corner: event.target.value as Corner,
                        },
                      })
                    }
                  >
                    {CORNERS.map((item) => (
                      <option key={item.value} value={item.value}>
                        {item.label}
                      </option>
                    ))}
                  </select>
                </Row>
                <Row label="边距">
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      className="cute-input w-[74px]"
                      value={effectivePosition.marginX}
                      onChange={(event) =>
                        patchPet({
                          position: {
                            ...effectivePosition,
                            marginX: Number(event.target.value) || 0,
                          },
                        })
                      }
                    />
                    <span className="text-[11px] text-[rgba(43,43,43,0.4)]">
                      ×
                    </span>
                    <input
                      type="number"
                      className="cute-input w-[74px]"
                      value={effectivePosition.marginY}
                      onChange={(event) =>
                        patchPet({
                          position: {
                            ...effectivePosition,
                            marginY: Number(event.target.value) || 0,
                          },
                        })
                      }
                    />
                  </div>
                </Row>
              </Section>

              <Section
                title="物理"
                note="拖拽、甩出、落地反弹；改大数值会更「重」或更弹。"
              >
                {[
                  ['gravity', '重力', 0, 4000, 50],
                  ['restitution', '弹性', 0, 1, 0.01],
                  ['groundFriction', '地面摩擦', 0, 10, 0.1],
                  ['throwPower', '甩出力度', 0.1, 3, 0.05],
                  ['maxThrowSpeed', '最大甩速', 100, 8000, 50],
                  ['deadZoneSpeed', '静止阈值', 0, 2000, 10],
                ].map(([key, label, min, max, step]) => {
                  const k = key as keyof typeof effectivePhysics;
                  return (
                    <Row key={key} label={String(label)}>
                      <Slider
                        value={effectivePhysics[k]}
                        min={Number(min)}
                        max={Number(max)}
                        step={Number(step)}
                        onChange={(value) =>
                          patchPet({
                            physics: { ...effectivePhysics, [k]: value },
                          })
                        }
                      />
                    </Row>
                  );
                })}
              </Section>

              <Section
                title="动画池"
                note="从当前宠物包的动作里多选；清空某一池则跟随宠物包原配置。"
              >
                {(
                  [
                    ['idle', '待机池', effectiveAnimations.idle],
                    ['clicks', '点击回应池', effectiveAnimations.clicks],
                    ['drag', '拖拽池', effectiveAnimations.drag],
                  ] as const
                ).map(([key, label, value]) => (
                  <AnimationMultiPicker
                    key={String(key)}
                    label={label}
                    value={Array.isArray(value) ? value : []}
                    options={availableAnimations}
                    fallback={
                      key === 'idle'
                        ? (packConfig?.animations.idle ?? [])
                        : key === 'clicks'
                          ? (packConfig?.animations.clicks ?? [])
                          : (packConfig?.animations.drag ?? [])
                    }
                    onChange={(list) =>
                      patchPet({
                        animations: { ...effectiveAnimations, [key]: list },
                      })
                    }
                  />
                ))}
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      [
                        'sleepStart',
                        '入睡',
                        effectiveAnimations.sleepStart ?? '',
                        packConfig?.animations.sleep?.start ?? '',
                      ],
                      [
                        'sleepLoop',
                        '睡循环',
                        effectiveAnimations.sleepLoop ?? '',
                        packConfig?.animations.sleep?.loop ?? '',
                      ],
                      [
                        'sleepEnd',
                        '醒来',
                        effectiveAnimations.sleepEnd ?? '',
                        packConfig?.animations.sleep?.end ?? '',
                      ],
                    ] as const
                  ).map(([key, label, value, fallback]) => (
                    <AnimationSinglePicker
                      key={key}
                      label={label}
                      value={value}
                      options={availableAnimations}
                      fallback={fallback}
                      onChange={(name) =>
                        patchPet({
                          animations: { ...effectiveAnimations, [key]: name },
                        })
                      }
                    />
                  ))}
                </div>
              </Section>

              <Section title="漫游与梦话">
                <Toggle
                  checked={draft.pet.roam.enabled}
                  onChange={(value) =>
                    patchPet({ roam: { ...draft.pet.roam, enabled: value } })
                  }
                  label="空闲时自己走动"
                  desc="只在当前屏幕工作区内移动；拖拽或打开面板会停下。"
                />
                <Row label="走动间隔">
                  <div className="flex items-center gap-2">
                    <Slider
                      value={draft.pet.roam.minSeconds}
                      min={10}
                      max={600}
                      step={10}
                      suffix="s"
                      onChange={(value) =>
                        patchPet({
                          roam: { ...draft.pet.roam, minSeconds: value },
                        })
                      }
                    />
                    <span className="text-[11px] text-[rgba(43,43,43,0.4)]">
                      –
                    </span>
                    <Slider
                      value={draft.pet.roam.maxSeconds}
                      min={10}
                      max={1200}
                      step={10}
                      suffix="s"
                      onChange={(value) =>
                        patchPet({
                          roam: { ...draft.pet.roam, maxSeconds: value },
                        })
                      }
                    />
                  </div>
                </Row>
                <Row label="走动速度">
                  <Slider
                    value={draft.pet.roam.speed}
                    min={20}
                    max={400}
                    step={10}
                    suffix="px/s"
                    onChange={(value) =>
                      patchPet({ roam: { ...draft.pet.roam, speed: value } })
                    }
                  />
                </Row>
                <Toggle
                  checked={draft.pet.dreamTalk.enabled}
                  onChange={(value) =>
                    patchPet({
                      dreamTalk: { ...draft.pet.dreamTalk, enabled: value },
                    })
                  }
                  label="睡觉时说梦话"
                  desc="睡着后偶尔冒一句；不会吵醒。"
                />
                <Row label="梦话间隔">
                  <div className="flex items-center gap-2">
                    <Slider
                      value={draft.pet.dreamTalk.minSeconds}
                      min={60}
                      max={1800}
                      step={30}
                      suffix="s"
                      onChange={(value) =>
                        patchPet({
                          dreamTalk: {
                            ...draft.pet.dreamTalk,
                            minSeconds: value,
                          },
                        })
                      }
                    />
                    <span className="text-[11px] text-[rgba(43,43,43,0.4)]">
                      –
                    </span>
                    <Slider
                      value={draft.pet.dreamTalk.maxSeconds}
                      min={60}
                      max={3600}
                      step={30}
                      suffix="s"
                      onChange={(value) =>
                        patchPet({
                          dreamTalk: {
                            ...draft.pet.dreamTalk,
                            maxSeconds: value,
                          },
                        })
                      }
                    />
                  </div>
                </Row>
                <Toggle
                  checked={draft.pet.foreground.enabled}
                  onChange={(value) =>
                    patchPet({
                      foreground: { ...draft.pet.foreground, enabled: value },
                    })
                  }
                  label="感知前台应用"
                  desc="只在本机读进程名；默认不把窗口标题交给 AI。"
                />
                <Row label="前台轮询">
                  <Slider
                    value={draft.pet.foreground.pollSeconds}
                    min={2}
                    max={60}
                    step={1}
                    suffix="s"
                    onChange={(value) =>
                      patchPet({
                        foreground: {
                          ...draft.pet.foreground,
                          pollSeconds: value,
                        },
                      })
                    }
                  />
                </Row>
                <Toggle
                  checked={draft.pet.foreground.shareTitle}
                  onChange={(value) =>
                    patchPet({
                      foreground: {
                        ...draft.pet.foreground,
                        shareTitle: value,
                      },
                    })
                  }
                  label="允许把窗口标题交给 AI"
                  desc="关闭时只用进程名做本地反应；开启后标题可能包含文件名/网页标题。"
                />
              </Section>
            </div>
          )}

          {tab === 'voice' && (
            <div className="flex max-w-[620px] flex-col gap-4">
              <Section
                title="朗读"
                note="Edge 在线语音无需 Key；失败会自动回落到系统语音。聊天里的 🎙 用 Web Speech 做语音输入（Windows 另有离线识别兜底）。自定义语音来源可通过 registerVoiceProvider 注册。"
              >
                <Toggle
                  checked={draft.voice.enabled}
                  onChange={(value) =>
                    setField('voice', { ...draft.voice, enabled: value })
                  }
                  label="启用语音"
                  desc="关闭后所有自动播报都静音。"
                />
                <Row label="语音来源">
                  <select
                    className="cute-input w-[190px]"
                    value={draft.voice.provider}
                    onChange={(event) =>
                      setField('voice', {
                        ...draft.voice,
                        provider: event.target.value,
                      })
                    }
                  >
                    {voiceProviderOptions().map((provider) => (
                      <option key={provider.id} value={provider.id}>
                        {provider.label}
                      </option>
                    ))}
                  </select>
                </Row>
                <Row label="角色音色">
                  <select
                    className="cute-input w-[230px]"
                    value={draft.voice.voice}
                    onChange={(event) =>
                      setField('voice', {
                        ...draft.voice,
                        voice: event.target.value,
                      })
                    }
                  >
                    {(voiceList.length > 0 ? voiceList : []).map((voice) => (
                      <option key={voice.id} value={voice.id}>
                        {voice.name} · {voice.tag}
                      </option>
                    ))}
                    {voiceList.length === 0 && (
                      <option value={draft.voice.voice}>
                        晓伊 · 女 · 活泼
                      </option>
                    )}
                  </select>
                </Row>
                <Row label="语速">
                  <Slider
                    value={draft.voice.rate}
                    min={-50}
                    max={100}
                    step={5}
                    suffix="%"
                    onChange={(value) =>
                      setField('voice', { ...draft.voice, rate: value })
                    }
                  />
                </Row>
                <Row label="音量">
                  <Slider
                    value={draft.voice.volume}
                    min={0}
                    max={1}
                    step={0.05}
                    onChange={(value) =>
                      setField('voice', { ...draft.voice, volume: value })
                    }
                  />
                </Row>
                <Row
                  label="按句播放"
                  desc="长回复拆成句子逐句合成、预取下一句。"
                >
                  <button
                    type="button"
                    className={`cute-btn ${draft.voice.perSentence ? '!bg-[#eef3ff] !text-[#3b66d9]' : ''}`}
                    onClick={() =>
                      setField('voice', {
                        ...draft.voice,
                        perSentence: !draft.voice.perSentence,
                      })
                    }
                  >
                    {draft.voice.perSentence ? '开' : '关'}
                  </button>
                </Row>
                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    className="cute-btn"
                    onClick={() => void checkVoice()}
                  >
                    检查语音服务
                  </button>
                  <button
                    type="button"
                    className="cute-btn-primary"
                    onClick={() => void testVoice()}
                  >
                    试听
                  </button>
                  <span className="self-center text-[11px] text-[rgba(43,43,43,0.5)]">
                    {voiceTest ||
                      (voiceStatus?.ready
                        ? '语音服务已就绪'
                        : '语音服务未启动')}
                  </span>
                </div>
              </Section>

              <Section title="什么时候念">
                <Toggle
                  checked={draft.voice.speakChat}
                  onChange={(value) =>
                    setField('voice', { ...draft.voice, speakChat: value })
                  }
                  label="对话回复"
                  desc="回复完成后自动朗读。"
                />
                <Toggle
                  checked={draft.voice.speakMutter}
                  onChange={(value) =>
                    setField('voice', { ...draft.voice, speakMutter: value })
                  }
                  label="自动碎碎念"
                  desc="默认开启；点右键「碎碎念」也会念。"
                />
                <Toggle
                  checked={draft.voice.speakReminders}
                  onChange={(value) =>
                    setField('voice', { ...draft.voice, speakReminders: value })
                  }
                  label="待办提醒"
                  desc="到点提醒时朗读气泡内容。"
                />
              </Section>
            </div>
          )}

          {tab === 'chat' && (
            <div className="flex max-w-[620px] flex-col gap-4">
              <Section title="记录与用量">
                <Toggle
                  checked={draft.chat.showUsage}
                  onChange={(value) =>
                    setField('chat', { ...draft.chat, showUsage: value })
                  }
                  label="显示 token 用量"
                  desc="服务端有 usage 就显示真实值，没有则用字数估算并标注。"
                />
                <Toggle
                  checked={draft.chat.historyImages}
                  onChange={(value) =>
                    setField('chat', { ...draft.chat, historyImages: value })
                  }
                  label="后续轮次带上历史图片"
                  desc="只带最近几轮的图片；需要模型支持视觉。"
                />
                <Row label="最多历史图片">
                  <Slider
                    value={draft.chat.maxHistoryImages}
                    min={0}
                    max={8}
                    step={1}
                    suffix=" 张"
                    onChange={(value) =>
                      setField('chat', {
                        ...draft.chat,
                        maxHistoryImages: value,
                      })
                    }
                  />
                </Row>
              </Section>
              <Section title="表情包与工具">
                <Toggle
                  checked={draft.chat.memes}
                  onChange={(value) =>
                    setField('chat', { ...draft.chat, memes: value })
                  }
                  label="允许 AI 发表情包"
                  desc="模型可以在回复末尾用 [图:名称] 选一张内置表情。"
                />
                <Toggle
                  checked={draft.chat.tools}
                  onChange={(value) =>
                    setField('chat', { ...draft.chat, tools: value })
                  }
                  label="允许工具调用"
                  desc="时间、天气、系统资源、待办等本地只读/受控工具；模型不支持时自动退回提示词模式。"
                />
              </Section>
              <Section title="AI 碎碎念">
                <Toggle
                  checked={draft.chat.aiMutter}
                  onChange={(value) =>
                    setField('chat', { ...draft.chat, aiMutter: value })
                  }
                  label="用 AI 生成碎碎念"
                  desc="空闲时偶尔让模型说一句；会消耗 token，失败自动用配置台词。"
                />
                <Row label="AI 概率">
                  <Slider
                    value={draft.chat.aiMutterChance}
                    min={0}
                    max={100}
                    step={5}
                    suffix="%"
                    onChange={(value) =>
                      setField('chat', { ...draft.chat, aiMutterChance: value })
                    }
                  />
                </Row>
              </Section>
            </div>
          )}

          {tab === 'behavior' && (
            <div className="flex max-w-[620px] flex-col gap-4">
              <Section title="人设" note="留空跟随宠物包的人设。">
                <textarea
                  className="cute-input min-h-[130px] resize-y"
                  value={draft.behavior.persona}
                  placeholder={packConfig?.ai.persona ?? '你是 Deskling……'}
                  onChange={(event) =>
                    setField('behavior', {
                      ...draft.behavior,
                      persona: event.target.value,
                    })
                  }
                />
              </Section>
              <Section title="碎碎念">
                <Toggle
                  checked={draft.behavior.mutterEnabled}
                  onChange={(value) =>
                    setField('behavior', {
                      ...draft.behavior,
                      mutterEnabled: value,
                    })
                  }
                  label="自动碎碎念"
                  desc="空闲且没有打开面板时触发。"
                />
                <Row label="间隔下限">
                  <Slider
                    value={draft.behavior.mutterMinSeconds}
                    min={10}
                    max={1200}
                    step={10}
                    suffix="s"
                    onChange={(value) =>
                      setField('behavior', {
                        ...draft.behavior,
                        mutterMinSeconds: value,
                      })
                    }
                  />
                </Row>
                <Row label="间隔上限">
                  <Slider
                    value={draft.behavior.mutterMaxSeconds}
                    min={10}
                    max={3600}
                    step={10}
                    suffix="s"
                    onChange={(value) =>
                      setField('behavior', {
                        ...draft.behavior,
                        mutterMaxSeconds: value,
                      })
                    }
                  />
                </Row>
              </Section>
              <Section title="提示与音效">
                <Toggle
                  checked={draft.behavior.clickSound}
                  onChange={(value) =>
                    setField('behavior', {
                      ...draft.behavior,
                      clickSound: value,
                    })
                  }
                  label="点击音效"
                  desc="点击宠物时播一声很短的“啵”。"
                />
                <Toggle
                  checked={draft.behavior.notifications}
                  onChange={(value) =>
                    setField('behavior', {
                      ...draft.behavior,
                      notifications: value,
                    })
                  }
                  label="系统通知"
                  desc="窗口失焦时，聊天完成和待办提醒走系统通知。"
                />
              </Section>
              <Section title="记忆">
                <Row label="对话记忆轮数">
                  <Slider
                    value={draft.behavior.memoryRounds}
                    min={1}
                    max={50}
                    step={1}
                    suffix=" 轮"
                    onChange={(value) =>
                      setField('behavior', {
                        ...draft.behavior,
                        memoryRounds: value,
                      })
                    }
                  />
                </Row>
                <Toggle
                  checked={draft.behavior.longTermMemory}
                  onChange={(value) =>
                    setField('behavior', {
                      ...draft.behavior,
                      longTermMemory: value,
                    })
                  }
                  label="长期记忆"
                  desc="把对话要点持久化，之后聊天时按关键词召回。关闭后不再读写。"
                />
                <Row label="记忆数据">
                  <button
                    type="button"
                    className="cute-btn rounded-lg px-3 py-1 text-[12px]"
                    onClick={() => {
                      if (!window.confirm('清空所有长期记忆？此操作不可撤销。'))
                        return;
                      void invoke('memory_clear').catch(() => {});
                    }}
                  >
                    清空长期记忆
                  </button>
                </Row>
              </Section>
              <Section
                title="手机传感器"
                note="只在支持 DeviceOrientation / DeviceMotion 的浏览器里生效；桌面 Tauri 上不会触发。iOS 首次使用需要点一下宠物授权。"
              >
                <Toggle
                  checked={draft.behavior.sensors.tiltGravity}
                  onChange={(value) =>
                    setField('behavior', {
                      ...draft.behavior,
                      sensors: {
                        ...draft.behavior.sensors,
                        tiltGravity: value,
                      },
                    })
                  }
                  label="倾斜控制重力"
                  desc="手机倾斜方向代替固定向下的重力；宠物飞行时生效。"
                />
                <Toggle
                  checked={draft.behavior.sensors.shakeThrow}
                  onChange={(value) =>
                    setField('behavior', {
                      ...draft.behavior,
                      sensors: { ...draft.behavior.sensors, shakeThrow: value },
                    })
                  }
                  label="摇一摇抛出"
                  desc="摇动设备时沿加速度方向把宠物甩出去。"
                />
                <Toggle
                  checked={draft.behavior.sensors.haptics}
                  onChange={(value) =>
                    setField('behavior', {
                      ...draft.behavior,
                      sensors: { ...draft.behavior.sensors, haptics: value },
                    })
                  }
                  label="落地/碰撞振动"
                  desc="支持的设备上，落地和宠物互撞时振动一下。"
                />
              </Section>
            </div>
          )}

          {tab === 'market' && (
            <div className="max-w-[620px]">
              <MarketSettingsPanel />
            </div>
          )}

          {tab === 'model' && (
            <div className="flex max-w-[620px] flex-col gap-4">
              <Section
                title="模型服务"
                note="和聊天齿轮里的设置是同一份；Key 存系统凭据管理器。"
              >
                <label className="block">
                  <span className="cute-label">Base URL</span>
                  <TextInput
                    value={aiBase}
                    onChange={setAiBase}
                    placeholder="http://127.0.0.1:3001/v1"
                  />
                </label>
                <label className="block">
                  <span className="cute-label">模型</span>
                  <TextInput
                    value={aiModel}
                    onChange={setAiModel}
                    placeholder="auto"
                  />
                </label>
                <label className="block">
                  <span className="cute-label">API Key</span>
                  <TextInput
                    value={aiKey}
                    onChange={setAiKey}
                    type="password"
                    placeholder="留空保持不变"
                  />
                </label>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="cute-btn-primary"
                    onClick={() => void testAi()}
                  >
                    测试连接
                  </button>
                  <button
                    type="button"
                    className="cute-btn"
                    onClick={() => void saveAi()}
                  >
                    保存模型设置
                  </button>
                  <button
                    type="button"
                    className="cute-btn"
                    onClick={() => void clearKey()}
                  >
                    清除 Key
                  </button>
                </div>
                <div className="text-[11px] text-[rgba(43,43,43,0.5)]">
                  {aiStatus}
                </div>
              </Section>
            </div>
          )}

          {tab === 'data' && (
            <div className="flex max-w-[620px] flex-col gap-4">
              <Section title="聊天记录">
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="cute-btn"
                    onClick={() => {
                      if (isTauri) {
                        void invoke('open_history', {
                          pack: draft.pet.pack,
                          petName: packConfig?.name ?? draft.pet.pack,
                        }).catch(() => {});
                      }
                    }}
                  >
                    打开完整记录
                  </button>
                  <button
                    type="button"
                    className="cute-btn"
                    onClick={() => void clearHistory()}
                  >
                    清空聊天记录
                  </button>
                </div>
                <p className="text-[11px] leading-relaxed text-[rgba(43,43,43,0.45)]">
                  完整记录窗口支持单条删除、按轮清理；图片会随记录一起清理。
                </p>
              </Section>

              <Section
                title="运行环境"
                note="首次启动会下载便携 Node / Bun / ffmpeg、FreeLLMAPI 和宠物素材，不需要系统全局安装；这里显示实际使用的路径。"
              >
                <div className="flex flex-col gap-1">
                  {(
                    [
                      ['Node', runtimeStatus?.node],
                      ['Bun', runtimeStatus?.bun],
                      ['ffmpeg', runtimeStatus?.ffmpeg],
                      ['ffprobe', runtimeStatus?.ffprobe],
                    ] as const
                  ).map(([label, path]) => (
                    <div
                      key={label}
                      className="flex items-center gap-2 text-[12px]"
                    >
                      <span className="w-[54px] shrink-0 text-[rgba(43,43,43,0.45)]">
                        {label}
                      </span>
                      {path ? (
                        <span
                          className="min-w-0 flex-1 truncate text-[#3d7a32]"
                          title={path}
                        >
                          ✓ {path}
                        </span>
                      ) : (
                        <span className="text-[#d94f3d]">未找到</span>
                      )}
                    </div>
                  ))}
                  <div className="flex items-center gap-2 text-[12px]">
                    <span className="w-[54px] shrink-0 text-[rgba(43,43,43,0.45)]">
                      素材管线
                    </span>
                    {runtimeStatus?.pipeline ? (
                      <span className="text-[#3d7a32]">✓ 已随安装包提供</span>
                    ) : (
                      <span className="text-[#d94f3d]">未找到</span>
                    )}
                  </div>
                </div>
                {runtimeStatus && !runtimeStatus.ready && (
                  <div className="flex flex-col gap-2">
                    <p className="text-[11px] leading-relaxed text-[#d94f3d]">
                      有组件还没有准备好，AI sidecar、语音或视频导入可能不可用。
                    </p>
                    <button
                      type="button"
                      className="cute-btn"
                      onClick={() =>
                        void invoke('bootstrap_open').catch(() => {})
                      }
                    >
                      打开首次启动准备
                    </button>
                  </div>
                )}
              </Section>
              <Section title="重置">
                <button
                  type="button"
                  className="cute-btn"
                  onClick={() => void onReset()}
                >
                  恢复默认设置
                </button>
                <p className="text-[11px] leading-relaxed text-[rgba(43,43,43,0.45)]">
                  只重置本页偏好；聊天记录、API Key、待办和城市覆盖不会被删除。
                </p>
              </Section>
            </div>
          )}
        </main>
      </div>

      <footer className="flex h-[58px] shrink-0 items-center gap-3 border-t border-black/[0.07] bg-white/60 px-5">
        <span className="min-w-0 flex-1 truncate text-[12px] text-[rgba(43,43,43,0.55)]">
          {status ||
            error ||
            `设置文件：%APPDATA%\\com.deskling.app\\settings.json`}
        </span>
        <button
          type="button"
          className="cute-btn"
          onClick={() => {
            setDraft(settings);
            setStatus('未保存的修改已撤销。');
          }}
        >
          撤销
        </button>
        <button
          type="button"
          className="cute-btn-primary"
          disabled={saving}
          onClick={() => void onSave()}
        >
          {saving ? '保存中…' : '保存'}
        </button>
      </footer>
    </div>
  );
}
