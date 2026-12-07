import { afterEach, describe, expect, it } from 'vitest';
import { chartTheme } from '@/features/analysis/chartTheme';
import { findTheme } from '@/features/analysis/themes';
import { applyColorMode, setColorMode, storedColorMode } from '@/theme/mode';

describe('color mode', () => {
  afterEach(() => {
    localStorage.removeItem('whoosh-theme');
    document.documentElement.classList.remove('dark');
    document.documentElement.style.colorScheme = 'light';
  });

  it('defaults to light and can switch to the saved dark theme', () => {
    localStorage.clear();
    document.documentElement.classList.remove('dark');
    expect(storedColorMode()).toBe('light');

    setColorMode('dark');
    expect(storedColorMode()).toBe('dark');
    expect(document.documentElement.classList.contains('dark')).toBe(true);

    applyColorMode('light');
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    setColorMode('light');
  });

  it('uses the sampled teal for light charts and keeps the dark chart color', () => {
    expect(chartTheme(false).color).toBe('#087F79');
    expect(chartTheme(false).category10?.[0]).toBe('#087F79');
    expect(chartTheme(true).color).toBe('#1783FF');
    expect(findTheme('paper').accent).toBe('#087F79');
    expect(findTheme('paper').dark).toBe(false);
    expect(findTheme('default').dark).toBe(true);
  });
});
