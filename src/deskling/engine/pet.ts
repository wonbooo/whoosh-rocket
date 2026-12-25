import type { DesktopBridge, DesktopGeometry, PetState, Rect } from '../bridge';
import type { PetConfig, SleepPose } from '../config';
import type { BubbleApi, MenuApi, MenuItem, ScoreApi } from '../ui/contracts';
import type { AnimationPlayer } from './animation';
import { actionLabel, type ChainStep, nextStep, pickOne } from './chain';
import { collidePets } from './collision';
import {
  type Bounds,
  clamp,
  integrateThrow,
  Spring,
  type ThrowState,
} from './physics';
import { clickScore, SCORE_MIN_SPEED } from './score';
import {
  type GravityVector,
  requestSensorPermission,
  shakeVelocity,
  subscribeShake,
  subscribeTilt,
  tiltGravity,
  vibrate,
} from './sensors';
import { SLINGSHOT_DOUBLE_MS, slingshotVelocity } from './slingshot';
import { type WorkStatus, workStatusIndex } from './work-status';

const WINDOW_W = 580;
const WINDOW_H = 600;
const SPRING_K = 200;
const SPRING_C = 30;
const DRAG_THRESHOLD = 4;

export interface PetDeps {
  config: PetConfig;
  bridge: DesktopBridge;
  /** 窗口 label：pet / pet-2 / pet-3，跨窗口互撞用。 */
  petId: string;
  player: AnimationPlayer;
  /** React 实现的气泡视图；引擎只调 show/hide。 */
  bubble: BubbleApi;
  /** React 实现的得分信息卡；引擎只调 show。 */
  score: ScoreApi;
  /** 点击音效。 */
  clickSound: () => void;
  /** 手机/平板传感器开关。 */
  sensors?: { tiltGravity: boolean; shakeThrow: boolean; haptics: boolean };
  /** 副宠物窗口是否处于启用状态；隐藏的窗口不参与互撞/状态上报。 */
  active?: boolean;
  /** React 实现的右键菜单；引擎只调 open/close。 */
  menu: MenuApi;
  stage: HTMLElement;
  hit: HTMLElement;
  onChat: () => void;
  onTodo: () => void;
  onMutter: () => void;
  onWeather: () => void;
  onMarket: () => void;
  onSystem: () => void;
  onSettings: () => void;
  onHistory: () => void;
}

interface Point {
  x: number;
  y: number;
}

/**
 * 宠物状态机：待机 / 点击 / 拖拽 / 抛掷 / 睡觉。
 * 窗口位置 = 宠物位置；物理全部在 CSS 像素里算，跨 DPI 由 bridge 换物理像素。
 */
export class Pet {
  private readonly config: PetConfig;
  private readonly bridge: DesktopBridge;
  private readonly petId: string;
  private readonly player: AnimationPlayer;
  private disposed = false;
  private readonly bubble: BubbleApi;
  private readonly score: ScoreApi;
  private readonly clickSound: () => void;
  private readonly sensors: {
    tiltGravity: boolean;
    shakeThrow: boolean;
    haptics: boolean;
  };
  private active: boolean;
  private readonly sensorCleanups: Array<() => void> = [];
  private gravityVec: GravityVector | null = null;
  private sensorPermissionAsked = false;
  private readonly menu: MenuApi;
  private motionTimer: number | null = null;
  private motionBusy = false;
  private readonly collisionAt = new Map<string, number>();
  private readonly stage: HTMLElement;
  private readonly hit: HTMLElement;
  private readonly onChat: () => void;
  private readonly onTodo: () => void;
  private readonly onMutter: () => void;
  private readonly onWeather: () => void;
  private readonly onMarket: () => void;
  private readonly onSystem: () => void;
  private readonly onSettings: () => void;
  private readonly onHistory: () => void;

  private work = { left: 0, top: 0, right: 0, bottom: 0 };
  private winPos: Point = { x: 0, y: 0 };
  private body: Rect = { x: 0, y: 0, w: 0, h: 0 };

  private sleeping = false;
  private sleepPose: SleepPose | null = null;
  private pressing = false;
  private dragging = false;
  private throwing = false;
  private roaming = false;
  private roamTimer: number | null = null;
  private roamRaf: number | null = null;
  private roamLast = 0;
  private roamTarget = 0;
  /** 菜单打开时整个窗口接收鼠标。 */
  private overlayOpen = false;
  /** 面板（聊天/待办/天气）打开时同样整窗接收；它优先于右键菜单。 */
  private panelOpen = false;
  /** 最近一次用户交互，碎碎念只在空闲一会儿后出现。 */
  private lastInteraction = performance.now();

  private pointerId: number | null = null;
  private pressStart = { px: 0, py: 0, wx: 0, wy: 0 };
  private dragTarget: Point = { x: 0, y: 0 };
  private spring = new Spring(0, 0);
  private dragRaf: number | null = null;
  private dragLast = 0;
  private trail: { t: number; x: number; y: number }[] = [];

  private throwState: ThrowState | null = null;
  private throwRaf: number | null = null;
  private throwLast = 0;
  /** 本次按下在飞行中接到并计分了：抬手时不再走普通点击。 */
  private pressScoreFired = false;
  /** 本次按下是双击弹弓的第二下。 */
  private pressSling = false;
  /** 弹弓拉向量的起点（按下时的宠物中心，屏幕坐标）。 */
  private slingAnchor: Point = { x: 0, y: 0 };
  /** 上一次左键按下的时刻（ms）；双击判定用。 */
  private lastPressAt = 0;
  /** 当前工作状态动画；null = 没有。 */
  private workStatus: WorkStatus | null = null;
  /** 成功/出错档位的自动收起计时器。 */
  private workStatusTimer: number | null = null;

