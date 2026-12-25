import {
  useCallback,
  useMemo,
  type Dispatch,
  type SetStateAction,
} from 'react';
import {
  loadConfig,
  loadPacks,
  type PetConfig,
  type PetPackInfo,
} from '../config';
import { AnimationMultiPicker, AnimationSinglePicker } from './AnimationPicker';
import { PetManagePanel } from './PetManagePanel';
import type { Corner, PetSettings, PositionSettings } from './types';
import { Section, Row, Toggle, Slider } from './SettingsControls';
import type { AppSettings } from './types';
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

export function PetOptions({
  draft,
  setDraft,
  packConfig,
  setPackConfig,
  packs,
  setPacks,
}: {
  draft: AppSettings;
  setDraft: Dispatch<SetStateAction<AppSettings>>;
  packConfig: PetConfig | null;
  setPackConfig: Dispatch<SetStateAction<PetConfig | null>>;
  packs: PetPackInfo[];
  setPacks: Dispatch<SetStateAction<PetPackInfo[]>>;
}) {
  const patchPet = useCallback(
    (patch: Partial<PetSettings>) => {
      setDraft((value) => ({ ...value, pet: { ...value.pet, ...patch } }));
    },
    [setDraft],
  );

  const patchExtra = useCallback(
    (index: number, patch: Partial<PetSettings>) => {
      setDraft((value) => ({
        ...value,
        extras: value.extras.map((extra, i) =>
          i === index ? { ...extra, ...patch } : extra,
        ),
      }));
    },
    [setDraft],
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
  }, [packConfig, setDraft]);

  const removeExtra = useCallback(
    (index: number) => {
      setDraft((value) => ({
        ...value,
        extras: value.extras.filter((_, i) => i !== index),
      }));
    },
    [setDraft],
  );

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
  const effectiveAnimations = useMemo(
    () =>
      draft.pet.animations ?? {
        idle: packConfig?.animations.idle ?? [],
        clicks: packConfig?.animations.clicks ?? [],
        drag: packConfig?.animations.drag ?? [],
        sleepStart: packConfig?.animations.sleep?.start ?? null,
        sleepLoop: packConfig?.animations.sleep?.loop ?? null,
        sleepEnd: packConfig?.animations.sleep?.end ?? null,
      },
    [draft.pet.animations, packConfig],
  );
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

  return (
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
            onChange={(event) => patchPet({ outfit: event.target.value })}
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
                  ids.has(extra.pack) ? extra : { ...extra, pack: 'lulu' },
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
                  {!outfits.some((outfit) => outfit.id === extra.outfit) && (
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
            <span className="text-[11px] text-[rgba(43,43,43,0.4)]">×</span>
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
            <span className="text-[11px] text-[rgba(43,43,43,0.4)]">–</span>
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
            <span className="text-[11px] text-[rgba(43,43,43,0.4)]">–</span>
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
  );
}
