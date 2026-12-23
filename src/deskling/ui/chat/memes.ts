export type MemeInfo = {
  name: string;
  file: string;
  desc: string;
};

let cache: Promise<MemeInfo[]> | null = null;

/** 内置表情包清单（public/memes/memes.json）。失败时返回空池，不影响聊天。 */
export function loadMemes(): Promise<MemeInfo[]> {
  if (cache) return cache;
  cache = fetch('/memes/memes.json', { cache: 'no-store' })
    .then(async (response) => {
      if (!response.ok) return [];
      const value = (await response.json()) as { memes?: unknown };
      if (!Array.isArray(value.memes)) return [];
      return value.memes
        .filter(
          (item): item is Record<string, unknown> =>
            Boolean(item) && typeof item === 'object',
        )
        .map((item) => ({
          name: typeof item.name === 'string' ? item.name.trim() : '',
          file: typeof item.file === 'string' ? item.file.trim() : '',
          desc: typeof item.desc === 'string' ? item.desc.trim() : '',
        }))
        .filter((item) => item.name && item.file && item.desc);
    })
    .catch(() => []);
  return cache;
}

export function memeUrl(file: string): string {
  return `/memes/${encodeURIComponent(file)}`;
}

/** 模型在回复末尾写 [图:名称] 选一张表情；只在池内命中时才采纳。 */
export function parseMeme(
  text: string,
  memes: readonly MemeInfo[],
): { text: string; meme?: MemeInfo } {
  const match = /\[图[:：]\s*([^\]\n]+?)\s*\]\s*$/.exec(text);
  if (!match) return { text };
  const name = match[1]?.trim() ?? '';
  const meme = memes.find((item) => item.name === name);
  const body = text.slice(0, match.index).trim();
  if (!meme) return { text };
  return { text: body, meme };
}

export function memeCatalog(memes: readonly MemeInfo[]): string {
  return memes.map((meme) => `- ${meme.name}：${meme.desc}`).join('\n');
}