  private readonly handlePointerDown = (e: PointerEvent): void =>
    this.onPointerDown(e);
  private readonly handlePointerMove = (e: PointerEvent): void =>
    this.onPointerMove(e);
  private readonly handlePointerUp = (e: PointerEvent): void =>
    this.onPointerUp(e, false);
  private readonly handlePointerCancel = (e: PointerEvent): void =>
    this.onPointerUp(e, true);
  private readonly handleContextMenu = (e: MouseEvent): void =>
    this.onContextMenu(e);
  private readonly handleBlur = (): void => this.menu.close();

  constructor(deps: PetDeps) {
    this.config = deps.config;
    this.bridge = deps.bridge;
    this.petId = deps.petId;
    this.player = deps.player;
    this.bubble = deps.bubble;
    this.score = deps.score;
    this.clickSound = deps.clickSound;
    this.sensors = deps.sensors ?? {
      tiltGravity: false,
      shakeThrow: false,
      haptics: false,
    };
    this.active = deps.active ?? true;
    this.menu = deps.menu;
    this.stage = deps.stage;
    this.hit = deps.hit;
    this.onChat = deps.onChat;
    this.onTodo = deps.onTodo;
    this.onMutter = deps.onMutter;
    this.onWeather = deps.onWeather;
    this.onMarket = deps.onMarket;
    this.onSystem = deps.onSystem;
    this.onSettings = deps.onSettings;
    this.onHistory = deps.onHistory;

    if (this.sensors.tiltGravity) {
      this.sensorCleanups.push(
        subscribeTilt((beta, gamma) => {
          this.gravityVec = tiltGravity(
            beta,
            gamma,
            this.config.physics.gravity,
          );
        }),
      );
    }
    if (this.sensors.shakeThrow) {
      this.sensorCleanups.push(
        subscribeShake((ax, ay) => {
          if (this.sleeping || this.dragging || this.pressing) return;
          const v = shakeVelocity(ax, ay, this.config.physics.throwPower);
          this.log('shake-throw', {
            vx: Math.round(v.vx),
            vy: Math.round(v.vy),
          });
          this.startThrow(v.vx, v.vy);
        }),
      );
    }

    const facing = Math.random() < 0.5 ? 'left' : 'right';
    this.player.setMirror(facing === 'right');

    this.hit.addEventListener('pointerdown', this.handlePointerDown);
    this.hit.addEventListener('pointermove', this.handlePointerMove);
    this.hit.addEventListener('pointerup', this.handlePointerUp);
    this.hit.addEventListener('pointercancel', this.handlePointerCancel);
    this.hit.addEventListener('contextmenu', this.handleContextMenu);
    window.addEventListener('blur', this.handleBlur);
  }

  async start(): Promise<void> {
    await this.syncMetrics();
    if (this.disposed) return;
    await this.anchor();
    if (this.disposed) return;
    await this.syncRects();
    if (this.disposed) return;
    this.log('boot', {
      win: this.winPos,
      work: this.work,
      body: this.body,
      dpr: window.devicePixelRatio,
      active: this.active,
      roam: this.config.roam.enabled,
    });
    this.playIdle();
    this.scheduleRoam();
    if (this.bridge.isDesktop) {
      this.motionTimer = window.setInterval(() => void this.reportMotion(), 50);
    }
  }

  async sync(): Promise<void> {
    await this.syncMetrics();
    if (this.disposed) return;
    await this.syncRects();
  }

  /** DPI 变化：停掉在途动作，重设逻辑尺寸，再按配置角落重锚定。 */
  async onScaleChange(): Promise<void> {
    if (this.disposed) return;
    this.cancelDrag();
    this.stopThrow();
    this.log('dpi', { dpr: window.devicePixelRatio });
    await this.syncMetrics();
    if (this.disposed) return;
    await this.anchor();
    if (this.disposed) return;
    await this.syncRects();
    if (this.disposed) return;
    if (!this.sleeping) this.playIdle();
  }

  private async syncMetrics(): Promise<void> {
    await this.bridge.setViewMetrics(window.devicePixelRatio || 1);
  }

  private async anchor(): Promise<void> {
    const geo: DesktopGeometry = await this.bridge.getGeometry();
    if (this.disposed) return;
    const dpr = window.devicePixelRatio || 1;
    this.work = {
      left: geo.work_x / dpr,
      top: geo.work_y / dpr,
      right: (geo.work_x + geo.work_w) / dpr,
      bottom: (geo.work_y + geo.work_h) / dpr,
    };

    // 宠物越大，窗口也要变高，否则头顶的天气/待办浮层会被裁掉。
    const petHeight = (this.config.size * 9) / 16;
    const w = WINDOW_W;
    const h = Math.max(WINDOW_H, petHeight + 370);
    const { corner, marginX, marginY } = this.config.position;
    let x = this.work.right - w - marginX;
    let y = this.work.bottom - h - marginY;
    if (corner.includes('left')) x = this.work.left + marginX;
    if (corner.includes('top')) y = this.work.top + marginY;
    x = clamp(x, this.work.left, Math.max(this.work.left, this.work.right - w));
    y = clamp(y, this.work.top, Math.max(this.work.top, this.work.bottom - h));

    await this.bridge.setWindowSizeCss(w, h);
    await this.bridge.moveWindowCss(x, y);
    this.winPos = await this.bridge.getWindowPositionCss();
  }

