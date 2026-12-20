/**
 * 轻量 UI / CSS 回归防线：
 * 检查历史上出现过的典型视觉回归问题，确保每次发版前不会复发。
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'

const cssPath = path.join(process.cwd(), 'src', 'renderer', 'src', 'styles.css')
const css = readFileSync(cssPath, 'utf8')
const errors = []

// 1. 宽弹窗必须显式覆盖基础 .modal { max-width: 480px }
for (const cls of ['.settings-modal', '.flow-modal', '.hub-tool-modal']) {
  const re = new RegExp(`\\${cls}\\s*\\{[^}]*max-width\\s*:`, 's')
  if (!re.test(css)) {
    errors.push(`${cls} 缺少显式 max-width 覆盖，可能被基础 .modal 的 max-width: 480px 压扁`)
  }
}

// 2. 流式纸张必须始终保持纯白底色 + 深色文字，防止黑夜模式黑底黑字
if (!/\.flow-paper-sheet\s*\{[^}]*background\s*:\s*#ffffff/is.test(css)) {
  errors.push('.flow-paper-sheet 未固定为纯白背景 (#ffffff)，黑夜模式下可能出现黑底黑字')
}

// 3. 加粗切换按钮必须存在 active 样式
if (!/\.flow-toggle\.active\s*\{/.test(css)) {
  errors.push('缺少 .flow-toggle.active 样式，加粗开关无法区分激活状态')
}

// 4. 流式文本框不得出现边框与浏览器缩放角标
if (!/\.modal\s+textarea\.flow-paper-input[^{]*\{[^}]*border\s*:\s*0/is.test(css)) {
  errors.push('.modal textarea.flow-paper-input 未清除基础 textarea 边框')
}

if (errors.length > 0) {
  console.error('[check:ui] 检测到样式回归风险：\n' + errors.map((e) => `  - ${e}`).join('\n'))
  process.exit(1)
}
console.log('[check:ui] OK — 4 项核心 UI/CSS 回归防线全部通过')
