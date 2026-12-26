export type DesktopOS = 'windows' | 'macos' | 'linux';

export function detectDesktop(agent: string): DesktopOS {
  if (/Macintosh|Mac OS X|MacIntel/i.test(agent)) return 'macos';
  if (/Linux|X11/i.test(agent)) return 'linux';
  return 'windows';
}

export const desktopOS = detectDesktop(
  typeof navigator === 'undefined' ? '' : navigator.userAgent,
);

export const platformKeys = {
  windows: {
    search: 'Ctrl K',
    minimize: '任务栏',
    close: 'Alt + F4',
    reopen: '点击任务栏、通知区图标或再次启动应用',
    exit: '通知区菜单',
  },
  linux: {
    search: 'Ctrl K',
    minimize: '任务栏',
    close: 'Alt + F4',
    reopen:
      '从桌面窗口列表或再次启动应用恢复窗口。系统支持指示器时也能使用托盘菜单',
    exit: '托盘菜单',
  },
  macos: {
    search: '⌘ K',
    minimize: '程序坞',
    close: '⌘ W',
    reopen: '点击程序坞或菜单栏图标恢复窗口',
    exit: '菜单栏或 ⌘ Q',
  },
};
export const shortcuts = platformKeys[desktopOS];

export const closeHelp =
  '点主窗口的关闭按钮或按 ' +
  shortcuts.close +
  ' 会最小化到' +
  shortcuts.minimize +
  '。桌宠和已开启的提醒继续运行。' +
  shortcuts.reopen +
  '。彻底退出请使用电源按钮、' +
  shortcuts.exit +
  '并确认。';