  private async syncRects(): Promise<void> {
    const rects: Rect[] = [];
    if (this.overlayOpen || this.panelOpen) {
      rects.push({ x: 0, y: 0, w: window.innerWidth, h: window.innerHeight });
    } else {
      const r = this.hit.getBoundingClientRect();
      this.body = { x: r.left, y: r.top, w: r.width, h: r.height };
      rects.push({ x: r.left, y: r.top, w: r.width, h: r.height });
    }
    await this.bridge.setInteractiveRects(rects);
  }

  /** 面板开关时由 React 层调用：打开后整窗可交互，关闭后只留宠物命中区。 */
  setPanelOpen(open: boolean): void {
    if (this.disposed) return;
    if (this.panelOpen === open) return;
    this.panelOpen = open;
    if (open) this.stopRoam();
    if (!open) this.lastInteraction = performance.now();
    void this.syncRects();
  }

  /** 睡了吗（说梦话/睡眠反应只用这个，不暴露内部状态）。 */
  isSleeping(): boolean {
    return this.sleeping;
  }

  /** 说梦话：睡觉且没有面板/菜单时才允许。 */
  canDream(): boolean {
    return this.sleeping && !this.overlayOpen && !this.panelOpen;
  }

  /** 能不能主动说话（菜单「碎碎念」用；睡觉时不打扰）。 */
  canSpeak(): boolean {
    return !this.sleeping;
  }

  /** 空闲碎碎念：不在拖拽/抛掷/睡觉、菜单或面板没开，且 15 秒没交互。 */
  canMutter(): boolean {
    if (
      this.sleeping ||
      this.dragging ||
      this.throwing ||
      this.roaming ||
      this.overlayOpen ||
      this.panelOpen
    ) {
      return false;
    }
    return performance.now() - this.lastInteraction > 15_000;
  }

  /** 对话或菜单点播一个动作；名字必须在配置的某个池子里，睡觉时忽略。 */
  playAction(name: string): void {
    if (this.disposed || this.sleeping || !this.knownAction(name)) return;
    this.clearWorkStatus();
    this.stopRoam();
    this.player.play(name, { once: true, onEnded: () => this.playIdle() });
    this.log('chat-anim', { name });
  }

  /** 对外接口：按角度（0=右，逆时针）与力度抛出。 */
  applyThrowCommand(angleDeg: number, power: number): void {
    if (this.disposed) return;
    if (this.sleeping) this.wake();
    this.stopRoam();
    const speed = 1200 * Math.max(0, power);
    const rad = (angleDeg * Math.PI) / 180;
    this.startThrow(Math.cos(rad) * speed, -Math.sin(rad) * speed);
    this.log('api-throw', { angle: angleDeg, power });
  }

  /** 对外接口：把宠物中心移到工作区归一化坐标 (rx, ry)。 */
  moveToNormalized(rx: number, ry: number): void {
    if (this.disposed) return;
    this.cancelDrag();
    this.stopThrow();
    this.stopRoam();
    const body = this.body;
    const bounds = this.bounds();
    const cx =
      this.work.left + clamp(rx, 0, 1) * (this.work.right - this.work.left);
    const cy =
      this.work.top + clamp(ry, 0, 1) * (this.work.bottom - this.work.top);
    const x = clamp(cx - (body.x + body.w / 2), bounds.minX, bounds.maxX);
    const y = clamp(cy - (body.y + body.h / 2), bounds.minY, bounds.maxY);
    this.winPos = { x, y };
    void this.bridge.moveWindowCss(x, y);
    this.log('api-position', { rx, ry, x, y });
  }

  /** 对外接口：睡觉。 */
  sleepExternal(): void {
    if (this.disposed) return;
    this.sleep();
  }

  /** 对外接口：醒来。 */
  wakeExternal(): void {
    if (this.disposed) return;
    this.wake();
  }

  /** 设置副宠物窗口是否启用；隐藏窗口不再上报状态或参与互撞。 */
  setActive(active: boolean): void {
    if (this.disposed) return;
    if (this.active !== active) this.log('pet-active', { active });
    this.active = active;
    if (!active) this.motionBusy = false;
  }

  /**
   * 切到某个工作状态动画；由聊天流式/工具调用驱动。
   * 非终态循环播放，成功/出错播一次并 3 秒后回待机；睡觉、拖拽、飞行时忽略。
   */
  setWorkStatus(status: WorkStatus | null): void {
    if (this.disposed) return;
    if (status === null) {
      this.clearWorkStatus(true);
      return;
    }
    if (this.sleeping || this.dragging || this.throwing) return;
    const name = this.config.animations.workStatus[workStatusIndex(status)];
    if (!name) return;
    if (this.workStatus !== status) this.log('work-status', { status, name });
    this.clearWorkStatusTimer();
    this.workStatus = status;
    this.stopRoam();
    this.playWorkAnim(status, name);
    if (status === 'success' || status === 'error') {
      this.workStatusTimer = window.setTimeout(() => {
        this.workStatusTimer = null;
        if (this.workStatus !== status) return;
        this.workStatus = null;
        this.playIdle();
      }, 3000);
    }
  }

