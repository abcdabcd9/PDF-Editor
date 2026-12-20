import { useMemo, useState, type ReactNode } from 'react'
import type { LibreOfficeStatus, SidecarStatus, UpdateStatus } from '@shared/ipc'
import {
  ArchiveIcon,
  CompareIcon,
  CompressIcon,
  CropIcon,
  ExtractIcon,
  FileCodeIcon,
  FileDocIcon,
  FileInputIcon,
  FolderOpenIcon,
  FormIcon,
  GlobeIcon,
  HashIcon,
  ImageExportIcon,
  ImageIcon,
  LanguagesIcon,
  ListOrderIcon,
  LockIcon,
  MergeIcon,
  MoonIcon,
  PenIcon,
  PresentationIcon,
  RedactIcon,
  RotateRightIcon,
  ScanTextIcon,
  SearchIcon,
  SplitIcon,
  SummaryIcon,
  SunIcon,
  TableIcon,
  TextIcon,
  TrashIcon,
  UnlockIcon,
  WatermarkIcon,
  WrenchIcon
} from './Icons'

export type HubCategoryId = 'home' | 'all' | 'organize' | 'optimize' | 'convert' | 'edit' | 'security' | 'intel'

export type HubToolId =
  | 'merge'
  | 'split'
  | 'delete-pages'
  | 'extract-pages'
  | 'reorder-pages'
  | 'scan-to-pdf'
  | 'compress'
  | 'repair'
  | 'ocr'
  | 'img-to-pdf'
  | 'word-to-pdf'
  | 'ppt-to-pdf'
  | 'excel-to-pdf'
  | 'html-to-pdf'
  | 'pdf-to-img'
  | 'pdf-to-word'
  | 'pdf-to-ppt'
  | 'pdf-to-excel'
  | 'pdf-to-pdfa'
  | 'rotate'
  | 'page-numbers'
  | 'watermark'
  | 'crop'
  | 'edit-pdf'
  | 'forms'
  | 'unlock'
  | 'encrypt'
  | 'sign'
  | 'redact'
  | 'compare'
  | 'summarize'
  | 'translate'
  | 'pdf-to-md'

export interface HubToolDef {
  id: HubToolId
  title: string
  desc: string
  category: Exclude<HubCategoryId, 'all'>
  tone: 'slate' | 'blue' | 'teal' | 'indigo' | 'amber' | 'violet'
  icon: ReactNode
  badge?: string
  featured?: boolean
  keywords?: string
}

const CATEGORIES: { id: HubCategoryId; label: string }[] = [
  { id: 'home', label: '常用首页' },
  { id: 'organize', label: '页面整理' },
  { id: 'optimize', label: '优化与修复' },
  { id: 'convert', label: '格式转换' },
  { id: 'edit', label: '编辑与标注' },
  { id: 'security', label: '安全与校验' },
  { id: 'intel', label: '智能与提取' },
  { id: 'all', label: '全部工具' }
]

const USAGE_STORAGE_KEY = 'ues-pdf:tool-usage:v1'
const DEFAULT_FREQUENT: HubToolId[] = [
  'edit-pdf',
  'merge',
  'ocr',
  'pdf-to-word',
  'compress',
  'pdf-to-img'
]

function loadUsage(): Record<string, number> {
  try {
    const raw = localStorage.getItem(USAGE_STORAGE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as unknown
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, number>) : {}
  } catch {
    return {}
  }
}

function saveUsage(usage: Record<string, number>): void {
  try {
    localStorage.setItem(USAGE_STORAGE_KEY, JSON.stringify(usage))
  } catch {
    /* ignore */
  }
}

