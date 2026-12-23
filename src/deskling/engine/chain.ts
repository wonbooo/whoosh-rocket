import type {
  ActionCategory,
  AnimationsConfig,
  AnimationWeights,
  MoveSpec,
} from '../config';

export type RollKind = 'idle' | 'turn' | 'move' | 'action';

/** 等概率抽一个，尽量避开刚播完的那个；池里只剩它时才重复。 */
export function pickOne<T>(pool: readonly T[], exclude?: T): T {
  const rest =
    exclude === undefined ? pool : pool.filter((item) => item !== exclude);
  const source = rest.length > 0 ? rest : pool;
  return source[Math.floor(Math.random() * source.length)] as T;
}

/**
 * 动作显示名：优先用配置里的 labels，没有就用原始动画名。
 *
 * @param labels - animations.labels。
 * @param name - 动画名。
 */
export function actionLabel(
  labels: Record<string, string> | undefined,
  name: string,
): string {
  const label = labels?.[name];
  return label?.trim() ? label : name;
}

/** 按权重选一个分类；朝右时跳过带文字的分类，没有可用的就返回 null。 */
export function pickCategory(
  categories: readonly ActionCategory[],
  facing: 'left' | 'right',
): ActionCategory | null {
  const usable = categories.filter(
    (category) => category.actions.length > 0 && category.weight > 0,
  );
  const filtered = usable.filter(
    (category) => !(category.noMirror && facing === 'right'),
  );
  const eligible = filtered.length > 0 ? filtered : usable;
  const total = eligible.reduce((sum, category) => sum + category.weight, 0);
  if (total <= 0) return null;
  let cursor = Math.random() * total;
  for (const category of eligible) {
    cursor -= category.weight;
    if (cursor <= 0) return category;
  }
  return eligible[eligible.length - 1] ?? null;
}

/**
 * 掷下一条自播该是哪一档。
 * idle / turn / move 按权重占前段，剩下的概率归分类动作。
 */
export function rollKind(roll: number, weights: AnimationWeights): RollKind {
  const idleEnd = weights.idle / 100;
  const turnEnd = (weights.idle + weights.turn) / 100;
  const moveEnd = (weights.idle + weights.turn + weights.move) / 100;
  if (roll < idleEnd) return 'idle';
  if (roll < turnEnd) return 'turn';
  if (roll < moveEnd) return 'move';
  return 'action';
}

export type ChainStep =
  | { kind: 'idle' | 'turn' | 'action'; name: string }
  | { kind: 'move'; name: string; minDist: number; maxDist: number };

/** 决定下一条自播：名字和档位。走多远由调用方按宠物尺寸缩放。 */
export function nextStep(
  animations: AnimationsConfig,
  weights: AnimationWeights,
  facing: 'left' | 'right',
  current: string,
  roll = Math.random(),
): ChainStep {
  const kind = rollKind(roll, weights);
  if (kind === 'turn' && animations.turn.length > 0) {
    return { kind: 'turn', name: pickOne(animations.turn, current) };
  }
  if (kind === 'move' && animations.moves.actions.length > 0) {
    return moveStep(animations, current);
  }
  if (kind === 'action') {
    const category = pickCategory(animations.categories, facing);
    if (category)
      return { kind: 'action', name: pickOne(category.actions, current) };
  }
  return { kind: 'idle', name: pickOne(animations.idle, current) };
}

function moveStep(animations: AnimationsConfig, current: string): ChainStep {
  const names = animations.moves.actions.map((action) => action.name);
  const name = pickOne(names, current);
  const spec = animations.moves.actions.find(
    (action) => action.name === name,
  ) as MoveSpec;
  const base = animations.moves.default;
  return {
    kind: 'move',
    name,
    minDist: spec.minDist ?? base.minDist,
    maxDist: spec.maxDist ?? base.maxDist,
  };
}