  /** 播一段工作状态动画；非终态播完自动接下一遍。 */
  private playWorkAnim(status: WorkStatus, name: string): void {
    this.player.play(name, {
      once: true,
      onEnded: () => {
        if (this.workStatus !== status) return;
        if (status === 'success' || status === 'error') {
          this.workStatus = null;
          this.playIdle();
          return;
        }
        this.playWorkAnim(status, name);
      },
    });
  }

  private clearWorkStatus(resume = false): void {
    const had = this.workStatus !== null;
    this.workStatus = null;
    this.clearWorkStatusTimer();
    if (resume && had) this.playIdle();
  }

  private clearWorkStatusTimer(): void {
    if (this.workStatusTimer !== null) {
      window.clearTimeout(this.workStatusTimer);
      this.workStatusTimer = null;
    }
  }

  private knownAction(name: string): boolean {
    const animations = this.config.animations;
    return (
      animations.clicks.includes(name) ||
      animations.turn.includes(name) ||
      animations.moves.actions.some((action) => action.name === name) ||
      animations.categories.some((category) => category.actions.includes(name))
    );
  }

  dispose(): void {
    this.disposed = true;
    this.cancelDrag();
    this.stopThrow();
    this.stopRoam();
    this.clearWorkStatusTimer();
    for (const cleanup of this.sensorCleanups) cleanup();
    this.sensorCleanups.length = 0;
    if (this.roamTimer !== null) {
      window.clearTimeout(this.roamTimer);
      this.roamTimer = null;
    }
    this.hit.removeEventListener('pointerdown', this.handlePointerDown);
    this.hit.removeEventListener('pointermove', this.handlePointerMove);
    this.hit.removeEventListener('pointerup', this.handlePointerUp);
    this.hit.removeEventListener('pointercancel', this.handlePointerCancel);
    this.hit.removeEventListener('contextmenu', this.handleContextMenu);
    window.removeEventListener('blur', this.handleBlur);
    if (this.motionTimer !== null) {
      window.clearInterval(this.motionTimer);
      this.motionTimer = null;
    }
  }

  /** 每 50ms 上报一次自己的屏幕包围盒与速度，并检查与其它宠物的互撞。 */
  private async reportMotion(): Promise<void> {
    if (this.disposed || !this.active || this.motionBusy) return;
    // 被 sync_pet_windows 隐藏的副宠物窗口不参与互撞/状态。
    if (document.visibilityState !== 'visible') return;
    const body = this.body;
    if (body.w <= 0 || body.h <= 0) return;
    this.motionBusy = true;
    const state: PetState = {
      id: this.petId,
      x: this.winPos.x + body.x,
      y: this.winPos.y + body.y,
      w: body.w,
      h: body.h,
      vx: this.throwing && this.throwState ? this.throwState.vx : 0,
      vy: this.throwing && this.throwState ? this.throwState.vy : 0,
      anim: this.player.current,
      sleeping: this.sleeping,
    };
    try {
      await this.bridge.reportPetState(state);
      if (this.disposed) return;
      const others = await this.bridge.getPetStates();
      if (this.disposed) return;
      this.resolveCollisions(state, others);
    } catch {
      /* 宿主不可用/窗口正在关闭：忽略这一拍 */
    } finally {
      this.motionBusy = false;
    }
  }

  /** 与其它宠物做 AABB 互撞：施加冲量并推开窗口。 */
  private resolveCollisions(self: PetState, others: PetState[]): void {
    if (this.sleeping || this.dragging || this.pressing) return;
    const now = performance.now();
    for (const other of others) {
      if (other.id === self.id || other.sleeping) continue;
      const last = this.collisionAt.get(other.id) ?? 0;
      if (now - last < 150) continue;
      const hit = collidePets(self, other, this.config.physics.restitution);
      if (!hit) continue;
      this.collisionAt.set(other.id, now);
      if (Math.abs(hit.dvx) > 0.5 || Math.abs(hit.dvy) > 0.5) {
        if (this.throwing && this.throwState) {
          this.throwState.vx += hit.dvx;
          this.throwState.vy += hit.dvy;
        } else {
          this.startThrow(hit.dvx, hit.dvy);
        }
        this.log('pet-collision', {
          other: other.id,
          impact: Math.round(hit.impactSpeed),
          vx: Math.round(hit.dvx),
          vy: Math.round(hit.dvy),
        });
        if (this.sensors.haptics) vibrate(40);
      }
      const b = this.bounds();
      const nx = clamp(this.winPos.x + hit.pushX, b.minX, b.maxX);
      const ny = clamp(this.winPos.y + hit.pushY, b.minY, b.maxY);
      if (nx !== this.winPos.x || ny !== this.winPos.y) {
        this.winPos = { x: nx, y: ny };
        if (this.throwState) {
          this.throwState.x = nx;
          this.throwState.y = ny;
        }
        void this.bridge.moveWindowCss(nx, ny);
      }
    }
  }

  private bounds(): Bounds {
    const b = this.body;
    return {
      minX: this.work.left - b.x,
      maxX: this.work.right - (b.x + b.w),
      minY: this.work.top - b.y,
      maxY: this.work.bottom - (b.y + b.h),
    };
  }