export const HUB_TOOLS: HubToolDef[] = [
  // 页面整理
  {
    id: 'merge',
    title: '合并 PDF',
    desc: '将多份 PDF 按顺序合并为一个文件',
    category: 'organize',
    tone: 'blue',
    featured: true,
    icon: <MergeIcon size={18} />,
    keywords: 'merge combine 拼接 合并'
  },
  {
    id: 'split',
    title: '拆分 PDF',
    desc: '按页码范围或固定页数拆分为多个文件',
    category: 'organize',
    tone: 'blue',
    icon: <SplitIcon size={18} />,
    keywords: 'split 分割 拆开'
  },
  {
    id: 'delete-pages',
    title: '删除页面',
    desc: '输入指定页码快速剔除不需要的页面',
    category: 'organize',
    tone: 'blue',
    icon: <TrashIcon size={18} />,
    keywords: 'delete remove 删页'
  },
  {
    id: 'extract-pages',
    title: '提取页面',
    desc: '将选中页码另存为一份独立 PDF',
    category: 'organize',
    tone: 'blue',
    icon: <ExtractIcon size={18} />,
    keywords: 'extract 导出页 提取'
  },
  {
    id: 'reorder-pages',
    title: '排列页面',
    desc: '可视化拖拽缩略图调整页面先后顺序',
    category: 'organize',
    tone: 'blue',
    icon: <ListOrderIcon size={18} />,
    keywords: 'reorder sort 重排 排序'
  },
  {
    id: 'scan-to-pdf',
    title: '扫描为 PDF',
    desc: '多张扫描图合并 PDF，可选纠偏与去阴影',
    category: 'organize',
    tone: 'blue',
    icon: <ScanTextIcon size={18} />,
    keywords: 'scan 拍照 扫描件 图片'
  },
  // 优化与修复
  {
    id: 'compress',
    title: '压缩 PDF',
    desc: '图片重采样与对象清理，显著减小体积',
    category: 'optimize',
    tone: 'teal',
    icon: <CompressIcon size={18} />,
    keywords: 'compress shrink 瘦身 体积'
  },
  {
    id: 'repair',
    title: '修复 PDF',
    desc: '重建交叉引用与对象流，修复损坏文件',
    category: 'optimize',
    tone: 'teal',
    icon: <WrenchIcon size={18} />,
    keywords: 'repair fix 损坏 无法打开'
  },
  {
    id: 'ocr',
    title: '本地 OCR 识别',
    desc: '离线 RapidOCR 识别扫描件并生成可搜文本层',
    category: 'optimize',
    tone: 'teal',
    featured: true,
    icon: <ScanTextIcon size={18} />,
    keywords: 'ocr scan 识别 文字 提取'
  },
  // 格式转换
  {
    id: 'img-to-pdf',
    title: '图片转 PDF',
    desc: '将 JPG / PNG / WebP 批量封装为 PDF',
    category: 'convert',
    tone: 'indigo',
    icon: <ImageIcon size={18} />,
    keywords: 'jpg png webp image 图片'
  },
  {
    id: 'word-to-pdf',
    title: 'Word 转 PDF',
    desc: '调用本地 LibreOffice 将 DOC/DOCX 转 PDF',
    category: 'convert',
    tone: 'indigo',
    icon: <FileInputIcon size={18} />,
    keywords: 'word doc docx office'
  },
  {
    id: 'ppt-to-pdf',
    title: 'PPT 转 PDF',
    desc: '将 PPT / PPTX 演示文稿导出为 PDF',
    category: 'convert',
    tone: 'indigo',
    icon: <PresentationIcon size={18} />,
    keywords: 'ppt pptx powerpoint 演示'
  },
  {
    id: 'excel-to-pdf',
    title: 'Excel 转 PDF',
    desc: '将 XLS / XLSX 工作簿导出为 PDF',
    category: 'convert',
    tone: 'indigo',
    icon: <TableIcon size={18} />,
    keywords: 'excel xls xlsx 表格'
  },
  {
    id: 'html-to-pdf',
    title: 'HTML / MD 转 PDF',
    desc: '将网页 HTML 或 Markdown 渲染为 PDF',
    category: 'convert',
    tone: 'indigo',
    icon: <GlobeIcon size={18} />,
    keywords: 'html htm md markdown 网页'
  },
  {
    id: 'pdf-to-img',
    title: 'PDF 转图片',
    desc: '按页导出高清 JPG / PNG / WebP 图片',
    category: 'convert',
    tone: 'indigo',
    icon: <ImageExportIcon size={18} />,
    keywords: 'jpg png image 导图 图片'
  },
  {
    id: 'pdf-to-word',
    title: 'PDF 转 Word',
    desc: '高保真导出可编辑 DOCX（LibreOffice 优先）',
    category: 'convert',
    tone: 'indigo',
    featured: true,
    icon: <FileDocIcon size={18} />,
    keywords: 'word docx convert 互转'
  },
  {
    id: 'pdf-to-ppt',
    title: 'PDF 转 PPT',
    desc: '按原比例生成高清 PPTX 演示文稿',
    category: 'convert',
    tone: 'indigo',
    icon: <PresentationIcon size={18} />,
    keywords: 'ppt pptx powerpoint'
  },
  {
    id: 'pdf-to-excel',
    title: 'PDF 转 Excel',
    desc: '自动识别页面表格并导出为 XLSX 工作簿',
    category: 'convert',
    tone: 'indigo',
    icon: <TableIcon size={18} />,
    keywords: 'excel xlsx table 表格'
  },
  {
    id: 'pdf-to-pdfa',
    title: '转换为 PDF/A',
    desc: '导出符合长期归档标准的 PDF/A 文件',
    category: 'convert',
    tone: 'indigo',
    icon: <ArchiveIcon size={18} />,
    keywords: 'pdfa archive 归档'
  },
  // 编辑与标注
  {
    id: 'edit-pdf',
    title: '编辑 PDF 文件',
    desc: '原位改字、流式插行、批注、图片与精细排版',
    category: 'edit',
    tone: 'slate',
    featured: true,
    icon: <TextIcon size={18} />,
    keywords: 'edit text 改字 排版 编辑器'
  },
  {
    id: 'rotate',
    title: '旋转 PDF',
    desc: '批量将指定页或全部页面旋转 90° / 180°',
    category: 'edit',
    tone: 'slate',
    icon: <RotateRightIcon size={18} />,
    keywords: 'rotate 方向 旋转'
  },
  {
    id: 'page-numbers',
    title: '添加页码',
    desc: '一键在页眉或页脚写入规范页码编号',
    category: 'edit',
    tone: 'slate',
    icon: <HashIcon size={18} />,
    keywords: 'number 页眉 页脚 页码'
  },
  {
    id: 'watermark',
    title: '添加水印',
    desc: '为文档批量叠加文字水印（透明度/角度可控）',
    category: 'edit',
    tone: 'slate',
    icon: <WatermarkIcon size={18} />,
    keywords: 'watermark 防伪 水印'
  },
  {
    id: 'crop',
    title: '裁剪 PDF',
    desc: '按上下左右边距精准裁去白边或多余区域',
    category: 'edit',
    tone: 'slate',
    icon: <CropIcon size={18} />,
    keywords: 'crop margin 白边 裁剪'
  },
  {
    id: 'forms',
    title: 'PDF 表单',
    desc: '自动识别 AcroForm 文本/勾选/下拉字段并填写导出',
    category: 'edit',
    tone: 'slate',
    icon: <FormIcon size={18} />,
    keywords: 'form acroform 表单 填写'
  },
  // 安全与校验
  {
    id: 'unlock',
    title: 'PDF 解锁',
    desc: '输入原密码解除打开密码与权限限制',
    category: 'security',
    tone: 'amber',
    icon: <UnlockIcon size={18} />,
    keywords: 'unlock decrypt 解密 去密码'
  },
  {
    id: 'encrypt',
    title: 'PDF 加密',
    desc: '设置打开密码及打印、复制、修改权限',
    category: 'security',
    tone: 'amber',
    icon: <LockIcon size={18} />,
    keywords: 'encrypt password 权限 加密'
  },
  {
    id: 'sign',
    title: 'PDF 签名',
    desc: '手写签名板或导入签名图，叠加到指定页面',
    category: 'security',
    tone: 'amber',
    icon: <PenIcon size={18} />,
    keywords: 'sign signature 签字 签名'
  },
  {
    id: 'redact',
    title: '标记密文 / 脱敏',
    desc: '永久涂黑销毁框选区域内的文字与像素',
    category: 'security',
    tone: 'amber',
    icon: <RedactIcon size={18} />,
    keywords: 'redact 涂黑 隐私 脱敏 密文'
  },
  {
    id: 'compare',
    title: '比较 PDF',
    desc: '逐页对比两份 PDF 文本差异并导出 HTML 报告',
    category: 'security',
    tone: 'amber',
    icon: <CompareIcon size={18} />,
    keywords: 'compare diff 对比 差异'
  },
  // 智能与提取
  {
    id: 'summarize',
    title: '本地文档摘要',
    desc: '零 API 离线抽取关键词与核心要点句',
    category: 'intel',
    tone: 'violet',
    icon: <SummaryIcon size={18} />,
    keywords: 'summary ai 摘要 关键词 总结'
  },
  {
    id: 'pdf-to-md',
    title: 'PDF 转 Markdown',
    desc: '提取正文结构导出为便携 .md 笔记文件',
    category: 'intel',
    tone: 'violet',
    icon: <FileCodeIcon size={18} />,
    keywords: 'markdown md 导出 文本'
  },
  {
    id: 'translate',
    title: 'PDF 翻译',
    desc: '本地离线翻译模型挂载（后续批次）',
    category: 'intel',
    tone: 'violet',
    badge: '规划中',
    icon: <LanguagesIcon size={18} />,
    keywords: 'translate 翻译 多语言'
  }
]

