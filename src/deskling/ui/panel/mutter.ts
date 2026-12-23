import type { EnvironmentFacts, Todo } from '../../types';

/**
 * 碎碎念选句：50% 配置台词、35% 结合待办/环境、15% 按时间段。
 * 尽量不和上一句重复。
 */
export function pickMutterLine({
  lines,
  todos,
  environment,
  marketLine = '',
  now,
  last,
}: {
  lines: string[];
  todos: Todo[];
  environment: EnvironmentFacts | null;
  marketLine?: string;
  now: Date;
  last: string | null;
}): string {
  const pending = todos.filter((todo) => !todo.done);
  const contextual: string[] = [];
  if (pending.length > 0) {
    const sample = pending[Math.floor(Math.random() * pending.length)]!;
    contextual.push(
      `还有 ${pending.length} 件待办没做完哦。`,
      `别忘了「${sample.text}」。`,
      `「${sample.text}」做完了吗？`,
    );
  }
  const weather = environment?.weather;
  if (weather) {
    const city = weather.city || environment?.city;
    contextual.push(
      `${city ? city + '现在' : '外面'}${Math.round(weather.temperatureC)}°C，${weather.summary}。`,
    );
  }
  if (marketLine) {
    const short = marketLine.split('；').slice(0, 2).join('，');
    contextual.push(`自选里 ${short}。`);
  }

  const hour = now.getHours();
  const timeLines =
    hour < 6
      ? ['这个点还没睡呀……', '夜深了，早点休息。']
      : hour < 11
        ? ['早上好呀。', '新的一天，慢慢来。']
        : hour < 14
          ? ['该吃饭啦。', '中午了，别饿着。']
          : hour < 18
            ? ['下午好困……', '喝口水，伸个懒腰吧。']
            : hour < 23
              ? ['晚上好。', '今天也辛苦啦。']
              : ['快十二点了，早点睡吧。', '熬夜会变熊猫眼的。'];

  const roll = Math.random();
  const pool =
    roll < 0.5 && lines.length > 0
      ? lines
      : roll < 0.85 && contextual.length > 0
        ? contextual
        : timeLines;
  const usable = pool.filter((line) => line !== last);
  const source = usable.length > 0 ? usable : pool;
  return source[Math.floor(Math.random() * source.length)] ?? '';
}