  private pickIdle(): string {
    return pickOne(this.config.animations.idle, this.player.current);
  }

  /** 回到自播：点按、拖拽、睡觉结束后都从这里重新抽一条。 */
  private playIdle(): void {
    this.playNext();
  }

  /** 一条自播结束：按权重抽下一条。转向播完翻面，移动则边播边走。 */
  private playNext(): void {
    if (this.disposed) return;
    if (this.sleeping || this.dragging || this.throwing || this.roaming) return;
    if (this.workStatus !== null) return;
    const step = nextStep(
      this.config.animations,
      this.config.animationWeights,
      this.player.facing,
      this.player.current,
    );
    if (step.kind === 'move') {
      if (this.walk(step)) return;
      this.playNamed(pickOne(this.config.animations.idle, this.player.current));
      return;
    }
    this.playNamed(step.name, step.kind === 'turn');
  }

  private playNamed(name: string, turn = false): void {
    if (!name) return;
    this.log('anim', { name });
    this.player.play(name, {
      once: true,
      onEnded: () => {
        if (turn) this.player.setMirror(this.player.facing === 'left');
        this.playNext();
      },
    });
  }

  /** 按这一步的距离走；走不动就返回 false，让调用方退回原地动作。 */
  private walk(step: Extract<ChainStep, { kind: 'move' }>): boolean {
    const bounds = this.bounds();
    if (bounds.maxX <= bounds.minX + 40) return false;
    const scale = this.config.size / 462;
    const min = step.minDist * scale;
    const max = Math.max(min, step.maxDist * scale);
    const direction = Math.random() < 0.5 ? -1 : 1;
    const distance = min + Math.random() * (max - min);
    let target = clamp(
      this.winPos.x + direction * distance,
      bounds.minX,
      bounds.maxX,
    );
    if (Math.abs(target - this.winPos.x) < 20) {
      target = clamp(
        this.winPos.x - direction * distance,
        bounds.minX,
        bounds.maxX,
      );
    }
    if (Math.abs(target - this.winPos.x) < 20) return false;
    this.roaming = true;
    this.roamTarget = target;
    this.roamLast = performance.now();
    this.player.setMirror(target > this.winPos.x);
    this.player.play(step.name, { once: false });
    this.log('roam-start', {
      name: step.name,
      from: this.winPos.x,
      to: target,
    });
    this.roamRaf = requestAnimationFrame((t) => this.roamTick(t));
    return true;
  }

  // ---------- 漫游：空闲一段时间后在当前工作区里走两步 ----------

  private scheduleRoam(): void {
    if (this.disposed) return;
    if (this.roamTimer !== null) {
      window.clearTimeout(this.roamTimer);
      this.roamTimer = null;
    }
    const roam = this.config.roam;
    this.log('roam-schedule', {
      enabled: roam.enabled,
      min: roam.minSeconds,
      max: roam.maxSeconds,
    });
    if (!roam.enabled) return;
    const min = Math.max(10, roam.minSeconds) * 1000;
    const max = Math.max(min, roam.maxSeconds * 1000);
    this.roamTimer = window.setTimeout(
      () => {
        this.roamTimer = null;
        this.beginRoam();
        this.scheduleRoam();
      },
      min + Math.random() * (max - min),
    );
  }

  /** 菜单「走两步」也可以直接调；条件不满足就安静地不动。 */
  private beginRoam(force = false): void {
    if (
      this.disposed ||
      this.sleeping ||
      this.dragging ||
      this.throwing ||
      this.roaming ||
      this.overlayOpen ||
      this.panelOpen
    ) {
      return;
    }
    if (!force && performance.now() - this.lastInteraction < 20_000) return;
    const bounds = this.bounds();
    if (bounds.maxX <= bounds.minX + 40) return;
    const direction = Math.random() < 0.5 ? -1 : 1;
    const distance = 90 + Math.random() * 220;
    let target = clamp(
      this.winPos.x + direction * distance,
      bounds.minX,
      bounds.maxX,
    );
    if (Math.abs(target - this.winPos.x) < 30) {
      target = clamp(
        this.winPos.x - direction * distance,
        bounds.minX,
        bounds.maxX,
      );
    }
    if (Math.abs(target - this.winPos.x) < 20) return;
    this.lastInteraction = performance.now();
    this.roaming = true;
    this.roamTarget = target;
    this.roamLast = performance.now();
    this.player.setMirror(target > this.winPos.x);
    const walking = this.config.animations.moves.actions;
    const name =
      walking.length > 0
        ? pickOne(walking.map((action) => action.name))
        : this.pickIdle();
    if (name) this.player.play(name, { once: false });
    this.log('roam-start', { force, from: this.winPos.x, to: target });
    this.roamRaf = requestAnimationFrame((t) => this.roamTick(t));
  }

  private roamTick(now: number): void {
    if (this.disposed || !this.roaming) return;
    const dt = Math.min(0.05, Math.max(0.001, (now - this.roamLast) / 1000));
    this.roamLast = now;
    const dx = this.roamTarget - this.winPos.x;
    const speed = this.config.roam.speed;
    if (Math.abs(dx) <= speed * dt + 0.5) {
      this.winPos = { x: this.roamTarget, y: this.winPos.y };
      void this.bridge.moveWindowCss(this.winPos.x, this.winPos.y);
      this.roaming = false;
      this.roamRaf = null;
      this.playIdle();
      this.log('roam-end', { x: this.winPos.x });
      return;
    }
    const step = Math.sign(dx) * speed * dt;
    this.winPos = { x: this.winPos.x + step, y: this.winPos.y };
    void this.bridge.moveWindowCss(this.winPos.x, this.winPos.y);
    this.roamRaf = requestAnimationFrame((t) => this.roamTick(t));
  }

