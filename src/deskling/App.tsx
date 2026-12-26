import { useDesktopMode } from './useDesktopMode';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createBridge } from './bridge';
import { accessoryOf, loadConfig, type PetConfig } from './config';
import { AnimationPlayer } from './engine/animation';
import { Pet } from './engine/pet';
import type { WorkStatus } from './engine/work-status';
import { useForeground } from './foreground/useForeground';
import { alertText, evaluateAlert, useAlerts } from './market/alerts';
import { formatChange, formatPrice } from './market/biquote';
import { useMarketCenter } from './market/useMarketCenter';
import { applySettings } from './settings/effective';
import { useSettings } from './settings/useSettings';
import { formatStockPercent, formatStockPrice } from './stocks/format';
import { marketSession, todayInMarket } from './stocks/session';
import { Bubble } from './ui/Bubble';
import { ContextMenu } from './ui/ContextMenu';
import { playClickSound } from './ui/click-sound';
import { useBubbleApi, useMenuApi, useScoreApi } from './ui/hooks';
import { DeskPanel } from './ui/panel/DeskPanel';
import { MarketFloat } from './ui/panel/MarketFloat';
import { SystemFloat } from './ui/panel/SystemFloat';
import { TodoFloat } from './ui/panel/TodoFloat';
import { useDreamTalk } from './ui/panel/useDreamTalk';
import { useEnvironment } from './ui/panel/useEnvironment';
import { useMutter } from './ui/panel/useMutter';
import { useSystemStats } from './ui/panel/useSystemStats';
import { useTodoReminders } from './ui/panel/useTodoReminders';
import { useTodos } from './ui/panel/useTodos';
import { WeatherFloat } from './ui/panel/WeatherFloat';
import { ScorePopup } from './ui/ScorePopup';
import { useVoice } from './voice/useVoice';

type PetCommand =
  | { kind: 'say'; text: string; duration?: number; target?: string }
  | { kind: 'anim'; name: string; target?: string }
  | { kind: 'throw'; angle: number; power: number; target?: string }
  | { kind: 'position'; rx: number; ry: number; target?: string }
  | { kind: 'sleep'; target?: string }
  | { kind: 'wake'; target?: string };

