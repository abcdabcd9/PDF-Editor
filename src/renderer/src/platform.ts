/** 跨平台检测与快捷键文案格式化（macOS 显示 ⌘ / ⇧ / ⌥，Windows 显示 Ctrl+ / Shift+ / Alt+） */
export const IS_MAC =
  typeof navigator !== 'undefined' && /mac|darwin/i.test(navigator.platform || navigator.userAgent)

export function fmtShortcut(combo: string): string {
  if (!IS_MAC) return combo
  return combo
    .replace(/Ctrl\+/gi, '⌘')
    .replace(/Shift\+/gi, '⇧')
    .replace(/Alt\+/gi, '⌥')
    .replace(/Meta\+/gi, '⌘')
}

export function modKeyLabel(): string {
  return IS_MAC ? '⌘' : 'Ctrl+'
}