  private stopRoam(): void {
    if (this.roamRaf !== null) {
      cancelAnimationFrame(this.roamRaf);
      this.roamRaf = null;
    }
    if (this.roaming) {
      this.roaming = false;
      this.playIdle();
    }
  }

  private onPointerDown(e: PointerEvent): void {
    this.lastInteraction = performance.now();
    this.pressScoreFired = false;
    this.stopRoam();
    if (e.button !== 0) return;
    if (this.sleeping) {
      this.wake();
      return;
    }
    if (
      !this.sensorPermissionAsked &&
      (this.sensors.tiltGravity || this.sensors.shakeThrow)
    ) {
      this.sensorPermissionAsked = true;
      // iOS 需要用户手势里请求一次；其他平台直接 resolve。
      void requestSensorPermission();
    }
    e.preventDefault();
    // 双击第二下进入弹弓：拉距决定力度，方向与拉向相反。
    const pressNow = performance.now();
    const sling = pressNow - this.lastPressAt < SLINGSHOT_DOUBLE_MS;
    this.lastPressAt = sling ? 0 : pressNow; // 命中后清零，免得连点三下弹两次。
    this.pressSling = sling;
    this.slingAnchor = this.centerScreen();
    // 接住飞行中的宠物：按下瞬间取飞行速度，够快就计分；必须在 stopThrow 之前。
    this.pressScoreFired = this.noteGrab(e);
    this.stopThrow();
    this.pressing = true;
    this.pointerId = e.pointerId;
    try {
      this.hit.setPointerCapture(e.pointerId);
    } catch {
      /* 某些环境不支持捕获 */
    }
    this.pressStart = {
      px: e.screenX,
      py: e.screenY,
      wx: this.winPos.x,
      wy: this.winPos.y,
    };
    this.dragTarget = { x: this.winPos.x, y: this.winPos.y };
    this.trail = [{ t: performance.now(), x: e.screenX, y: e.screenY }];
    this.log('press', { pointer: [e.screenX, e.screenY], win: this.winPos });
  }

  /**
   * 接住飞行中的宠物：按下瞬间取飞行速度，够快就计分并弹信息卡。
   *
   * @param e - 按下事件；点击点用作信息卡与粒子的锚点。
   * @returns 本次是否计分；计分的那次抬手不再播普通点击动画与台词。
   */
  private noteGrab(e: PointerEvent): boolean {
    const state = this.throwState;
    const speed =
      this.throwing && state !== null ? Math.hypot(state.vx, state.vy) : 0;
    this.log('grab', { speed: Math.round(speed) });
    if (speed < SCORE_MIN_SPEED) return false;
    const size = this.config.size;
    const score = clickScore(speed, size);
    this.score.show({ x: e.clientX, y: e.clientY, score, speed, size });
    this.log('click-score', { speed: Math.round(speed), size, score });
    return true;
  }

  /** 当前宠物中心的屏幕坐标（CSS px）。 */
  private centerScreen(): Point {
    return {
      x: this.winPos.x + this.body.x + this.body.w / 2,
      y: this.winPos.y + this.body.y + this.body.h / 2,
    };
  }

  private onPointerMove(e: PointerEvent): void {
    if (!this.pressing) return;
    const moved = Math.hypot(
      e.screenX - this.pressStart.px,
      e.screenY - this.pressStart.py,
    );
    if (!this.dragging && moved > DRAG_THRESHOLD) this.beginDrag();
    if (!this.dragging) return;

    this.dragTarget = {
      x: this.pressStart.wx + (e.screenX - this.pressStart.px),
      y: this.pressStart.wy + (e.screenY - this.pressStart.py),
    };
    const now = performance.now();
    this.trail.push({ t: now, x: e.screenX, y: e.screenY });
    while (this.trail.length > 1 && now - this.trail[0]!.t > 200)
      this.trail.shift();
  }

  private beginDrag(): void {
    this.lastInteraction = performance.now();
    this.clearWorkStatus();
    this.dragging = true;
    this.hit.classList.add('dragging');
    this.spring = new Spring(this.winPos.x, this.winPos.y);
    this.dragLast = performance.now();
    const pool = this.config.animations.drag;
    if (pool.length > 0) {
      this.player.play(pool[Math.floor(Math.random() * pool.length)]!, {
        once: false,
      });
    }
    this.log('drag-start', { win: this.winPos });
    this.dragRaf = requestAnimationFrame((t) => this.dragTick(t));
  }

  private dragTick(now: number): void {
    if (this.disposed || !this.dragging) return;
    const dt = Math.min(0.05, Math.max(0.001, (now - this.dragLast) / 1000));
    this.dragLast = now;
    this.spring.step(
      this.dragTarget.x,
      this.dragTarget.y,
      dt,
      SPRING_K,
      SPRING_C,
    );
    const b = this.bounds();
    this.spring.x = clamp(this.spring.x, b.minX, b.maxX);
    this.spring.y = clamp(this.spring.y, b.minY, b.maxY);
    this.winPos = { x: this.spring.x, y: this.spring.y };
    void this.bridge.moveWindowCss(this.winPos.x, this.winPos.y);
    this.dragRaf = requestAnimationFrame((t) => this.dragTick(t));
  }