export function App({ windowLabel = 'pet' }: { windowLabel?: string }) {
  const bridge = useMemo(() => createBridge(), []);
  const settingsStore = useSettings();
  const { settings, ready: settingsReady } = settingsStore;
  const extraIndex =
    windowLabel === 'pet-2' ? 0 : windowLabel === 'pet-3' ? 1 : -1;
  const isPrimary = extraIndex < 0;
  const petSettings = isPrimary
    ? settings.pet
    : (settings.extras[extraIndex] ?? null);
  const scopedSettings = useMemo(
    () => (petSettings ? { ...settings, pet: petSettings } : settings),
    [settings, petSettings],
  );
  const [config, setConfig] = useState<PetConfig | null>(null);
  const [bootError, setBootError] = useState('');
  const [chatOpen, setChatOpen] = useState(false);
  const [todoOpen, setTodoOpen] = useState(false);
  const [weatherOpen, setWeatherOpen] = useState(false);
  const [marketOpen, setMarketOpen] = useState(false);
  const [systemOpen, setSystemOpen] = useState(false);
  const [debugOn, setDebugOn] = useState(false);
  const [debugText, setDebugText] = useState('');
  const [configRevision, setConfigRevision] = useState(0);

  const videoA = useRef<HTMLVideoElement>(null);
  const videoB = useRef<HTMLVideoElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const hitRef = useRef<HTMLDivElement>(null);
  const todoPanelRef = useRef<HTMLDivElement>(null);
  const weatherPanelRef = useRef<HTMLDivElement>(null);
  const marketPanelRef = useRef<HTMLDivElement>(null);
  const systemPanelRef = useRef<HTMLDivElement>(null);
  const petRef = useRef<Pet | null>(null);

  const overlayOpen =
    chatOpen || todoOpen || weatherOpen || marketOpen || systemOpen;
  const overlayOpenRef = useRef(overlayOpen);
  overlayOpenRef.current = overlayOpen;

  const { api: bubbleApi, state: bubbleState } = useBubbleApi();
  const { api: scoreApi, state: scoreState } = useScoreApi();
  const { api: menuApi, state: menuState } = useMenuApi();
  const todos = useTodos(bridge.isDesktop);
  const environment = useEnvironment(bridge.isDesktop);
  const mode = useDesktopMode(bridge.isDesktop);
  const marketCenter = useMarketCenter(mode.market, isPrimary);
  const alerts = useAlerts();
  const { rules, updateTriggered } = alerts;
  const { query: envQuery } = environment;
  const { stats: systemStats, error: systemError } = useSystemStats(
    systemOpen,
    bridge.isDesktop,
  );

  const log = useCallback(
    (tag: string, data: Record<string, unknown>) => {
      if (!bridge.isDesktop) return;
      const line = JSON.stringify({ tag, t: Date.now(), ...data });
      void bridge.log(line);
    },
    [bridge],
  );

  const clickSound = useCallback(() => {
    if (settings.behavior.clickSound) playClickSound();
  }, [settings.behavior.clickSound]);

  const notify = useCallback(
    (title: string, body: string) => {
      if (!settings.behavior.notifications) return;
      void bridge.notify(title, body);
    },
    [bridge, settings.behavior.notifications],
  );

  const marketLine = useMemo(() => {
    const parts: string[] = [];
    for (const symbol of marketCenter.globalWatchlist.slice(0, 6)) {
      const quote = marketCenter.globalQuotes[symbol];
      if (quote) {
        const state = quote.marketState === 'closed' ? '，收盘' : '';
        parts.push(
          `${symbol} ${formatPrice(quote.mid)}（${formatChange(quote.dayDiffPercent)}${state}）`,
        );
      }
    }
    for (const entry of marketCenter.stockWatchlist.slice(0, 6)) {
      const quote = marketCenter.stockQuotes[entry.symbol];
      if (quote) {
        parts.push(
          `${quote.name || entry.name || entry.code} ${formatStockPrice(quote.price)}（${formatStockPercent(
            quote.changePercent,
          )}）`,
        );
      }
    }
    return parts.join('；');
  }, [
    marketCenter.globalWatchlist,
    marketCenter.globalQuotes,
    marketCenter.stockWatchlist,
    marketCenter.stockQuotes,
  ]);

  const voice = useVoice(settings, bridge.isDesktop, log);
  const voiceRef = useRef(voice);
  voiceRef.current = voice;

  const speakMutter = useCallback(
    (text: string) => {
      if (!settings.voice.enabled || !settings.voice.speakMutter) return;
      void voiceRef.current.speak(text);
    },
    [settings.voice.enabled, settings.voice.speakMutter],
  );

  const speakReminder = useCallback(
    (text: string) => {
      if (!settings.voice.enabled || !settings.voice.speakReminders) return;
      void voiceRef.current.speak(text);
    },
    [settings.voice.enabled, settings.voice.speakReminders],
  );

  // 到价提醒：后台行情更新时检查规则；只在实时行情下判断，休市不误报。
  useEffect(() => {
    if (!isPrimary || typeof BroadcastChannel === 'undefined') return;
    const channel = new BroadcastChannel('whoosh-office-count');
    channel.onmessage = ({ data }) => {
      if (!Number.isSafeInteger(data?.count) || data.count <= 0) return;
      const text = '有 ' + data.count + ' 条采购工作提醒，请打开预警中心查看。';
      bubbleApi.show(text, 6000);
      if (data.speech === true) speakReminder(text);
    };
    return () => channel.close();
  }, [isPrimary, bubbleApi, speakReminder]);

  useEffect(() => {
    if (!isPrimary || !mode.market || rules.length === 0) return;
    const triggered = new Set<string>();
    const reset = new Set<string>();
    for (const rule of rules) {
      if (!rule.enabled) continue;
      if (rule.source === 'global') {
        const quote = marketCenter.globalQuotes[rule.symbol];
        if (quote?.marketState !== 'open' || quote.stale) continue;
        const met = evaluateAlert(rule, quote.mid, quote.dayDiffPercent);
        if (met && !rule.triggered) {
          triggered.add(rule.id);
          const message = `${rule.name} ${rule.symbol} 现价 ${formatPrice(quote.mid)}（${formatChange(
            quote.dayDiffPercent,
          )}），提醒：${alertText(rule)}`;
          bubbleApi.show(message, 6000);
          notify('到价提醒', message);
          speakReminder(message);
        } else if (!met && rule.triggered) {
          reset.add(rule.id);
        }
        continue;
      }
      const quote = marketCenter.stockQuotes[rule.symbol];
      if (!quote) continue;
      const session = marketSession(quote.market);
      const today = todayInMarket(quote.market);
      if (!session.open || quote.date !== today || quote.price <= 0) continue;
      const met = evaluateAlert(rule, quote.price, quote.changePercent);
      if (met && !rule.triggered) {
        triggered.add(rule.id);
        const message = `${rule.name} ${rule.symbol} 现价 ${formatStockPrice(
          quote.price,
        )}（${formatStockPercent(quote.changePercent)}），提醒：${alertText(rule)}`;
        bubbleApi.show(message, 6000);
        notify('到价提醒', message);
        speakReminder(message);
      } else if (!met && rule.triggered) {
        reset.add(rule.id);
      }
    }
    if (triggered.size > 0 || reset.size > 0) {
      updateTriggered(triggered, reset);
    }
  }, [
    rules,
    isPrimary,
    mode.market,
    updateTriggered,
    marketCenter.globalQuotes,
    marketCenter.stockQuotes,
    bubbleApi,
    notify,
    speakReminder,
  ]);

  const foregroundInfo = useForeground({
    enabled:
      Boolean(config) &&
      bridge.isDesktop &&
      isPrimary &&
      settings.pet.foreground.enabled,
    react: settings.pet.foreground.react,
    pollSeconds: settings.pet.foreground.pollSeconds,
    petRef,
    bubble: bubbleApi,
    onLog: log,
  });

  const generateMutter = useCallback(async (): Promise<string | null> => {
    if (!config || !settings.chat.aiMutter) return null;
    const pending = todos.items
      .filter((todo) => !todo.done)
      .slice(0, 5)
      .map((todo) => todo.text)
      .join('；');
    const weather = environment.facts?.weather;
    const place = [environment.facts?.region, environment.facts?.city]
      .filter(Boolean)
      .join('');
    const foregroundLine =
      foregroundInfo?.process && isPrimary
        ? `主人现在的前台应用：${foregroundInfo.process}${
            settings.pet.foreground.shareTitle && foregroundInfo.title
              ? `（${foregroundInfo.title}）`
              : ''
          }。`
        : '';
    const context = [
      pending ? `未完成待办：${pending}。` : '现在没有未完成待办。',
      place ? `城市：${place}。` : '',
      weather
        ? `现在外面${weather.summary}，${Math.round(weather.temperatureC)}°C。`
        : '',
      marketLine ? `自选行情：${marketLine}。` : '',
      foregroundLine,
      `现在是 ${new Date().toLocaleString('zh-CN')}。`,
    ]
      .filter(Boolean)
      .join('\n');
    try {
      const text = await invoke<string>('ai_mutter', {
        system: config.ai.persona,
        context,
      });
      return text.trim() || null;
    } catch (reason) {
      log('mutter-ai-error', { message: String(reason) });
      return null;
    }
  }, [
    config,
    settings.chat.aiMutter,
    settings.pet.foreground.shareTitle,
    todos.items,
    environment.facts,
    foregroundInfo,
    isPrimary,
    marketLine,
    log,
  ]);

  // 主宠物负责碎碎念/提醒/说梦话/前台感知；陪玩宠物只保留本体与交互，避免多只同时说话。
  const mutterConfig = isPrimary ? config : null;
  const { speak: mutterSpeak } = useMutter({
    config: mutterConfig,
    petRef,
    bubble: bubbleApi,
    panelOpen: overlayOpen,
    menuOpen: menuState.open,
    todos: todos.items,
    environment: environment.facts,
    marketLine,
    onLog: log,
    speak: speakMutter,
    generate:
      isPrimary && mode.petAi && settings.chat.aiMutter
        ? generateMutter
        : undefined,
    aiChance: settings.chat.aiMutterChance,
  });
  const mutterNow = useCallback(() => {
    mutterSpeak(true);
  }, [mutterSpeak]);

  useTodoReminders({
    enabled: Boolean(config) && bridge.isDesktop && isPrimary,
    todos: todos.items,
    markReminded: todos.markReminded,
    petRef,
    bubble: bubbleApi,
    panelOpen: overlayOpen,
    menuOpen: menuState.open,
    onLog: log,
    speak: speakReminder,
    notify,
  });

  useDreamTalk({
    enabled: Boolean(config?.dreamTalk.enabled) && isPrimary,
    config,
    petRef,
    bubble: bubbleApi,
    onLog: log,
    speak: speakMutter,
  });

  useEffect(() => {
    if (!settingsReady) return;
    void configRevision; // 设置页改动作后强制重读宠物包
    if (!petSettings) {
      setConfig(null);
      return;
    }
    let alive = true;
    loadConfig(petSettings.pack, petSettings.outfit)
      .then((base) => applySettings(base, scopedSettings))
      .then((next) => {
        if (alive) setConfig(next);
      })
      .catch((error: unknown) => {
        if (alive)
          setBootError(error instanceof Error ? error.message : String(error));
      });
    return () => {
      alive = false;
    };
  }, [settingsReady, petSettings, scopedSettings, configRevision]);

  // 主窗口负责按 extras 数量显示/隐藏 pet-2 / pet-3。
  useEffect(() => {
    if (!isPrimary || !bridge.isDesktop || !settingsReady) return;
    const count = settings.extras.length;
    void invoke('sync_pet_windows', { count }).catch((error: unknown) =>
      log('window-sync-error', { message: String(error) }),
    );
  }, [isPrimary, bridge.isDesktop, settingsReady, settings.extras.length, log]);

  useEffect(() => {
    document.documentElement.style.setProperty(
      '--font-scale',
      String(settings.appearance.fontScale || 1),
    );
  }, [settings.appearance.fontScale]);

  const playAction = useCallback((name: string) => {
    petRef.current?.playAction(name);
  }, []);

  const setWorkStatus = useCallback((status: WorkStatus | null) => {
    petRef.current?.setWorkStatus(status);
  }, []);

  const openSettings = useCallback(() => {
    menuApi.close();
    if (bridge.isDesktop) {
      void invoke('open_settings').catch((error: unknown) => {
        log('settings-open-error', { message: String(error) });
      });
    } else {
      window.open(
        `${location.pathname}?view=settings`,
        '_blank',
        'width=780,height=720',
      );
    }
    log('settings-open', {});
  }, [menuApi, bridge.isDesktop, log]);

  const openHistory = useCallback(() => {
    menuApi.close();
    const pack = config?.pack ?? 'lulu';
    const petName = config?.name ?? '';
    if (bridge.isDesktop) {
      void invoke('open_history', { pack, petName }).catch((error: unknown) => {
        log('history-open-error', { message: String(error) });
      });
    } else {
      const query = new URLSearchParams({
        view: 'history',
        pack,
        name: petName,
      });
      window.open(
        `${location.pathname}?${query}`,
        '_blank',
        'width=760,height=720',
      );
    }
    log('history-open', { pack });
  }, [menuApi, bridge.isDesktop, log, config?.pack, config?.name]);

  const openChat = useCallback(() => {
    menuApi.close();
    setTodoOpen(false);
    setWeatherOpen(false);
    setMarketOpen(false);
    setSystemOpen(false);
    setChatOpen(true);
    if (settings.voice.enabled && settings.voice.provider === 'edge') {
      void voiceRef.current.warmup();
    }
  }, [menuApi, settings.voice.enabled, settings.voice.provider]);

  const closeChat = useCallback(() => {
    setChatOpen(false);
  }, []);

  const openTodo = useCallback(() => {
    menuApi.close();
    setChatOpen(false);
    setWeatherOpen(false);
    setMarketOpen(false);
    setSystemOpen(false);
    setTodoOpen(true);
  }, [menuApi]);

  const closeTodo = useCallback(() => {
    setTodoOpen(false);
  }, []);

  const openWeather = useCallback(() => {
    menuApi.close();
    setChatOpen(false);
    setTodoOpen(false);
    setMarketOpen(false);
    setSystemOpen(false);
    setWeatherOpen(true);
    log('weather-open', {});
    void envQuery({ fresh: true });
  }, [menuApi, log, envQuery]);

  const closeWeather = useCallback(() => {
    setWeatherOpen(false);
  }, []);

  const openMarket = useCallback(() => {
    menuApi.close();
    setChatOpen(false);
    setTodoOpen(false);
    setWeatherOpen(false);
    setSystemOpen(false);
    setMarketOpen(true);
    log('market-open', {});
  }, [menuApi, log]);

  const closeMarket = useCallback(() => {
    setMarketOpen(false);
  }, []);

  const openSystem = useCallback(() => {
    menuApi.close();
    setChatOpen(false);
    setTodoOpen(false);
    setWeatherOpen(false);
    setMarketOpen(false);
    setSystemOpen(true);
    log('system-open', {});
  }, [menuApi, log]);

  const closeSystem = useCallback(() => {
    setSystemOpen(false);
  }, []);

  const toggleVoice = useCallback(() => {
    const next = !settings.voice.enabled;
    void settingsStore.save({
      ...settings,
      voice: { ...settings.voice, enabled: next },
    });
    if (!next) voiceRef.current.stop();
    log('voice', { on: next });
  }, [settings, settingsStore, log]);

  // 任一浮层打开时整窗接收鼠标；关闭后回到只命中宠物身体。
  useEffect(() => {
    petRef.current?.setPanelOpen(overlayOpen);
  }, [overlayOpen]);

  useEffect(() => {
    if (!config) return;
    const a = videoA.current;
    const b = videoB.current;
    const stage = stageRef.current;
    const hit = hitRef.current;
    if (!a || !b || !stage || !hit) return;

    const player = new AnimationPlayer(a, b, config.assetPack);
    const pet = new Pet({
      config,
      bridge,
      petId: windowLabel,
      player,
      bubble: bubbleApi,
      score: scoreApi,
      clickSound,
      sensors: settings.behavior.sensors,
      // 副宠物默认参与；Rust 的 pet-active 事件会在隐藏时关掉它。
      active: true,
      menu: menuApi,
      stage,
      hit,
      onChat: openChat,
      onTodo: openTodo,
      onMutter: mutterNow,
      onWeather: openWeather,
      onMarket: openMarket,
      onSystem: openSystem,
      onSettings: openSettings,
      onHistory: openHistory,
    });
    petRef.current = pet;
    pet.setPanelOpen(overlayOpenRef.current);
    void pet.start().catch((error: unknown) => {
      setBootError(error instanceof Error ? error.message : String(error));
    });

    // DPI 变化：resize 事件之外再轮询一次，防止 WebView2 不派发 resize。
    let lastDpr = window.devicePixelRatio || 1;
    const dprTimer = window.setInterval(() => {
      const dpr = window.devicePixelRatio || 1;
      if (Math.abs(dpr - lastDpr) > 0.001) {
        lastDpr = dpr;
        void pet.onScaleChange();
      }
    }, 400);
    const onResize = (): void => void pet.sync();
    window.addEventListener('resize', onResize);

    return () => {
      window.clearInterval(dprTimer);
      window.removeEventListener('resize', onResize);
      pet.dispose();
      player.dispose();
      if (petRef.current === pet) petRef.current = null;
    };
  }, [
    config,
    bridge,
    bubbleApi,
    scoreApi,
    clickSound,
    settings.behavior.sensors,
    menuApi,
    openChat,
    openTodo,
    mutterNow,
    openWeather,
    openMarket,
    openSystem,
    openSettings,
    openHistory,
    windowLabel,
  ]);

  // 副宠物被移除后立即停止上报状态/参与互撞，不用等窗口隐藏完成。
  useEffect(() => {
    const active = isPrimary || Boolean(petSettings);
    log('pet-active-settings', { active });
    petRef.current?.setActive(active);
  }, [isPrimary, petSettings, log]);

  // Rust 在显示/隐藏 pet-2 / pet-3 时发事件，关闭隐藏窗口的运动上报。
  useEffect(() => {
    if (!bridge.isDesktop || isPrimary) return;
    let alive = true;
    let unlisten: (() => void) | undefined;
    void listen<{ target?: string; active: boolean }>('pet-active', (event) => {
      if (event.payload.target && event.payload.target !== windowLabel) return;
      log('pet-active-event', { active: event.payload.active });
      petRef.current?.setActive(event.payload.active);
    }).then((stop) => {
      if (alive) unlisten = stop;
      else stop();
    });
    return () => {
      alive = false;
      unlisten?.();
    };
  }, [bridge, isPrimary, windowLabel, log]);

  // 设置页增删动作/宠物后，重启当前宠物包配置。
  useEffect(() => {
    if (!bridge.isDesktop) return;
    let alive = true;
    let unlisten: (() => void) | undefined;
    void listen<string>('pet-pack-changed', (event) => {
      if (!petSettings || petSettings.pack !== event.payload) return;
      log('pet-pack-changed', { pack: event.payload });
      setConfigRevision((value) => value + 1);
    }).then((stop) => {
      if (alive) unlisten = stop;
      else stop();
    });
    return () => {
      alive = false;
      unlisten?.();
    };
  }, [bridge, petSettings, log]);

  // 本地 HTTP 接口 / 其它窗口发来的控制命令。
  useEffect(() => {
    if (!bridge.isDesktop) return;
    let alive = true;
    let unlisten: (() => void) | undefined;
    void listen<PetCommand>('pet-command', (event) => {
      const command = event.payload;
      log('pet-command', {
        window: windowLabel,
        kind: command.kind,
        target: command.target,
      });
      if (command.target && command.target !== windowLabel) return;
      if (command.kind === 'say') {
        bubbleApi.show(command.text, command.duration ?? 3000);
      } else if (command.kind === 'anim') {
        petRef.current?.playAction(command.name);
      } else if (command.kind === 'throw') {
        petRef.current?.applyThrowCommand(command.angle, command.power);
      } else if (command.kind === 'position') {
        petRef.current?.moveToNormalized(command.rx, command.ry);
      } else if (command.kind === 'sleep') {
        petRef.current?.sleepExternal();
      } else if (command.kind === 'wake') {
        petRef.current?.wakeExternal();
      }
    }).then((stop) => {
      if (alive) unlisten = stop;
      else stop();
    });
    return () => {
      alive = false;
      unlisten?.();
    };
  }, [bridge, bubbleApi, windowLabel, log]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        if (systemOpen) closeSystem();
        else if (marketOpen) closeMarket();
        else if (weatherOpen) closeWeather();
        else if (todoOpen) closeTodo();
        else if (chatOpen) closeChat();
        else menuApi.close();
        return;
      }
      if (event.key === 'F12' && import.meta.env.DEV) {
        event.preventDefault();
        setDebugOn((on) => !on);
        return;
      }
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target;
      const typing =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement;
      if (typing) return;
      if (event.key === 't' || event.key === 'T') {
        if (!chatOpen) {
          event.preventDefault();
          openChat();
        }
        return;
      }
      if (event.key === 'd' || event.key === 'D') {
        event.preventDefault();
        if (todoOpen) closeTodo();
        else openTodo();
        return;
      }
      if (event.key === 'm' || event.key === 'M') {
        event.preventDefault();
        if (marketOpen) closeMarket();
        else openMarket();
        return;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    systemOpen,
    marketOpen,
    weatherOpen,
    todoOpen,
    chatOpen,
    closeSystem,
    closeMarket,
    closeWeather,
    closeTodo,
    closeChat,
    menuApi,
    openChat,
    openTodo,
    openMarket,
  ]);

  useEffect(() => {
    const prevent = (event: Event): void => event.preventDefault();
    document.addEventListener('contextmenu', prevent);
    return () => document.removeEventListener('contextmenu', prevent);
  }, []);

  // 宠物拖拽是自定义 pointer 手势；别让 WebView2 把视频/命中区当成原生拖放，
  // 否则 disabled drag-drop 的窗口可能进入 OLE 拖放模态循环。
  useEffect(() => {
    const prevent = (event: DragEvent): void => {
      const target = event.target;
      if (target instanceof Element && target.closest('#stage'))
        event.preventDefault();
    };
    document.addEventListener('dragstart', prevent);
    return () => document.removeEventListener('dragstart', prevent);
  }, []);

  useEffect(() => {
    if (!debugOn) return;
    let alive = true;
    const tick = async (): Promise<void> => {
      try {
        const geo = await bridge.getGeometry();
        if (!alive) return;
        setDebugText(
          `dpr ${(window.devicePixelRatio || 1).toFixed(2)}  scale ${geo.scale.toFixed(2)}\n` +
            `win ${geo.win_x},${geo.win_y} ${geo.win_w}x${geo.win_h}\n` +
            `work ${geo.work_x},${geo.work_y} ${geo.work_w}x${geo.work_h}`,
        );
      } catch {
        /* 调试面板拿不到几何信息就留空 */
      }
    };
    void tick();
    const timer = window.setInterval(() => void tick(), 500);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [debugOn, bridge]);

  const petHeight = config ? (config.size * 9) / 16 : 258.75;
  const bubbleBottom = petHeight + 34;
  const accessory = config ? accessoryOf(config) : undefined;

  if (!petSettings) return null;

  return (
    <div
      className="absolute inset-0"
      data-window={windowLabel}
      onPointerDown={(event) => {
        if (!todoOpen && !weatherOpen && !marketOpen && !systemOpen) return;
        const target = event.target as Node | null;
        if (target === null) return;
        if (todoPanelRef.current?.contains(target)) return;
        if (weatherPanelRef.current?.contains(target)) return;
        if (marketPanelRef.current?.contains(target)) return;
        if (systemPanelRef.current?.contains(target)) return;
        if (stageRef.current?.contains(target)) return; // 点宠物本体不收起
        if (systemOpen) closeSystem();
        else if (marketOpen) closeMarket();
        else if (todoOpen) closeTodo();
        else if (weatherOpen) closeWeather();
      }}
    >
      <Bubble
        text={bootError ? `Deskling 启动失败：${bootError}` : bubbleState.text}
        on={Boolean(bootError) || bubbleState.on}
        bottom={bubbleBottom}
      />

      {scoreState.on && (
        <ScorePopup
          key={scoreState.seq}
          x={scoreState.x}
          y={scoreState.y}
          score={scoreState.score}
          speed={scoreState.speed}
          size={scoreState.size}
        />
      )}

      {config && (
        <div
          id="stage"
          ref={stageRef}
          className="stage pointer-events-none absolute bottom-5 left-1/2"
          style={{
            width: config.size,
            height: petHeight,
            transform: 'translateX(-50%)',
          }}
          onDragStart={(event) => event.preventDefault()}
        >
          <video
            id="videoA"
            ref={videoA}
            className="pet-video"
            muted
            autoPlay
            playsInline
            preload="auto"
            draggable={false}
          />
          <video
            id="videoB"
            ref={videoB}
            className="pet-video"
            muted
            autoPlay
            playsInline
            preload="auto"
            draggable={false}
          />
          {accessory && (
            <img
              src={accessory.src}
              alt=""
              aria-hidden="true"
              className="pet-accessory"
              style={{
                left: `${accessory.x ?? 58}%`,
                top: `${accessory.y ?? 10}%`,
                width: `${accessory.w ?? 13}%`,
              }}
            />
          )}
          <div
            id="hit"
            ref={hitRef}
            className="pet-hit"
            aria-label={config.name}
            draggable={false}
            onDragStart={(event) => event.preventDefault()}
          />
        </div>
      )}

      <ContextMenu
        api={menuApi}
        open={menuState.open}
        x={menuState.x}
        y={menuState.y}
        items={menuState.items}
      />

      {config && (
        <TodoFloat
          open={todoOpen}
          store={todos}
          petHeight={petHeight}
          onClose={closeTodo}
          panelRef={todoPanelRef}
        />
      )}

      {config && (
        <WeatherFloat
          open={weatherOpen}
          env={environment}
          petHeight={petHeight}
          onClose={closeWeather}
          panelRef={weatherPanelRef}
        />
      )}

      {config && (
        <MarketFloat
          enabled={mode.market}
          open={marketOpen}
          alerts={alerts}
          globalWatchlist={marketCenter.globalWatchlist}
          stockWatchlist={marketCenter.stockWatchlist}
          globalQuotes={marketCenter.globalQuotes}
          stockQuotes={marketCenter.stockQuotes}
          petHeight={petHeight}
          onClose={closeMarket}
          panelRef={marketPanelRef}
        />
      )}

      {config && (
        <SystemFloat
          open={systemOpen}
          stats={systemStats}
          error={systemError}
          petHeight={petHeight}
          onClose={closeSystem}
          panelRef={systemPanelRef}
        />
      )}

      {config && (
        <DeskPanel
          open={chatOpen}
          config={config}
          settings={settings}
          voice={voice}
          isDesktop={bridge.isDesktop}
          onClose={closeChat}
          onVoiceToggle={toggleVoice}
          onOpenHistory={openHistory}
          foreground={foregroundInfo}
          playAction={playAction}
          onWorkStatus={setWorkStatus}
          onNotify={notify}
          todos={todos}
          environment={environment}
          marketLine={marketLine}
        />
      )}

      {debugOn && (
        <div
          id="debug"
          className="pointer-events-none absolute left-2 top-2 z-[9] whitespace-pre rounded-lg bg-[rgba(10,14,20,0.75)] px-2 py-1.5 font-mono text-[10px] leading-snug text-[#cfe3ff]"
        >
          {debugText}
        </div>
      )}
    </div>
  );
}
