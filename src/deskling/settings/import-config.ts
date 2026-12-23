/**
 * 宠物导入向导的纯逻辑：文件名猜角色、把角色映射拼成 pet.jsonc。
 * 不读写文件系统，方便单测。
 * @module settings/import-config
 */

export type ImportRole =
  | 'idle'
  | 'turn'
  | 'click'
  | 'drag'
  | 'move'
  | 'sleep_start'
  | 'sleep_loop'
  | 'sleep_end'
  | 'work_thinking'
  | 'work_working'
  | 'work_result'
  | 'work_waiting'
  | 'work_success'
  | 'work_error'
  | 'category'
  | 'ignore';

export interface ImportClip {
  /** 文件名（含扩展名）。 */
  file: string;
  /** 去掉扩展名的动画名。 */
  name: string;
  /** 小写扩展名。 */
  extension: string;
  role: ImportRole;
}

export const IMPORT_ROLES: { id: ImportRole; label: string }[] = [
  { id: 'idle', label: '待机' },
  { id: 'turn', label: '转身' },
  { id: 'click', label: '点击回应' },
  { id: 'drag', label: '被拖拽' },
  { id: 'move', label: '走路/移动' },
  { id: 'sleep_start', label: '睡觉-开始' },
  { id: 'sleep_loop', label: '睡觉-循环' },
  { id: 'sleep_end', label: '睡觉-起来' },
  { id: 'work_thinking', label: '工作-思考' },
  { id: 'work_working', label: '工作-忙碌' },
  { id: 'work_result', label: '工作-整理' },
  { id: 'work_waiting', label: '工作-等待' },
  { id: 'work_success', label: '工作-成功' },
  { id: 'work_error', label: '工作-出错' },
  { id: 'category', label: '其他分类动作' },
  { id: 'ignore', label: '忽略' },
];

const WORK_ROLES: ImportRole[] = [
  'work_thinking',
  'work_working',
  'work_result',
  'work_waiting',
  'work_success',
  'work_error',
];

/** 根据文件名猜一个角色；猜不到就归到“其他分类动作”。 */
export function guessRole(fileName: string): ImportRole {
  const name = fileName.replace(/\.[^.]+$/, '').toLowerCase();
  const has = (...words: string[]): boolean =>
    words.some((word) => name.includes(word));

  if (has('睡觉-开始', 'sleep-start', 'sleep_start', 'sleepstart', '入睡'))
    return 'sleep_start';
  if (has('睡觉-循环', 'sleep-loop', 'sleep_loop', 'sleeploop', '睡眠循环'))
    return 'sleep_loop';
  if (has('睡觉-起来', 'sleep-end', 'sleep_end', 'sleepend', '醒来'))
    return 'sleep_end';
  if (has('思考', 'thinking', 'think')) return 'work_thinking';
  if (has('忙碌', 'working', 'busy')) return 'work_working';
  if (has('清点', '整理', '归档', 'result')) return 'work_result';
  if (has('等待', 'waiting', 'approval')) return 'work_waiting';
  if (has('成功', '庆祝', '雀跃', 'success')) return 'work_success';
  if (has('出错', '失败', '叹气', 'error', 'fail')) return 'work_error';
  if (has('待机', 'idle', '呼吸')) return 'idle';
  if (has('点击', 'click', '回应')) return 'click';
  if (has('拖拽', 'drag', '悬空', '拎')) return 'drag';
  if (has('转身', 'turn', '张望')) return 'turn';
  if (has('走路', 'walk', 'move', '跑步', '奔跑', '螃蟹')) return 'move';
  return 'category';
}

export interface ImportConfigInput {
  id: string;
  name: string;
  description?: string;
  clips: ImportClip[];
}

/** 生成可直接写入 pet.jsonc 的 JSON 文本。 */
export function buildImportConfig(input: ImportConfigInput): string {
  const clips = input.clips.filter((clip) => clip.role !== 'ignore');
  if (clips.length === 0) throw new Error('至少保留一个动画');
  const names = (role: ImportRole): string[] =>
    clips.filter((clip) => clip.role === role).map((clip) => clip.name);
  const idle = names('idle');
  const first = clips[0]!.name;
  const fallbackIdle = idle.length > 0 ? idle : [first];
  const moves = names('move');
  const categories = names('category');
  const sleeps = {
    start: names('sleep_start')[0],
    loop: names('sleep_loop')[0],
    end: names('sleep_end')[0],
  };
  const work = WORK_ROLES.map((role) => names(role)[0] ?? fallbackIdle[0]!);
  const hasWork = WORK_ROLES.some((role) => names(role).length > 0);

  const config: Record<string, unknown> = {
    name: input.name.trim() || input.id,
    description: input.description?.trim() || '通过 Deskling 导入的宠物',
    assetPack: input.id,
    size: 460,
    outfit: 'default',
    outfits: { default: { name: '原样' } },
    position: { corner: 'bottom-right', marginX: 24, marginY: 24 },
    animations: {
      idle: fallbackIdle,
      turn: names('turn'),
      clicks: names('click'),
      drag: names('drag'),
      moves: {
        default: { minDist: 60, maxDist: 240 },
        actions: moves.map((name) => ({ name })),
      },
      categories:
        categories.length > 0
          ? [{ id: '其他', weight: 20, actions: categories }]
          : [],
      ...(sleeps.start && sleeps.loop && sleeps.end
        ? { sleep: { start: sleeps.start, loop: sleeps.loop, end: sleeps.end } }
        : {}),
      ...(hasWork ? { workStatus: work } : {}),
    },
    animationWeights: {
      idle: 10,
      turn: names('turn').length > 0 ? 5 : 0,
      move: moves.length > 0 ? 5 : 0,
    },
    menu: { actions: true },
    roam: { enabled: false, minSeconds: 90, maxSeconds: 240, speed: 110 },
    ai: {
      persona: `你是${input.name.trim() || input.id}，一只住在桌面上的小宠物。回复要短，像宠物说话。`,
    },
  };
  return JSON.stringify(config, null, 2);
}