  private onPointerUp(_e: PointerEvent, cancelled: boolean): void {
    if (!this.pressing) return;
    this.pressing = false;
    const scored = this.pressScoreFired;
    this.pressScoreFired = false;
    const sling = this.pressSling;
    this.pressSling = false;
    if (this.pointerId !== null) {
      try {
        this.hit.releasePointerCapture(this.pointerId);
      } catch {
        /* 已释放 */
      }
      this.pointerId = null;
    }

    if (this.dragging) {
      this.dragging = false;
      this.hit.classList.remove('dragging');
      if (this.dragRaf !== null) {
        cancelAnimationFrame(this.dragRaf);
        this.dragRaf = null;
      }
      if (cancelled) {
        this.playIdle();
        return;
      }
      if (sling) {
        const center = this.centerScreen();
        const result = slingshotVelocity(
          center.x - this.slingAnchor.x,
          center.y - this.slingAnchor.y,
          this.config.size,
        );
        this.log('sling', {
          dist: Math.round(result.dist),
          power: Number(result.power.toFixed(2)),
          vx: Math.round(result.vx),
          vy: Math.round(result.vy),
        });
        if (result.power > 0 && (result.vx !== 0 || result.vy !== 0)) {
          this.startThrow(result.vx, result.vy);
        } else {
          this.playIdle();
        }
        return;
      }
      const v = this.velocity();
      const speed = Math.hypot(v.x, v.y);
      this.log('drag-end', { speed });
      if (speed > this.config.physics.deadZoneSpeed) this.startThrow(v.x, v.y);
      else this.playIdle();
      return;
    }

    // 计分的那次按下只算「接住」：不播点击动画与台词，但要把飞行的动画循环恢复成随机链。
    if (scored) {
      this.playIdle();
      return;
    }
    if (!cancelled) this.tap();
  }

  private tap(): void {
    if (this.sleeping) {
      this.wake();
      return;
    }
    this.clearWorkStatus();
    this.clickSound();
    const pool = this.config.animations.clicks;
    if (pool.length > 0) {
      const name = pool[Math.floor(Math.random() * pool.length)]!;
      this.player.play(name, { once: true, onEnded: () => this.playIdle() });
      this.log('click-anim', { name });
    }
    const lines = this.config.lines.click;
    if (lines.length > 0) {
      this.bubble.show(lines[Math.floor(Math.random() * lines.length)]!, 2800);
    }
    this.log('tap', {});
  }

  private velocity(): Point {
    const now = performance.now();
    const recent = this.trail.filter((s) => now - s.t <= 150);
    const use = recent.length >= 2 ? recent : this.trail;
    const a = use[0];
    const b = use[use.length - 1];
    if (!a || !b || b.t <= a.t) return { x: 0, y: 0 };
    const dt = (b.t - a.t) / 1000;
    return { x: (b.x - a.x) / dt, y: (b.y - a.y) / dt };
  }

  private startThrow(vx: number, vy: number): void {
    this.clearWorkStatus();
    const p = this.config.physics;
    let tx = vx * p.throwPower;
    let ty = vy * p.throwPower;
    const speed = Math.hypot(tx, ty);
    if (speed > p.maxThrowSpeed) {
      const k = p.maxThrowSpeed / speed;
      tx *= k;
      ty *= k;
    }
    this.throwing = true;
    this.throwState = { x: this.winPos.x, y: this.winPos.y, vx: tx, vy: ty };
    this.throwLast = performance.now();
    this.log('throw', { vx: tx, vy: ty });
    this.throwRaf = requestAnimationFrame((t) => this.throwTick(t));
  }

  private throwTick(now: number): void {
    if (this.disposed || !this.throwing || !this.throwState) return;
    const dt = Math.min(0.05, Math.max(0.001, (now - this.throwLast) / 1000));
    this.throwLast = now;
    const step = integrateThrow(
      this.throwState,
      this.config.physics,
      this.bounds(),
      dt,
      this.gravityVec ?? undefined,
    );
    this.winPos = { x: this.throwState.x, y: this.throwState.y };
    void this.bridge.moveWindowCss(this.winPos.x, this.winPos.y);
    if (step.impactSpeed > 300) {
      this.squash();
      if (this.sensors.haptics) vibrate(30);
    }

    if (step.atRest) {
      this.throwing = false;
      this.throwRaf = null;
      this.squash();
      this.log('land', { win: this.winPos });
      this.playIdle();
      return;
    }
    this.throwRaf = requestAnimationFrame((t) => this.throwTick(t));
  }

  private stopThrow(): void {
    if (this.throwRaf !== null) {
      cancelAnimationFrame(this.throwRaf);
      this.throwRaf = null;
    }
    this.throwing = false;
    this.throwState = null;
  }

  private cancelDrag(): void {
    this.pressing = false;
    this.dragging = false;
    this.hit.classList.remove('dragging');
    if (this.dragRaf !== null) {
      cancelAnimationFrame(this.dragRaf);
      this.dragRaf = null;
    }
    if (this.pointerId !== null) {
      try {
        this.hit.releasePointerCapture(this.pointerId);
      } catch {
        /* 已释放 */
      }
      this.pointerId = null;
    }
  }

