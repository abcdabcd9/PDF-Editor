import { useEffect, useState } from 'react'
import type { UpdateStatus } from '@shared/ipc'
import { MoonIcon, SunIcon } from './Icons'
import { fmtShortcut } from '../platform'

export type DefaultOpenMode = 'read' | 'edit'
export type PanModifier = 'ctrl' | 'alt' | 'shift' | 'space'
export type ShortcutAction = 'save' | 'saveAs' | 'open' | 'undo' | 'redo' | 'search' | 'home'

export interface AppSettings {
  defaultOpenMode: DefaultOpenMode
  defaultZoom: number
  showSidebarByDefault: boolean
  frequentCount: 4 | 6 | 8
  recentCount: 5 | 10 | 15
  defaultImageFormat: 'jpeg' | 'png' | 'webp'
  defaultCompressLevel: 'low' | 'medium' | 'high'
  density: 'comfortable' | 'compact'
  autoCheckUpdate: boolean
  panModifier: PanModifier
  panWithMiddleClick: boolean
  shortcuts: Record<ShortcutAction, string>
}

export const DEFAULT_SHORTCUTS: Record<ShortcutAction, string> = {
  save: 'Ctrl+S',
  saveAs: 'Ctrl+Shift+S',
  open: 'Ctrl+O',
  undo: 'Ctrl+Z',
  redo: 'Ctrl+Y',
  search: 'Ctrl+F',
  home: 'Ctrl+H'
}

export const DEFAULT_SETTINGS: AppSettings = {
  defaultOpenMode: 'read',
  defaultZoom: 1,
  showSidebarByDefault: true,
  frequentCount: 6,
  recentCount: 5,
  defaultImageFormat: 'jpeg',
  defaultCompressLevel: 'medium',
  density: 'comfortable',
  autoCheckUpdate: true,
  panModifier: 'ctrl',
  panWithMiddleClick: true,
  shortcuts: { ...DEFAULT_SHORTCUTS }
}

const SHORTCUT_LABELS: Record<ShortcutAction, string> = {
  save: '保存当前文档',
  saveAs: '另存为副本',
  open: '打开 PDF 文件',
  undo: '撤销上一步',
  redo: '重做下一步',
  search: '文档内查找',
  home: '返回工具首页'
}

function formatKeyCombo(e: KeyboardEvent): string | null {
  if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return null
  const parts: string[] = []
  if (e.ctrlKey || e.metaKey) parts.push('Ctrl')
  if (e.shiftKey) parts.push('Shift')
  if (e.altKey) parts.push('Alt')
  if (parts.length === 0) return null
  const k = e.key.length === 1 ? e.key.toUpperCase() : e.key
  parts.push(k)
  return parts.join('+')
}

type SettingsTab = 'general' | 'appearance' | 'shortcuts' | 'about'

interface Props {
  settings: AppSettings
  theme: 'light' | 'dark'
  appVersion: string
  updateStatus?: UpdateStatus
  onChangeSettings: (patch: Partial<AppSettings>) => void
  onToggleTheme: () => void
  onCheckUpdate?: () => void
  onDownloadUpdate?: () => void
  onInstallUpdate?: () => void
  onResetUsage?: () => void
  onClose: () => void
}

