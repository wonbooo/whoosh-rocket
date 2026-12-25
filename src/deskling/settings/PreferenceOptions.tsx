import { invoke } from '@tauri-apps/api/core';
import type { PetConfig } from '../config';
import { useDecision } from '@/components/shared/useDecision';
import { Section, Row, Toggle, Slider } from './SettingsControls';
import type { AppSettings } from './types';
type Options = {
  draft: AppSettings;
  setField: <K extends keyof AppSettings>(
    key: K,
    value: AppSettings[K],
  ) => void;
};

export function LookOptions({ draft, setField }: Options) {
  return (
    <div className="flex max-w-[620px] flex-col gap-4">
      <Section title="字号" note="只放大界面文字，不改变宠物和窗口尺寸。">
        <Row label="界面字号" desc="聊天、气泡、浮层和设置页都会跟着变。">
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
  );
}
export function ChatOptions({ draft, setField }: Options) {
  return (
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
  );
}
export function BehaviorOptions({
  draft,
  setField,
  packConfig,
  onStatus,
}: Options & {
  packConfig: PetConfig | null;
  onStatus: (message: string) => void;
}) {
  const decision = useDecision();
  const clearMemory = async () => {
    if (
      !(await decision.confirm(
        '清空所有长期记忆后无法恢复。',
        '清空长期记忆？',
        '清空',
      ))
    )
      return;
    try {
      await invoke('memory_clear');
      onStatus('长期记忆已清空。');
    } catch {
      onStatus('清空失败，请重试。');
    }
  };
  return (
    <>
      {decision.dialog}{' '}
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
              onClick={() => void clearMemory()}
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
    </>
  );
}