  private squash(): void {
    const el = this.stage;
    el.classList.remove('squash');
    void el.offsetWidth;
    el.classList.add('squash');
    const done = (): void => {
      el.classList.remove('squash');
      el.removeEventListener('animationend', done);
    };
    el.addEventListener('animationend', done);
  }

  private onContextMenu(e: MouseEvent): void {
    e.preventDefault();
    e.stopPropagation();
    this.lastInteraction = performance.now();
    this.stopRoam();
    if (this.dragging || this.pressing || this.panelOpen) return;
    this.stopThrow();

    const labels = this.config.animations.labels;
    const actionChildren: MenuItem[] = [
      ...this.config.animations.clicks.map((name) => ({
        label: actionLabel(labels, name),
        action: () => this.playAction(name),
      })),
      ...this.config.animations.turn.map((name) => ({
        label: actionLabel(labels, name),
        action: () => this.playAction(name),
      })),
      ...this.config.animations.moves.actions.map((action) => ({
        label: actionLabel(labels, action.name),
        action: () => this.playAction(action.name),
      })),
      {
        label: '待机',
        action: () => (this.sleeping ? this.wake() : this.playIdle()),
      },
    ];
    for (const category of this.config.animations.categories) {
      actionChildren.push({
        label: category.id,
        action: () => {},
        children: category.actions.map((name) => ({
          label: actionLabel(labels, name),
          action: () => this.playAction(name),
        })),
      });
    }

    // 睡觉是功能入口，不属于「动作」预览：关闭动作菜单时仍要能点。
    const sleepItems: MenuItem[] = [];
    const poses = this.config.animations.sleep?.poses;
    if (poses && poses.length > 0) {
      sleepItems.push({
        label: '睡姿',
        action: () => {},
        children: poses.map((pose, index) => ({
          label: pose.name ?? `睡姿 ${index + 1}`,
          action: () => (this.sleeping ? this.wake() : this.sleep(index)),
        })),
      });
    } else if (this.config.animations.sleep) {
      sleepItems.push({
        label: this.sleeping ? '起来' : '睡觉',
        action: () => (this.sleeping ? this.wake() : this.sleep()),
      });
    }

    const showActions = this.config.menu.actions;
    if (showActions) actionChildren.push(...sleepItems);
    const items: MenuItem[] = [
      { label: '查询天气', action: () => this.onWeather() },
      { label: '看行情', action: () => this.onMarket() },
      { label: '系统资源', action: () => this.onSystem() },
      { label: '待办事项', action: () => this.onTodo(), hint: 'D 键' },
      { label: '碎碎念', action: () => this.onMutter() },
      { label: '对话', action: () => this.onChat(), hint: 'T 键' },
      { label: '聊天记录', action: () => this.onHistory() },
      { label: '设置', action: () => this.onSettings() },
      ...(showActions
        ? [{ label: '动作', action: () => {}, children: actionChildren }]
        : []),
      ...(showActions ? [] : sleepItems),
      { label: '-', action: () => {} },
      { label: '重载', action: () => location.reload() },
      { label: '隐藏当前宠物', action: () => void this.bridge.hide() },
      { label: '隐藏所有助手窗口', action: () => void this.bridge.quit() },
    ];

    this.overlayOpen = true;
    void this.syncRects();
    this.menu.open(e.clientX, e.clientY, items, () => {
      this.overlayOpen = false;
      void this.syncRects();
    });
    this.log('menu-open', { x: e.clientX, y: e.clientY });
  }

  private sleep(poseIndex?: number): void {
    const sleep = this.config.animations.sleep;
    if (!sleep || this.sleeping) return;
    this.lastInteraction = performance.now();
    this.clearWorkStatus();
    this.stopRoam();
    this.cancelDrag();
    this.stopThrow();
    this.sleeping = true;
    const poses = sleep.poses && sleep.poses.length > 0 ? sleep.poses : [sleep];
    const pose =
      poseIndex !== undefined && poses[poseIndex]
        ? poses[poseIndex]!
        : (poses[Math.floor(Math.random() * poses.length)] ?? sleep);
    this.sleepPose = pose;
    if (pose.mirror) this.player.setMirror(true);
    this.player.play(pose.start, {
      once: true,
      onEnded: () => {
        if (this.sleeping) this.player.play(pose.loop, { once: false });
      },
    });
    this.bubble.show(this.config.lines.sleep, 3500);
    this.log('sleep', {
      pose: pose.name ?? 'default',
      mirror: Boolean(pose.mirror),
    });
  }

  private wake(): void {
    if (!this.sleeping) return;
    this.lastInteraction = performance.now();
    const sleep = this.config.animations.sleep;
    const pose = this.sleepPose ?? sleep;
    this.sleeping = false;
    this.sleepPose = null;
    if (pose) {
      this.player.play(pose.end, {
        once: true,
        onEnded: () => this.playIdle(),
      });
    } else {
      this.playIdle();
    }
    this.bubble.show(this.config.lines.wake, 3000);
    this.log('wake', {});
  }

  private log(tag: string, data: Record<string, unknown>): void {
    if (this.disposed) return;
    const line = JSON.stringify({
      tag,
      t: Date.now(),
      dpr: window.devicePixelRatio,
      pet: this.petId,
      ...data,
    });
    void this.bridge.log(line);
  }
}