export default function SettingsModal({
  settings,
  theme,
  appVersion,
  updateStatus,
  onChangeSettings,
  onToggleTheme,
  onCheckUpdate,
  onDownloadUpdate,
  onInstallUpdate,
  onResetUsage,
  onClose
}: Props) {
  const [tab, setTab] = useState<SettingsTab>('general')
  const [recording, setRecording] = useState<ShortcutAction | null>(null)
  const [resetHint, setResetHint] = useState('')

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (recording) {
        e.preventDefault()
        e.stopPropagation()
        if (e.key === 'Escape') {
          setRecording(null)
          return
        }
        const combo = formatKeyCombo(e)
        if (combo) {
          onChangeSettings({ shortcuts: { ...settings.shortcuts, [recording]: combo } })
          setRecording(null)
        }
        return
      }
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [recording, settings.shortcuts, onChangeSettings, onClose])

  return (
    <div className="modal-backdrop" onMouseDown={() => !recording && onClose()}>
      <div className="modal settings-modal" onMouseDown={(e) => e.stopPropagation()}>
        <aside className="settings-nav">
          <div className="settings-nav-title">偏好设置</div>
          {(
            [
              ['general', '常规'],
              ['appearance', '外观'],
              ['shortcuts', '快捷键'],
              ['about', '更新与关于']
            ] as [SettingsTab, string][]
          ).map(([id, label]) => (
            <button
              key={id}
              className={'settings-nav-item' + (tab === id ? ' active' : '')}
              onClick={() => setTab(id)}
            >
              <span>{label}</span>
              {id === 'about' && (updateStatus?.state === 'available' || updateStatus?.state === 'downloaded') && (
                <span className="settings-dot" aria-label="有新版本" />
              )}
            </button>
          ))}
        </aside>

        <section className="settings-content">
          {tab === 'general' && (
            <div className="settings-pane">
              <h4>常规</h4>
              <div className="settings-card">
                <div className="settings-row">
                  <div className="settings-row-text">
                    <strong>默认打开模式</strong>
                    <span>双击 PDF 或打开最近文件时默认进入的工作模式</span>
                  </div>
                  <select
                    value={settings.defaultOpenMode}
                    onChange={(e) => onChangeSettings({ defaultOpenMode: e.target.value as DefaultOpenMode })}
                  >
                    <option value="read">阅读模式（推荐）</option>
                    <option value="edit">编辑模式</option>
                  </select>
                </div>
                <div className="settings-row">
                  <div className="settings-row-text">
                    <strong>默认缩放比例</strong>
                    <span>打开文档时的初始页面显示比例</span>
                  </div>
                  <select
                    value={settings.defaultZoom}
                    onChange={(e) => onChangeSettings({ defaultZoom: Number(e.target.value) })}
                  >
                    <option value={0.75}>75%</option>
                    <option value={1}>100%</option>
                    <option value={1.25}>125%</option>
                    <option value={1.5}>150%</option>
                  </select>
                </div>
                <div className="settings-row">
                  <div className="settings-row-text">
                    <strong>默认展开缩略图栏</strong>
                    <span>打开 PDF 时自动显示左侧页面缩略图预览</span>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.showSidebarByDefault}
                    onChange={(e) => onChangeSettings({ showSidebarByDefault: e.target.checked })}
                  />
                </div>
                <div className="settings-row">
                  <div className="settings-row-text">
                    <strong>首页常用工具数量</strong>
                    <span>根据本地使用频率自动展示前 N 个高频入口</span>
                  </div>
                  <select
                    value={settings.frequentCount}
                    onChange={(e) => onChangeSettings({ frequentCount: Number(e.target.value) as 4 | 6 | 8 })}
                  >
                    <option value={4}>4 个（极简）</option>
                    <option value={6}>6 个（推荐）</option>
                    <option value={8}>8 个（更多）</option>
                  </select>
                </div>
                <div className="settings-row">
                  <div className="settings-row-text">
                    <strong>首页最近打开条数</strong>
                    <span>控制首页最多显示多少条最近打开记录</span>
                  </div>
                  <select
                    value={settings.recentCount}
                    onChange={(e) => onChangeSettings({ recentCount: Number(e.target.value) as 5 | 10 | 15 })}
                  >
                    <option value={5}>5 条</option>
                    <option value={10}>10 条</option>
                    <option value={15}>15 条</option>
                  </select>
                </div>
                <div className="settings-row">
                  <div className="settings-row-text">
                    <strong>默认导出图片格式</strong>
                    <span>PDF 转图片时的默认输出格式</span>
                  </div>
                  <select
                    value={settings.defaultImageFormat}
                    onChange={(e) => onChangeSettings({ defaultImageFormat: e.target.value as 'jpeg' | 'png' | 'webp' })}
                  >
                    <option value="jpeg">JPG（体积小）</option>
                    <option value="png">PNG（无损）</option>
                    <option value="webp">WebP（现代）</option>
                  </select>
                </div>
                <div className="settings-row">
                  <div className="settings-row-text">
                    <strong>默认 PDF 压缩强度</strong>
                    <span>压缩 PDF 工具弹窗的默认预设</span>
                  </div>
                  <select
                    value={settings.defaultCompressLevel}
                    onChange={(e) => onChangeSettings({ defaultCompressLevel: e.target.value as 'low' | 'medium' | 'high' })}
                  >
                    <option value="low">轻度压缩（画质优先）</option>
                    <option value="medium">均衡压缩（推荐）</option>
                    <option value="high">强力压缩（体积优先）</option>
                  </select>
                </div>
              </div>

              <div className="settings-card">
                <div className="settings-row">
                  <div className="settings-row-text">
                    <strong>重置首页常用工具排序</strong>
                    <span>清除本地记录的工具点击频次，恢复默认高频入口</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onResetUsage?.()
                      setResetHint('已重置')
                      setTimeout(() => setResetHint(''), 2000)
                    }}
                  >
                    {resetHint || '重置'}
                  </button>
                </div>
                <div className="settings-row">
                  <div className="settings-row-text">
                    <strong>恢复全部默认设置</strong>
                    <span>重置默认打开模式、缩放、预设与全部快捷键</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onChangeSettings({ ...DEFAULT_SETTINGS, shortcuts: { ...DEFAULT_SHORTCUTS } })}
                  >
                    恢复默认
                  </button>
                </div>
              </div>
            </div>
          )}

          {tab === 'appearance' && (
            <div className="settings-pane">
              <h4>外观</h4>
              <div className="settings-card">
                <div className="settings-row">
                  <div className="settings-row-text">
                    <strong>界面主题</strong>
                    <span>macOS Liquid Glass 浅色 / 黑夜双主题</span>
                  </div>
                  <button type="button" className="theme-toggle-btn" onClick={onToggleTheme}>
                    {theme === 'dark' ? <SunIcon size={14} /> : <MoonIcon size={14} />}
                    <span>{theme === 'dark' ? '黑夜模式' : '浅色模式'}</span>
                  </button>
                </div>
                <div className="settings-row">
                  <div className="settings-row-text">
                    <strong>界面密度</strong>
                    <span>切换卡片与工具栏的留白呼吸感</span>
                  </div>
                  <select
                    value={settings.density}
                    onChange={(e) => onChangeSettings({ density: e.target.value as 'comfortable' | 'compact' })}
                  >
                    <option value="comfortable">标准（推荐）</option>
                    <option value="compact">紧凑（一屏显示更多）</option>
                  </select>
                </div>
              </div>
            </div>
          )}

          {tab === 'shortcuts' && (
            <div className="settings-pane">
              <div className="settings-pane-head">
                <h4>快捷键</h4>
                <button
                  type="button"
                  className="link"
                  onClick={() =>
                    onChangeSettings({
                      panModifier: DEFAULT_SETTINGS.panModifier,
                      panWithMiddleClick: DEFAULT_SETTINGS.panWithMiddleClick,
                      shortcuts: { ...DEFAULT_SHORTCUTS }
                    })
                  }
                >
                  恢复默认
                </button>
              </div>
              <div className="settings-card">
                <div className="settings-row">
                  <div className="settings-row-text">
                    <strong>抓手拖动画幅（组合键）</strong>
                    <span>在选择模式下按住此键 + 鼠标左键即可拖动 PDF 画幅</span>
                  </div>
                  <select
                    value={settings.panModifier}
                    onChange={(e) => onChangeSettings({ panModifier: e.target.value as PanModifier })}
                  >
                    <option value="ctrl">Ctrl + 左键拖动（默认）</option>
                    <option value="alt">Alt + 左键拖动</option>
                    <option value="shift">Shift + 左键拖动</option>
                    <option value="space">Space（空格）+ 左键拖动</option>
                  </select>
                </div>
                <div className="settings-row">
                  <div className="settings-row-text">
                    <strong>鼠标中键拖动画幅</strong>
                    <span>在任何模式下按住鼠标滚轮中键即可拖动画幅</span>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.panWithMiddleClick}
                    onChange={(e) => onChangeSettings({ panWithMiddleClick: e.target.checked })}
                  />
                </div>
              </div>
              <div className="settings-card">
                {(Object.keys(DEFAULT_SHORTCUTS) as ShortcutAction[]).map((act) => (
                  <div key={act} className="settings-row">
                    <div className="settings-row-text">
                      <strong>{SHORTCUT_LABELS[act]}</strong>
                    </div>
                    <button
                      type="button"
                      className={'shortcut-btn' + (recording === act ? ' recording' : '')}
                      onClick={() => setRecording(recording === act ? null : act)}
                      title="点击后按下新组合键（Esc 取消）"
                    >
                      {recording === act ? '请按下快捷键…' : fmtShortcut(settings.shortcuts[act])}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === 'about' && (
            <div className="settings-pane">
              <h4>更新与关于</h4>
              <div className="settings-card">
                <div className="settings-row">
                  <div className="settings-row-text">
                    <strong>PDF 工具箱</strong>
                    <span>当前版本：v{appVersion} · 本地离线 · 零 API 成本</span>
                  </div>
                </div>
                <div className="settings-row">
                  <div className="settings-row-text">
                    <strong>后台静默自动更新</strong>
                    <span>启动后在后台检测并下载差异包，退出软件时自动无感升级</span>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.autoCheckUpdate}
                    onChange={(e) => onChangeSettings({ autoCheckUpdate: e.target.checked })}
                  />
                </div>
                <div className="settings-row">
                  <div className="settings-row-text">
                    <strong>检查新版本</strong>
                    <span>{updateStatus?.message || '通过 GitHub Releases 检测更新'}</span>
                  </div>
                  <button
                    type="button"
                    className={updateStatus?.state === 'downloaded' || updateStatus?.state === 'available' ? 'primary' : ''}
                    disabled={updateStatus?.state === 'checking' || updateStatus?.state === 'downloading'}
                    onClick={() => {
                      if (updateStatus?.state === 'available') onDownloadUpdate?.()
                      else if (updateStatus?.state === 'downloaded') onInstallUpdate?.()
                      else onCheckUpdate?.()
                    }}
                  >
                    {updateStatus?.state === 'checking'
                      ? '检查中…'
                      : updateStatus?.state === 'available'
                        ? `下载 v${updateStatus.version}`
                        : updateStatus?.state === 'downloading'
                          ? `下载 ${updateStatus.percent ?? 0}%`
                          : updateStatus?.state === 'downloaded'
                            ? '立即重启安装'
                            : '检查更新'}
                  </button>
                </div>
              </div>
            </div>
          )}

          <div className="modal-actions" style={{ marginTop: 'auto', paddingTop: 12 }}>
            <button className="primary" onClick={onClose}>
              完成
            </button>
          </div>
        </section>
      </div>
    </div>
  )
}
