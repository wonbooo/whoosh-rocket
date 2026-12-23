const AKTOOLS_KEY = 'deskling.aktools.url';
export const DEFAULT_AKTOOLS_URL = 'http://127.0.0.1:8080';

export function readAktoolsUrl(): string {
  try {
    return (localStorage.getItem(AKTOOLS_KEY) ?? DEFAULT_AKTOOLS_URL).replace(
      /\/+$/,
      '',
    );
  } catch {
    return DEFAULT_AKTOOLS_URL;
  }
}

export function writeAktoolsUrl(value: string): void {
  try {
    const url = value.trim().replace(/\/+$/, '') || DEFAULT_AKTOOLS_URL;
    localStorage.setItem(AKTOOLS_KEY, url);
    window.dispatchEvent(new Event('deskling:aktools-changed'));
  } catch {
    /* 存储不可用时只影响当前会话 */
  }
}

export async function fetchAktools(
  baseUrl: string,
  path: string,
  params: Record<string, string> = {},
  signal?: AbortSignal,
): Promise<unknown> {
  const query = new URLSearchParams(params).toString();
  const url = `${baseUrl.replace(/\/+$/, '')}/api/public/${path}${query ? `?${query}` : ''}`;
  const response = await fetch(url, { signal, cache: 'no-store' });
  if (!response.ok) throw new Error(`AKTools HTTP ${response.status}`);
  return response.json();
}

/** 用一个轻量接口检查 AKTools 是否在跑。 */
export async function checkAktools(
  baseUrl: string,
  signal?: AbortSignal,
): Promise<void> {
  await fetchAktools(
    baseUrl,
    'stock_individual_info_em',
    { symbol: '600519' },
    signal,
  );
}
