/** 天气展示的格式化：WMO 图标、数字、观测时刻。 */

/** WMO 天气码 → 展示用图标。 */
export function weatherEmoji(code: number): string {
  switch (code) {
    case 0:
      return '☀️';
    case 1:
      return '🌤️';
    case 2:
      return '⛅';
    case 3:
      return '☁️';
    case 45:
    case 48:
      return '🌫️';
    case 51:
    case 53:
    case 55:
    case 56:
    case 57:
    case 80:
    case 81:
      return '🌦️';
    case 61:
    case 63:
    case 65:
    case 66:
    case 67:
    case 82:
      return '🌧️';
    case 71:
    case 73:
    case 75:
    case 77:
    case 85:
    case 86:
      return '🌨️';
    case 95:
    case 96:
    case 99:
      return '⛈️';
    default:
      return '🌡️';
  }
}

export function numText(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

/** `2026-11-26T20:50` → `20:50`；已经是 `20:50` / 「7分钟前」就原样用。 */
export function observedTime(raw: string): string {
  if (!raw) return '';
  if (raw.includes('T')) {
    const time = raw.split('T')[1] ?? '';
    return time.slice(0, 5);
  }
  return raw.trim();
}
