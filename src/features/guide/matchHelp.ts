// Search only built-in help. Questions never leave the device.
const clean = (s: string) =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/帐套/g, '账套')
    .replace(/[\s，。、：；？！,.?!"“”「」]/gu, '');
const filler =
  /(?:第一次使用|第一次|请问|请教|我想要|我想|我要|如何|怎样|怎么办|怎么理解|怎么|什么意思|什么是|是什么意思|是什么|为什么|啥意思|是啥|指什么|在哪里|在哪儿|在哪|这个|帮我|应该|可以|系统里|一个|一下|看不懂|请解释|解释|不会|教我|呀|呢|吗|了|的)/gu;
export const helpPhrase = (s: string) => clean(s).replace(filler, '');
export function matchHelp(q: string, items: readonly string[]) {
  const raw = clean(q);
  if (!raw) return true;
  const text = clean(items.join('|'));
  if (text.includes(raw)) return true;
  const words = q
    .trim()
    .split(/[\s，。！、？!?]+/u)
    .map(helpPhrase)
    .filter(Boolean);
  if (!words.length) return false;
  return words.every(
    (v) =>
      text.includes(v) ||
      (v.length >= 3 &&
        items.some((t) =>
          t
            .split(/\s+/)
            .some(
              (s) =>
                clean(s).length >= Math.max(2, v.length * 0.65) &&
                v.includes(clean(s)),
            ),
        )),
  );
}
export function rankHelp<T>(
  q: string,
  list: readonly T[],
  keys: (v: T) => readonly string[],
) {
  if (!q.trim()) return [...list];
  const phrase = helpPhrase(q) || clean(q);
  return list
    .flatMap((v) => {
      const fields = keys(v);
      if (!matchHelp(q, fields)) return [];
      const name = clean(fields[0]),
        tags = fields[1]?.split(/\s+/).map(clean) ?? [];
      const score =
        name === phrase || tags.includes(phrase)
          ? 0
          : name.includes(phrase)
            ? 1
            : tags.some((t) => t.includes(phrase))
              ? 2
              : 3;
      return [{ v, score }];
    })
    .sort((a, b) => a.score - b.score)
    .map(({ v }) => v);
}
