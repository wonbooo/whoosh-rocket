import { invoke } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { useEffect, useState } from 'react';
import {
  loadConfig,
  loadPacks,
  type PetConfig,
  type PetPackInfo,
} from '../config';
import { MarketSettingsPanel } from './MarketSettingsPanel';
import type { AppSettings } from './types';
import { useSettings } from './useSettings';
import { useDecision } from '@/components/shared/useDecision';
import { same, rebaseDraft } from './rebase';
import { LookOptions, ChatOptions, BehaviorOptions } from './PreferenceOptions';
import { VoiceOptions } from './VoiceOptions';
import { ModelOptions } from './ModelOptions';
import { PetOptions } from './PetOptions';
import { DataOptions } from './DataOptions';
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

  const [original, setOriginal] = useState(settings);
  const [conflict, setConflict] = useState(false);
  const [modelOpened, setModelOpened] = useState(false);
  const changed = !same(draft, settings);
  const decision = useDecision();
  if (original !== settings) {
    const next = rebaseDraft(original, draft, settings);
    setDraft(next.merged);
    setOriginal(settings);
    setConflict(!same(next.merged, settings) && (next.conflict || conflict));
  }
  useEffect(() => {
    document.documentElement.style.setProperty(
      '--font-scale',
      String(draft.appearance.fontScale || 1),
    );
  }, [draft.appearance.fontScale]);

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

  const setField = <K extends keyof AppSettings>(
    key: K,
    value: AppSettings[K],
  ) => {
    setDraft((current) => ({ ...current, [key]: value }));
  };

  const onSave = async () => {
    if (
      conflict &&
      !(await decision.confirm(
        '其他窗口修改了相同偏好。继续将使用本窗口对冲突字段的选择。',
        '确认保存当前选择？',
        '保存',
      ))
    )
      return;
    setStatus('保存中…');
    const saved = await save(draft);
    if (saved) {
      setDraft(saved);
      setConflict(false);
    }
    setStatus(saved ? '已保存，宠物会立即应用。' : '保存失败，当前修改仍在。');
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

  const onReset = async () => {
    if (
      !(await decision.confirm(
        '将重置宠物、语音、聊天偏好及未保存的偏好修改。',
        '恢复默认设置？',
        '恢复默认',
      ))
    )
      return;
    const saved = await reset();
    if (saved) {
      setDraft(saved);
      setConflict(false);
    }
    setStatus(saved ? '已恢复默认设置。' : '恢复失败。');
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
      {decision.dialog}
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
        <nav className="flex w-[132px] shrink-0 flex-col overflow-y-auto gap-1 border-r border-black/[0.07] p-3">
          {TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`flex items-center gap-2 rounded-xl px-3 py-2 text-left text-[14px] ${
                tab === item.id
                  ? 'bg-white text-[#2b2b2b] shadow-sm'
                  : 'text-[rgba(43,43,43,0.55)] hover:bg-white/60'
              }`}
              aria-pressed={tab === item.id}
              onClick={() => {
                if (item.id === 'model') setModelOpened(true);
                setTab(item.id);
                setStatus('');
              }}
            >
              <span>{item.icon}</span>
              {item.label}
            </button>
          ))}
          <span className="flex-1" />
          <div className="rounded-xl bg-white/50 px-3 py-2 text-[11px] leading-relaxed text-[rgba(43,43,43,0.4)]">
            偏好修改后点右下角「保存」。
            <br />
            行情和模型服务单独保存。
          </div>
        </nav>

        <main className="cute-scroll min-w-0 min-h-0 flex-1 overflow-y-auto p-5">
          <fieldset disabled={saving} className="min-w-0">
            {tab === 'look' && (
              <LookOptions draft={draft} setField={setField} />
            )}
            {tab === 'pet' && (
              <PetOptions
                {...{
                  draft,
                  setDraft,
                  packs,
                  setPacks,
                  packConfig,
                  setPackConfig,
                }}
              />
            )}
            {tab === 'voice' && (
              <VoiceOptions draft={draft} setField={setField} />
            )}
            {tab === 'chat' && (
              <ChatOptions draft={draft} setField={setField} />
            )}
            {tab === 'behavior' && (
              <BehaviorOptions
                draft={draft}
                setField={setField}
                packConfig={packConfig}
                onStatus={setStatus}
              />
            )}
            {tab === 'market' && (
              <div className="max-w-[620px]">
                <MarketSettingsPanel />
              </div>
            )}
            {modelOpened && (
              <div hidden={tab !== 'model'}>
                <ModelOptions />
              </div>
            )}
            {tab === 'data' && (
              <DataOptions
                draft={draft}
                packConfig={packConfig}
                onReset={onReset}
                setStatus={setStatus}
              />
            )}
          </fieldset>
        </main>
      </div>

      <footer className="flex h-[58px] shrink-0 items-center gap-3 border-t border-black/[0.07] bg-white/60 px-5">
        <span className="min-w-0 flex-1 truncate text-[12px] text-[rgba(43,43,43,0.55)]">
          {tab === 'model'
            ? '模型服务使用页内的独立保存按钮'
            : conflict
              ? '其他窗口也修改了相同设置，请核对后保存或撤销'
              : error ||
                status ||
                (changed
                  ? '有未保存的偏好设置'
                  : '偏好保存在本机应用数据目录中。')}
        </span>
        <button
          type="button"
          className="cute-btn"
          disabled={saving || !changed || tab === 'model'}
          onClick={() => {
            setDraft(settings);
            setConflict(false);
            setStatus('未保存的修改已撤销。');
          }}
        >
          撤销
        </button>
        <button
          type="button"
          className="cute-btn-primary"
          disabled={saving || !changed || tab === 'model'}
          onClick={() => void onSave()}
        >
          {saving ? '保存中…' : '保存'}
        </button>
      </footer>
    </div>
  );
}
