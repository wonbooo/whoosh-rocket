/** 引擎与 React UI 之间的 UI 接口：引擎只调用这些方法，不碰 DOM 结构。 */

export interface BubbleApi {
  show(text: string, ms?: number): void;
  hide(): void;
}

/** 接住飞行中的宠物时展示的得分明细。 */
export interface ScoreInfo {
  /** 点击点（视口坐标）。 */
  x: number;
  y: number;
  score: number;
  /** 按下瞬间的飞行速度（px/s）。 */
  speed: number;
  /** 宠物宽度（px）。 */
  size: number;
}

export interface ScoreApi {
  /** 在点击处弹一次得分信息卡与粒子；重复调用等于重开。 */
  show(info: ScoreInfo): void;
}

export interface MenuItem {
  /** 传 '-' 画一条分隔线。 */
  label: string;
  action: () => void;
  /** 右侧灰字快捷键提示，例如「D 键」。 */
  hint?: string;
  /** 有子菜单时点击/悬停展开，不再直接执行 action。可再嵌一层。 */
  children?: MenuItem[];
}

export interface MenuApi {
  open(x: number, y: number, items: MenuItem[], onClose: () => void): void;
  close(): void;
  readonly isOpen: boolean;
}