export type DefaultOpenMode = 'read' | 'edit'

interface Props {
  theme: 'light' | 'dark'
  onToggleTheme: () => void
  defaultOpenMode: DefaultOpenMode
  onChangeDefaultOpenMode: (m: DefaultOpenMode) => void
  updateStatus?: UpdateStatus
  onCheckUpdate?: () => void
  onDownloadUpdate?: () => void
  onInstallUpdate?: () => void
  recent: string[]
  openTabCount: number
  sidecar: SidecarStatus | null
  loStatus: LibreOfficeStatus | null
  onOpenEditor: () => void
  onBackToEditor: () => void
  onOpenRecent: (path: string) => void
  onClearRecent: () => void
  onDropFiles: (paths: string[]) => void
  onSelectTool: (toolId: HubToolId) => void
}

export default function HomeHub({
  theme,
  onToggleTheme,
  defaultOpenMode,
  onChangeDefaultOpenMode,
  updateStatus,
  onCheckUpdate,
  onDownloadUpdate,
  onInstallUpdate,
  recent,
  openTabCount,
  sidecar,
  loStatus,
  onOpenEditor,
  onBackToEditor,
  onOpenRecent,
  onClearRecent,
  onDropFiles,
  onSelectTool
}: Props) {
  const [category, setCategory] = useState<HubCategoryId>('home')
  const [query, setQuery] = useState('')
  const [dragOver, setDragOver] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [usage, setUsage] = useState<Record<string, number>>(() => loadUsage())

  const handleToolClick = (toolId: HubToolId): void => {
    setUsage((prev) => {
      const next = { ...prev, [toolId]: (prev[toolId] ?? 0) + 1 }
      saveUsage(next)
      return next
    })
    onSelectTool(toolId)
  }

  const counts = useMemo(() => {
    const map: Record<string, number> = { home: 6, all: HUB_TOOLS.length }
    for (const t of HUB_TOOLS) {
      map[t.category] = (map[t.category] ?? 0) + 1
    }
    return map
  }, [])

  const frequentTools = useMemo(() => {
    const byId = new Map(HUB_TOOLS.map((t) => [t.id, t]))
    const ranked = HUB_TOOLS
      .filter((t) => !t.badge)
      .sort((a, b) => {
        const ua = usage[a.id] ?? 0
        const ub = usage[b.id] ?? 0
        if (ub !== ua) return ub - ua
        const da = DEFAULT_FREQUENT.indexOf(a.id)
        const db = DEFAULT_FREQUENT.indexOf(b.id)
        const sa = da === -1 ? 999 : da
        const sb = db === -1 ? 999 : db
        return sa - sb
      })
    const picked = ranked.slice(0, 6)
    return picked.map((t) => byId.get(t.id) ?? t)
  }, [usage])

  const filteredTools = useMemo(() => {
    const q = query.trim().toLowerCase()
    return HUB_TOOLS.filter((t) => {
      if (!q && category !== 'all' && category !== 'home' && t.category !== category) return false
      if (!q) return true
      return (
        t.title.toLowerCase().includes(q) ||
        t.desc.toLowerCase().includes(q) ||
        (t.keywords ?? '').toLowerCase().includes(q)
      )
    })
  }, [category, query])

  const hasCustomUsage = useMemo(
    () => Object.values(usage).some((n) => n > 0),
    [usage]
  )

  const activeCategoryLabel = CATEGORIES.find((c) => c.id === category)?.label ?? '常用首页'

  return (
    <div
      className="hub-shell"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault()
          setDragOver(true)
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragOver(false)
      }}
      onDrop={(e) => {
        e.preventDefault()
        setDragOver(false)
        const paths = Array.from(e.dataTransfer.files)
          .map((f) => window.api.getPathForFile(f))
          .filter((p) => p && /\.pdf$/i.test(p))
        if (paths.length > 0) onDropFiles(paths)
      }}
    >
      {/* 左侧精简工作台导航栏 */}
      <aside className="hub-rail">
        <div className="hub-brand">
          <span className="hub-brand-mark" aria-hidden="true" />
          <strong className="hub-brand-name">PDF 工具箱</strong>
        </div>

        <nav className="hub-nav">
          {CATEGORIES.map((c) => (
            <button
              key={c.id}
              className={'hub-nav-item' + (category === c.id ? ' active' : '')}
              onClick={() => setCategory(c.id)}
            >
              <span>{c.label}</span>
              <span className="hub-nav-count">{counts[c.id] ?? 0}</span>
            </button>
          ))}
        </nav>

        <div className="hub-rail-foot">
          {openTabCount > 0 && (
            <button className="hub-back-editor" onClick={onBackToEditor}>
              返回已打开文档 ({openTabCount})
            </button>
          )}
          {updateStatus && onCheckUpdate && (
            <button
              className="hub-update-btn"
              disabled={updateStatus.state === 'checking' || updateStatus.state === 'downloading'}
              title={updateStatus.message || '通过 GitHub Releases 检查新版本'}
              onClick={() => {
                if (updateStatus.state === 'available') onDownloadUpdate?.()
                else if (updateStatus.state === 'downloaded') onInstallUpdate?.()
                else onCheckUpdate()
              }}
            >
              {updateStatus.state === 'checking'
                ? '正在检查更新…'
                : updateStatus.state === 'available'
                  ? `下载新版本 v${updateStatus.version}`
                  : updateStatus.state === 'downloading'
                    ? `下载更新 ${updateStatus.percent ?? 0}%`
                    : updateStatus.state === 'downloaded'
                      ? '重启安装新版本'
                      : updateStatus.state === 'not-available'
                        ? '已是最新版本'
                        : '检查更新'}
            </button>
          )}
          <button
            className="hub-update-btn"
            onClick={() => setSettingsOpen(true)}
            title="自定义默认打开模式与外观"
          >
            设置（默认：{defaultOpenMode === 'read' ? '阅读模式' : '编辑模式'}）
          </button>
          <div className="hub-rail-meta">
            <div className="hub-engine-status">
              <span className={'status-dot ' + (sidecar?.state ?? '')} />
              <span>
                引擎：{sidecar?.state === 'running' ? '就绪' : sidecar?.state ?? '启动中'}
                {loStatus?.available ? ' · LO' : ''}
              </span>
            </div>
            <button
              className="theme-toggle-btn"
              onClick={onToggleTheme}
              title={theme === 'dark' ? '切换浅色模式' : '切换黑夜模式'}
              aria-label={theme === 'dark' ? '切换浅色模式' : '切换黑夜模式'}
            >
              {theme === 'dark' ? <SunIcon size={13} /> : <MoonIcon size={13} />}
              <span>{theme === 'dark' ? '浅色' : '黑夜'}</span>
            </button>
          </div>
        </div>
      </aside>

      {/* 右侧主内容区 */}
      <div className="hub-main">
        <header className="hub-hero">
          <div className="hub-hero-copy">
            <h1>今天要处理什么文档？</h1>
            <p>所有功能均可在首页独立启动，无需先进入编辑器；默认另存副本，保护原文件。</p>
            <div className="hub-hero-actions">
              <button className="primary hub-hero-btn" onClick={() => handleToolClick('edit-pdf')}>
                <FolderOpenIcon size={15} />
                <span>打开 PDF 进入编辑</span>
              </button>
              <button className="hub-hero-secondary" onClick={() => handleToolClick('merge')}>
                快速合并
              </button>
              <button className="hub-hero-secondary" onClick={() => handleToolClick('ocr')}>
                扫描件 OCR
              </button>
            </div>
          </div>

          <div className="hub-search-wrap">
            <SearchIcon size={15} className="hub-search-icon" />
            <input
              type="text"
              placeholder="搜索工具（合并、压缩、OCR、Word…）"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {query && (
              <button className="hub-search-clear" onClick={() => setQuery('')} aria-label="清空搜索">
                ×
              </button>
            )}
          </div>
        </header>

        {/* 默认「常用首页」：仅展示按个人使用频率自动排序的 6 个高频工具 */}
        {category === 'home' && !query.trim() ? (
          <section className="hub-section">
            <div className="hub-section-head">
              <h2>常用工具</h2>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <span className="muted">
                  {hasCustomUsage ? '已按你的本地使用频率自动排序' : '根据使用习惯动态推荐'}
                </span>
                <button className="link" onClick={() => setCategory('all')}>
                  查看全部工具 ({HUB_TOOLS.length})
                </button>
              </div>
            </div>
            <div className="hub-featured-grid">
              {frequentTools.map((t) => {
                const count = usage[t.id] ?? 0
                return (
                  <button
                    key={t.id}
                    className={`hub-featured-card tone-${t.tone}`}
                    onClick={() => handleToolClick(t.id)}
                  >
                    <div className={`hub-icon-badge tone-${t.tone}`}>{t.icon}</div>
                    <div className="hub-card-body">
                      <div className="hub-card-title-row">
                        <strong>{t.title}</strong>
                        {count > 0 && <span className="hub-usage-pill">用过 {count} 次</span>}
                      </div>
                      <span>{t.desc}</span>
                    </div>
                  </button>
                )
              })}
            </div>
          </section>
        ) : (
          <section className="hub-section">
            <div className="hub-section-head">
              <h2>{query.trim() ? `搜索结果（${filteredTools.length}）` : activeCategoryLabel}</h2>
              <span className="muted">点击任意卡片直接运行独立工具流</span>
            </div>
            {filteredTools.length === 0 ? (
              <div className="hub-empty">没有匹配「{query}」的工具</div>
            ) : (
              <div className="hub-tool-grid">
                {filteredTools.map((t) => (
                  <button
                    key={t.id}
                    className={'hub-tool-card' + (t.badge ? ' is-planned' : '')}
                    onClick={() => handleToolClick(t.id)}
                  >
                    <div className={`hub-icon-badge sm tone-${t.tone}`}>{t.icon}</div>
                    <div className="hub-card-body">
                      <div className="hub-card-title-row">
                        <strong>{t.title}</strong>
                        {t.badge && <span className="hub-badge">{t.badge}</span>}
                        {!t.badge && (usage[t.id] ?? 0) > 0 && (
                          <span className="hub-usage-pill">{usage[t.id]}次</span>
                        )}
                      </div>
                      <span>{t.desc}</span>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </section>
        )}

        {/* 最近文件（仅在常用首页展示） */}
        {category === 'home' && !query.trim() && recent.length > 0 && (
          <section className="hub-section">
            <div className="hub-section-head">
              <h2>最近打开</h2>
              <button className="link" onClick={onClearRecent}>
                清空记录
              </button>
            </div>
            <div className="hub-recent-list">
              {recent.slice(0, 6).map((p) => {
                const name = p.split(/[\\/]/).pop() || p
                const dir = p.slice(0, Math.max(0, p.length - name.length - 1))
                return (
                  <button key={p} className="hub-recent-item" onClick={() => onOpenRecent(p)} title={p}>
                    <span className="hub-recent-name">{name}</span>
                    <span className="hub-recent-dir">{dir}</span>
                  </button>
                )
              })}
            </div>
          </section>
        )}
      </div>

      {dragOver && <div className="drop-overlay">释放以打开 PDF 进入编辑</div>}
      {settingsOpen && (
        <div className="modal-backdrop" onMouseDown={() => setSettingsOpen(false)}>
          <div className="modal" style={{ width: 'min(420px, 92vw)' }} onMouseDown={(e) => e.stopPropagation()}>
            <h3 style={{ marginTop: 0 }}>偏好设置</h3>
            <div className="tool-fields" style={{ gap: 12 }}>
              <div className="field">
                <span>双击 PDF / 打开最近文件时的默认模式</span>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 6 }}>
                  <label className="field-check">
                    <input
                      type="radio"
                      name="defaultOpenMode"
                      checked={defaultOpenMode === 'read'}
                      onChange={() => onChangeDefaultOpenMode('read')}
                    />
                    <span>
                      <strong>阅读模式</strong>（推荐，默认抓手浏览并收起属性栏，避免误改文字）
                    </span>
                  </label>
                  <label className="field-check">
                    <input
                      type="radio"
                      name="defaultOpenMode"
                      checked={defaultOpenMode === 'edit'}
                      onChange={() => onChangeDefaultOpenMode('edit')}
                    />
                    <span>
                      <strong>编辑模式</strong>（直接启用选择/改字工具并展开属性栏）
                    </span>
                  </label>
                </div>
              </div>
              <div className="field">
                <span>外观主题</span>
                <div style={{ marginTop: 6 }}>
                  <button type="button" className="theme-toggle-btn" onClick={onToggleTheme}>
                    {theme === 'dark' ? <SunIcon size={13} /> : <MoonIcon size={13} />}
                    <span>当前：{theme === 'dark' ? '黑夜模式' : '浅色模式'}（点击切换）</span>
                  </button>
                </div>
              </div>
            </div>
            <div className="modal-actions">
              <button className="primary" onClick={() => setSettingsOpen(false)}>
                完成
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
