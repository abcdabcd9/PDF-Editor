import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react'
import {
  WORK_MODES,
  type DocumentFont,
  type EditTextRequest,
  type ElementPayload,
  type LibreOfficeStatus,
  type OpenedFile,
  type PageOp,
  type ParseTextResult,
  type PdfMetadata,
  type PreprocessOptions,
  type Result,
  type SearchMatch,
  type SecurityOptions,
  type SidecarStatus,
  type SystemFont,
  type TextSpan,
  type UpdateStatus,
  type WorkMode
} from '@shared/ipc'
import { currentBytes, initialState, isDirty, makeTab, reducer, type DocTab } from './store'
import { renderPageToBlob, toPngBytes, usePdfDoc } from './pdf'
import Thumbnails from './components/Thumbnails'
import Viewer from './components/Viewer'
import Dialogs, { type DialogResult, type DialogState } from './components/Dialogs'
import InspectorPanel, { type LastEditInfo } from './components/InspectorPanel'
import EditDialogs, { type EditDialogState } from './components/EditDialogs'
import P3Dialogs, { type P3DialogState } from './components/P3Dialogs'
import HomeHub, { type HubToolId } from './components/HomeHub'
import { DEFAULT_SETTINGS, DEFAULT_SHORTCUTS, type AppSettings } from './components/SettingsModal'
import StandaloneToolModal from './components/StandaloneToolModal'
import FlowEditorModal from './components/FlowEditorModal'
import CertModal from './components/CertModal'
import PrintModal from './components/PrintModal'
import StampLibraryModal from './components/StampLibraryModal'
import AnnotationsModal from './components/AnnotationsModal'
import MacroModal, { type MacroRecipe } from './components/MacroModal'
import CompareModal from './components/CompareModal'
import { modKeyLabel, fmtShortcut } from './platform'
import type { EditTool } from './components/TextOverlay'
import {
  CompressIcon,
  CopyIcon,
  CursorIcon,
  ExtractIcon,
  FileCodeIcon,
  FileDocIcon,
  FileInputIcon,
  FileOverwriteIcon,
  FilePlusIcon,
  FileTextIcon,
  FolderOpenIcon,
  GlobeIcon,
  HandIcon,
  HeaderFooterIcon,
  HighlightIcon,
  HomeIcon,
  ImageExportIcon,
  ImageIcon,
  InfoIcon,
  LockIcon,
  MergeIcon,
  MoveIcon,
  NoteIcon,
  PenIcon,
  RedactIcon,
  RedoIcon,
  Rotate180Icon,
  RotateLeftIcon,
  RotateRightIcon,
  SaveIcon,
  ScanTextIcon,
  SearchIcon,
  ShiftLinesIcon,
  SidebarIcon,
  SparklesIcon,
  SplitIcon,
  TextIcon,
  TrashIcon,
  UndoIcon,
  WatermarkIcon,
  ZoomInIcon,
  ZoomOutIcon
} from './components/Icons'

const MODE_HINTS: Record<WorkMode, string> = {
  编辑: '',
  页面: '',
  转换: '',
  OCR与脱敏: '',
  安全与导出: ''
}

/** 按阅读顺序（先按行 y，再按列 x）拼接选中文字 */
function formatSpansAsText(spans: TextSpan[]): string {
  if (spans.length === 0) return ''
  const sorted = [...spans].sort((a, b) => {
    const ay = (a.bbox[1] + a.bbox[3]) / 2
    const by = (b.bbox[1] + b.bbox[3]) / 2
    const tol = Math.max(4, Math.min(a.bbox[3] - a.bbox[1], b.bbox[3] - b.bbox[1]) * 0.5)
    if (Math.abs(ay - by) > tol) return ay - by
    return a.bbox[0] - b.bbox[0]
  })
  const lines: TextSpan[][] = []
  for (const s of sorted) {
    const lastLine = lines[lines.length - 1]
    if (!lastLine) {
      lines.push([s])
      continue
    }
    const ref = lastLine[lastLine.length - 1]
    const ay = (ref.bbox[1] + ref.bbox[3]) / 2
    const by = (s.bbox[1] + s.bbox[3]) / 2
    const tol = Math.max(4, Math.min(ref.bbox[3] - ref.bbox[1], s.bbox[3] - s.bbox[1]) * 0.5)
    if (Math.abs(ay - by) <= tol) lastLine.push(s)
    else lines.push([s])
  }
  return lines
    .map((line) => {
      line.sort((a, b) => a.bbox[0] - b.bbox[0])
      let out = ''
      for (let i = 0; i < line.length; i++) {
        const cur = line[i]
        if (i > 0) {
          const prev = line[i - 1]
          const gap = cur.bbox[0] - prev.bbox[2]
          const threshold = Math.max(2, Math.min(prev.size || 10, cur.size || 10) * 0.35)
          if (gap > threshold && !/\s$/.test(out) && !/^\s/.test(cur.text)) {
            out += ' '
          }
        }
        out += cur.text
      }
      return out
    })
    .join('\n')
}

/** 按行合并选中文本的包围盒，避免跨行高光把整片空白涂色 */
function mergeSpansToLineBboxes(spans: TextSpan[]): [number, number, number, number][] {
  if (spans.length === 0) return []
  const sorted = [...spans].sort((a, b) => {
    const ay = (a.bbox[1] + a.bbox[3]) / 2
    const by = (b.bbox[1] + b.bbox[3]) / 2
    const tol = Math.max(4, Math.min(a.bbox[3] - a.bbox[1], b.bbox[3] - b.bbox[1]) * 0.5)
    if (Math.abs(ay - by) > tol) return ay - by
    return a.bbox[0] - b.bbox[0]
  })
  const boxes: [number, number, number, number][] = []
  for (const s of sorted) {
    const [x0, y0, x1, y1] = s.bbox
    const last = boxes[boxes.length - 1]
    if (!last) {
      boxes.push([x0, y0, x1, y1])
      continue
    }
    const ay = (last[1] + last[3]) / 2
    const by = (y0 + y1) / 2
    const tol = Math.max(4, Math.min(last[3] - last[1], y1 - y0) * 0.5)
    const gap = x0 - last[2]
    if (Math.abs(ay - by) <= tol && gap < 18) {
      last[0] = Math.min(last[0], x0)
      last[1] = Math.min(last[1], y0)
      last[2] = Math.max(last[2], x1)
      last[3] = Math.max(last[3], y1)
    } else {
      boxes.push([x0, y0, x1, y1])
    }
  }
  return boxes
}

const stem = (name: string): string => name.replace(/\.pdf$/i, '')
const ZOOMS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3]

type Notice = { text: string; kind: 'info' | 'error' } | null

export default function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      return localStorage.getItem('ues-pdf:theme') === 'dark' ? 'dark' : 'light'
    } catch {
      return 'light'
    }
  })
  useEffect(() => {
    document.documentElement.dataset.theme = theme
    try {
      localStorage.setItem('ues-pdf:theme', theme)
    } catch {
      /* ignore */
    }
  }, [theme])
  const toggleTheme = (): void => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))
  const [appVersion, setAppVersion] = useState('0.2.4')
  const [settings, setSettings] = useState<AppSettings>(() => {
    try {
      const raw = localStorage.getItem('ues-pdf:settings:v1')
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<AppSettings>
        return {
          ...DEFAULT_SETTINGS,
          ...parsed,
          shortcuts: { ...DEFAULT_SHORTCUTS, ...(parsed.shortcuts ?? {}) }
        }
      }
      const legacyMode = localStorage.getItem('ues-pdf:defaultOpenMode')
      return {
        ...DEFAULT_SETTINGS,
        defaultOpenMode: legacyMode === 'edit' ? 'edit' : 'read'
      }
    } catch {
      return DEFAULT_SETTINGS
    }
  })
  const updateSettings = (patch: Partial<AppSettings>): void => {
    setSettings((prev) => {
      const next: AppSettings = {
        ...prev,
        ...patch,
        shortcuts: patch.shortcuts ? { ...prev.shortcuts, ...patch.shortcuts } : prev.shortcuts
      }
      try {
        localStorage.setItem('ues-pdf:settings:v1', JSON.stringify(next))
      } catch {
        /* ignore */
      }
      return next
    })
  }
  useEffect(() => {
    void window.api.getVersion().then((v) => v && setAppVersion(v)).catch(() => undefined)
  }, [])
  useEffect(() => {
    document.documentElement.dataset.density = settings.density
  }, [settings.density])
  const applyOpenMode = (override?: 'read' | 'edit'): void => {
    const target = override ?? settings.defaultOpenMode
    setMode('编辑')
    setScale(settings.defaultZoom)
    setShowSidebar(settings.showSidebarByDefault)
    if (target === 'read') {
      setEditTool('select')
      setShowInspector(false)
    } else {
      setEditTool('select')
      setShowInspector(true)
    }
    setView('editor')
  }

  const [view, setView] = useState<'home' | 'editor'>('home')
  const [activeHubTool, setActiveHubTool] = useState<HubToolId | null>(null)
  const [flowOpen, setFlowOpen] = useState(false)
  const [certOpen, setCertOpen] = useState(false)
  const [certStandalone, setCertStandalone] = useState(false)
  const [pickedSigBox, setPickedSigBox] = useState<{
    pageIndex: number
    box: [number, number, number, number]
    pageW: number
    pageH: number
  } | null>(null)
  const [certPickingBox, setCertPickingBox] = useState(false)
  const [printOpen, setPrintOpen] = useState(false)
  const [stampOpen, setStampOpen] = useState(false)
  const [annotsOpen, setAnnotsOpen] = useState(false)
  const [macroOpen, setMacroOpen] = useState(false)
  const [compareOpen, setCompareOpen] = useState(false)
  const [highlightFontName, setHighlightFontName] = useState<string | null>(null)
  const [viewMode, setViewMode] = useState<'continuous' | 'dual'>('continuous')
  const [inkColor, setInkColor] = useState('#e6331a')
  const [inkWidth, setInkWidth] = useState(2.5)
  const [mode, setMode] = useState<WorkMode>('编辑')
  const [sidecar, setSidecar] = useState<SidecarStatus | null>(null)
  const [updateStatus, setUpdateStatus] = useState<UpdateStatus>({ state: 'idle' })
  const [state, dispatch] = useReducer(reducer, initialState)
  const [notice, setNotice] = useState<Notice>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [dialog, setDialog] = useState<DialogState>(null)
  const [recent, setRecent] = useState<string[]>([])
  const [scale, setScale] = useState(1)
  const [page, setPage] = useState(0)
  const [jump, setJump] = useState<{ page: number; nonce: number } | null>(null)
  const [dragOver, setDragOver] = useState(false)
  const [showSidebar, setShowSidebar] = useState(true)
  const [showInspector, setShowInspector] = useState(true)
  const [sidebarWidth, setSidebarWidth] = useState(150)
  const [inspectorWidth, setInspectorWidth] = useState(304)
  const [parseCache, setParseCache] = useState<Record<string, ParseTextResult>>({})
  const [parseLoading, setParseLoading] = useState(false)
  const [parseError, setParseError] = useState<string | null>(null)
  const [spanSel, setSpanSel] = useState<{ page: number; ids: string[]; byPage?: Record<number, string[]> }>({
    page: 0,
    ids: [],
    byPage: {}
  })
  const [editTool, setEditTool] = useState<EditTool>('select')
  const [textMenu, setTextMenu] = useState<{
    clientX: number
    clientY: number
    pageIndex: number
    pdfX: number
    pdfY: number
    spans: TextSpan[]
    selectedText?: string
    selectedBboxes?: [number, number, number, number][]
    hitHighlight?: { x: number; y: number }
  } | null>(null)
  const [editDialog, setEditDialog] = useState<EditDialogState>(null)
  const [p3Dialog, setP3Dialog] = useState<P3DialogState>(null)
  const [redactMode, setRedactMode] = useState(false)
  const [loStatus, setLoStatus] = useState<LibreOfficeStatus | null>(null)
  const [fonts, setFonts] = useState<SystemFont[]>([])
  const [docFonts, setDocFonts] = useState<DocumentFont[]>([])
  const [recentColors, setRecentColors] = useState<string[]>([
    '#000000',
    '#1f2328',
    '#cf222e',
    '#0969da',
    '#1a7f37'
  ])
  const [searchOpen, setSearchOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [searchMatches, setSearchMatches] = useState<SearchMatch[]>([])
  const [activeMatchIdx, setActiveMatchIdx] = useState(0)
  const searchInputRef = useRef<HTMLInputElement>(null)
  const [lastEdit, setLastEdit] = useState<LastEditInfo | null>(null)

  const addRecentColor = useCallback((c: string): void => {
    const hex = c.toLowerCase()
    setRecentColors((prev) => [hex, ...prev.filter((x) => x !== hex)].slice(0, 8))
  }, [])

  const invalidateTabCache = useCallback((tabId: string): void => {
    setParseCache((prev) => {
      const next: Record<string, ParseTextResult> = {}
      const pfx = `${tabId}:`
      for (const [k, v] of Object.entries(prev)) {
        if (!k.startsWith(pfx)) next[k] = v
      }
      return next
    })
  }, [])

  const tab: DocTab | null = useMemo(
    () => state.tabs.find((t) => t.id === state.activeId) ?? null,
    [state]
  )
  const bytes = tab ? currentBytes(tab) : null
  const { doc, error: docError } = usePdfDoc(bytes)
  const pageCount = doc?.numPages ?? 0
  const selected = tab?.selected ?? []

  const info = (text: string): void => setNotice({ text, kind: 'info' })
  const fail = (text: string): void => setNotice({ text, kind: 'error' })

  useEffect(() => {
    window.api.getSidecarStatus().then(setSidecar)
    window.api.recentList().then(setRecent)
    window.api.getLibreOfficeStatus().then(setLoStatus)
    return window.api.onSidecarStatusChange(setSidecar)
  }, [])
  useEffect(() => {
    const offUpdate = window.api.onUpdateStatusChange(setUpdateStatus)
    const offExternal = window.api.onExternalOpenFiles((paths) => {
      void (async () => {
        for (const p of paths) await openPath(p)
        applyOpenMode()
      })()
    })
    void window.api.consumePendingOpenFiles().then((paths) => {
      if (paths.length > 0) {
        void (async () => {
          for (const p of paths) await openPath(p)
          applyOpenMode()
        })()
      }
    })
    return () => {
      offUpdate()
      offExternal()
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    setPage(0)
    setSpanSel({ page: 0, ids: [] })
    setNotice(null)
    setHighlightFontName(null)
  }, [state.activeId])
  useEffect(() => {
    if (!notice) return
    const ms = notice.kind === 'error' ? 6000 : 4000
    const timer = window.setTimeout(() => setNotice(null), ms)
    return () => window.clearTimeout(timer)
  }, [notice])
  // 静默防抖草稿自动保存：修改后 1s 自动落盘，退出无需弹窗，下次启动自动无损恢复
  useEffect(() => {
    if (!tab || !bytes) return
    const draftKey = tab.path || tab.name || tab.id
    if (!isDirty(tab)) {
      void window.api.clearDraft(draftKey)
      return
    }
    const timer = window.setTimeout(() => {
      void window.api.saveDraft({ key: draftKey, name: tab.name, path: tab.path }, bytes)
    }, 1000)
    return () => window.clearTimeout(timer)
  }, [tab?.id, tab?.index, tab?.savedIndex, tab?.path, tab?.name, bytes])
  // 启动时自动恢复上次未保存的草稿（仅执行一次）
  const draftRestoredRef = useRef(false)
  useEffect(() => {
    if (draftRestoredRef.current) return
    draftRestoredRef.current = true
    void window.api.loadDrafts().then((r) => {
      if (!r.ok || r.data.length === 0) return
      const latest = r.data[0]
      dispatch({ type: 'open', tab: makeTab(latest.name, latest.path, latest.bytes, false) })
      setView('editor')
      info(`已自动恢复上次未保存的修改：${latest.name}`)
    })
  }, [])
  useEffect(() => {
    const onPrintKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p') {
        if (!bytes) return
        e.preventDefault()
        setPrintOpen(true)
      }
    }
    window.addEventListener('keydown', onPrintKey)
    return () => window.removeEventListener('keydown', onPrintKey)
  }, [bytes])
  useEffect(() => {
    if (docError) fail(`预览失败：${docError}`)
  }, [docError])

  const cachePrefix = tab ? `${tab.id}:${tab.index}:` : ''
  const currentParsed = tab ? parseCache[`${cachePrefix}${page}`] ?? null : null
  const parsedPagesForDoc = useMemo(() => {
    const out: Record<number, ParseTextResult> = {}
    if (!tab) return out
    for (const [k, v] of Object.entries(parseCache)) {
      if (k.startsWith(cachePrefix)) out[v.pageIndex] = v
    }
    return out
  }, [parseCache, cachePrefix, tab])

  const parsePage = useCallback(
    async (pageIdx: number, force = false): Promise<void> => {
      if (!tab || !bytes || sidecar?.state !== 'running') return
      const key = `${tab.id}:${tab.index}:${pageIdx}`
      if (!force && parseCache[key]) return
      setParseLoading(true)
      setParseError(null)
      const r = await window.api.parsePageText(bytes, pageIdx)
      setParseLoading(false)
      if (r.ok) {
        setParseCache((prev) => ({ ...prev, [key]: r.data }))
      } else {
        setParseError(r.error)
      }
    },
    [tab, bytes, sidecar?.state, parseCache]
  )

  // 进入编辑模式或翻页时自动解析当前页（只读）
  useEffect(() => {
    if (mode === '编辑' && tab && doc && sidecar?.state === 'running') {
      void parsePage(page)
    }
  }, [mode, page, tab?.id, tab?.index, doc, sidecar?.state]) // eslint-disable-line react-hooks/exhaustive-deps

  // Sidecar 就绪时加载系统字体列表
  useEffect(() => {
    if (sidecar?.state === 'running' && fonts.length === 0) {
      void window.api.listSystemFonts().then((r) => {
        if (r.ok) setFonts(r.data)
      })
    }
  }, [sidecar?.state, fonts.length])

  // 文档打开或切换时自动识别本文件正在使用的字体（不在每次小编辑后重复全量扫描所有页面）
  useEffect(() => {
    if (!tab || !bytes || sidecar?.state !== 'running') {
      setDocFonts([])
      return
    }
    let alive = true
    void window.api.listDocumentFonts(bytes).then((r) => {
      if (alive && r.ok) setDocFonts(r.data)
    })
    return () => {
      alive = false
    }
  }, [tab?.id, sidecar?.state]) // eslint-disable-line react-hooks/exhaustive-deps

  const runSearch = useCallback(
    async (q: string): Promise<void> => {
      if (!bytes || sidecar?.state !== 'running' || !q.trim()) {
        setSearchMatches([])
        setActiveMatchIdx(0)
        return
      }
      const r = await window.api.searchText(bytes, q)
      if (!r.ok) {
        fail(r.error)
        return
      }
      setSearchMatches(r.data)
      setActiveMatchIdx(0)
      if (r.data.length > 0) jumpTo(r.data[0].pageIndex)
      else info(`未找到“${q}”`)
    },
    [bytes, sidecar?.state] // eslint-disable-line react-hooks/exhaustive-deps
  )

  const stepSearch = (dir: 1 | -1): void => {
    if (searchMatches.length === 0) return
    const next = (activeMatchIdx + dir + searchMatches.length) % searchMatches.length
    setActiveMatchIdx(next)
    jumpTo(searchMatches[next].pageIndex)
  }

  const nudgeOrErase = (spans: TextSpan[], dx: number, dy: number, eraseOnly = false): Promise<void> =>
    guard(eraseOnly ? '擦除文字' : '微调位置', async () => {
      if (!tab || !bytes) return
      if (eraseOnly && Object.keys(selectedSpanByPage).length > 1) {
        let cur = bytes
        let erasedPages = 0
        for (const [pgStr, idSet] of Object.entries(selectedSpanByPage)) {
          const pg = Number(pgStr)
          const parsedPg = parsedPagesForDoc[pg]
          if (!parsedPg || idSet.size === 0) continue
          const pgSpans = parsedPg.spans.filter((s) => idSet.has(s.id))
          if (pgSpans.length === 0) continue
          const outMulti = unwrap(
            await window.api.addElement(cur, {
              type: 'nudgeSpans',
              pageIndex: pg,
              spans: pgSpans,
              dx: 0,
              dy: 0,
              eraseOnly: true
            })
          )
          if (!outMulti) return
          cur = outMulti
          erasedPages++
        }
        setSpanSel({ page, ids: [], byPage: {} })
        invalidateTabCache(tab.id)
        dispatch({ type: 'push', id: tab.id, bytes: cur })
        info(`已跨 ${erasedPages} 页批量擦除选中文字（可撤销）`)
        return
      }
      const out = unwrap(
        await window.api.addElement(bytes, {
          type: 'nudgeSpans',
          pageIndex: page,
          spans,
          dx,
          dy,
          eraseOnly
        })
      )
      if (!out) return
      if (eraseOnly) {
        setSpanSel({ page, ids: [], byPage: {} })
        invalidateTabCache(tab.id)
        dispatch({ type: 'push', id: tab.id, bytes: out })
        info('已擦除选中文字（可撤销）')
        return
      }
      // 保留选中框与即时坐标偏移，支持连续按方向键微调而无需重新点选
      const movedIds = new Set(spans.map((s) => s.id))
      const nextIndex = tab.index + 1
      const curPage = parseCache[`${tab.id}:${tab.index}:${page}`]
      if (curPage) {
        const updated: ParseTextResult = {
          ...curPage,
          spans: curPage.spans.map((s) =>
            movedIds.has(s.id)
              ? {
                  ...s,
                  bbox: [s.bbox[0] + dx, s.bbox[1] + dy, s.bbox[2] + dx, s.bbox[3] + dy],
                  origin: [s.origin[0] + dx, s.origin[1] + dy]
                }
              : s
          )
        }
        setParseCache((prev) => {
          const next: Record<string, ParseTextResult> = {}
          const pfx = `${tab.id}:`
          for (const [k, v] of Object.entries(prev)) {
            if (!k.startsWith(pfx)) next[k] = v
          }
          next[`${tab.id}:${nextIndex}:${page}`] = updated
          return next
        })
      } else {
        invalidateTabCache(tab.id)
      }
      dispatch({ type: 'push', id: tab.id, bytes: out })
      info(`已微调 (${dx >= 0 ? '+' : ''}${dx}, ${dy >= 0 ? '+' : ''}${dy}) pt，可继续按方向键`)
    })

  const startResizeSidebar = (e: React.MouseEvent): void => {
    e.preventDefault()
    const startX = e.clientX
    const startW = sidebarWidth
    const onMove = (ev: MouseEvent): void => {
      setSidebarWidth(Math.max(100, Math.min(360, startW + (ev.clientX - startX))))
    }
    const onUp = (): void => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  }

  const startResizeInspector = (e: React.MouseEvent): void => {
    e.preventDefault()
    const startX = e.clientX
    const startW = inspectorWidth
    const onMove = (ev: MouseEvent): void => {
      setInspectorWidth(Math.max(256, Math.min(480, startW - (ev.clientX - startX))))
    }
    const onUp = (): void => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  }

  // P3 动作
  const handleRunOcr = (pages: number[] | 'all', dpi: number): Promise<void> =>
    guard('本地 OCR 识别', async () => {
      if (!tab || !bytes) return
      const res = unwrap(await window.api.runOcr(bytes, pages, dpi))
      if (!res) return
      invalidateTabCache(tab.id)
      dispatch({ type: 'push', id: tab.id, bytes: res.bytes })
      info(
        `OCR 完成：识别 ${res.pagesProcessed} 页 / ${res.linesDetected} 行（平均置信度 ${(res.avgConfidence * 100).toFixed(1)}%）`
      )
    })

  const handleRunPreprocess = (opts: PreprocessOptions): Promise<void> =>
    guard('扫描件预处理', async () => {
      if (!tab || !bytes) return
      const out = unwrap(await window.api.preprocessPdf(bytes, opts))
      if (!out) return
      invalidateTabCache(tab.id)
      dispatch({ type: 'push', id: tab.id, bytes: out })
      info('已完成扫描件预处理（可撤销）')
    })

  const handleRedactBox = (pageIndex: number, bbox: [number, number, number, number]): Promise<void> =>
    guard('涂黑脱敏', async () => {
      if (!tab || !bytes) return
      const out = unwrap(await window.api.redactPdf(bytes, pageIndex, [bbox], '#000000'))
      if (!out) return
      invalidateTabCache(tab.id)
      dispatch({ type: 'push', id: tab.id, bytes: out })
      info(`已永久涂黑脱敏（保存前可 ${modKeyLabel()}Z 撤销）`)
    })

  const handleSecurity = (opts: SecurityOptions): Promise<void> =>
    guard(opts.mode === 'encrypt' ? '加密导出' : '解密', async () => {
      if (!tab || !bytes) return
      const out = unwrap(await window.api.applySecurity(bytes, opts))
      if (!out) return
      if (opts.mode === 'encrypt') {
        const saved = unwrap(await window.api.saveAs(out, `${stem(tab.name)}_已加密.pdf`))
        if (saved) info(`已导出加密副本：${saved.path}`)
      } else {
        invalidateTabCache(tab.id)
        dispatch({ type: 'push', id: tab.id, bytes: out })
        info('已移除密码（可另存为副本）')
      }
    })

  const handleCompress = (level: 'low' | 'medium' | 'high'): Promise<void> =>
    guard('体积压缩', async () => {
      if (!tab || !bytes) return
      const res = unwrap(await window.api.compressPdf(bytes, level))
      if (!res) return
      invalidateTabCache(tab.id)
      dispatch({ type: 'push', id: tab.id, bytes: res.bytes })
      const pct = res.origSize > 0 ? (((res.origSize - res.newSize) / res.origSize) * 100).toFixed(1) : '0'
      info(
        `压缩完成：${(res.origSize / 1024).toFixed(1)}KB → ${(res.newSize / 1024).toFixed(1)}KB（节省 ${pct}%，重压缩 ${res.imagesCompressed} 张图片）`
      )
    })

  const openMetadataDialog = (): Promise<void> =>
    guard('读取元数据', async () => {
      if (!bytes) return
      const meta = unwrap(await window.api.readMetadata(bytes))
      if (meta) setP3Dialog({ kind: 'metadata', meta })
    })

  const handleSaveMetadata = (meta: Partial<PdfMetadata>): Promise<void> =>
    guard('写入元数据', async () => {
      if (!tab || !bytes) return
      const out = unwrap(await window.api.writeMetadata(bytes, meta))
      if (!out) return
      invalidateTabCache(tab.id)
      dispatch({ type: 'push', id: tab.id, bytes: out })
      info(meta.clearAll ? '已清空元数据与隐藏信息（可撤销）' : '已更新元数据（可撤销）')
    })

  const handleOfficeToPdf = (): Promise<void> =>
    guard('Office 转 PDF', async () => {
      const f = unwrap(await window.api.convertOfficeToPdf())
      if (f) {
        dispatch({ type: 'open', tab: makeTab(f.name, null, f.bytes, false) })
        info(`已转换为 PDF：${f.name}（未保存）`)
      }
    })

  const handlePdfToDocx = (): Promise<void> =>
    guard('PDF 转 Word', async () => {
      if (!tab || !bytes) return
      const r = unwrap(await window.api.convertPdfToDocx(bytes, tab.name))
      if (r) info(`已导出 Word：${r.path}`)
    })

  const handleExportText = (fmt: 'txt' | 'md' | 'html'): Promise<void> =>
    guard(`导出 ${fmt.toUpperCase()}`, async () => {
      if (!tab || !bytes) return
      const r = unwrap(await window.api.exportText(bytes, fmt, stem(tab.name)))
      if (r) info(`已导出 ${fmt.toUpperCase()}：${r.path}`)
    })

  const applyTextEdit = (req: EditTextRequest): Promise<void> =>
    guard('原位编辑', async () => {
      if (!tab || !bytes) return
      const res = unwrap(await window.api.editText(bytes, req))
      if (!res) return
      setLastEdit({
        strategyUsed: res.strategyUsed,
        fallbackUsed: res.fallbackUsed,
        fallbackReason: res.fallbackReason,
        fontUsed: res.fontUsed
      })
      setSpanSel({ page: req.pageIndex, ids: [] })
      invalidateTabCache(tab.id)
      dispatch({ type: 'push', id: tab.id, bytes: res.bytes })
      info(
        res.fallbackUsed
          ? `已应用修改（策略 B 兜底重绘 · ${res.fontUsed}）`
          : `已应用修改（策略 A 原字体替换 · ${res.fontUsed}）`
      )
    })

  const applyElement = (
    payload: ElementPayload,
    image?: { name: string; mime: string; bytes: Uint8Array }
  ): Promise<void> =>
    guard('添加元素', async () => {
      if (!tab || !bytes) return
      const out = unwrap(await window.api.addElement(bytes, payload, image))
      if (!out) return
      invalidateTabCache(tab.id)
      dispatch({ type: 'push', id: tab.id, bytes: out })
      info('已写入新元素（可撤销）')
    })

  const insertImageElement = (): Promise<void> =>
    guard('插入图片', async () => {
      if (!tab || !bytes) return
      const raws = unwrap(await window.api.pickImages())
      if (!raws || raws.length === 0) return
      const im = raws[0]
      const img =
        im.mime === 'image/jpeg' || im.mime === 'image/png'
          ? im
          : { name: im.name, mime: 'image/png', bytes: await toPngBytes(im.bytes, im.mime) }
      // 若当前选有单个文本框，可用其位置/尺寸；否则放在页面左上安全区域
      const target = selectedSpans[0]
      const x = target ? target.bbox[0] : 40
      const y = target ? target.bbox[1] : 40
      const width = target ? Math.max(80, target.bbox[2] - target.bbox[0]) : 180
      const height = target ? Math.max(60, target.bbox[3] - target.bbox[1]) : 135
      await applyElement(
        {
          type: 'image',
          pageIndex: page,
          x,
          y,
          width,
          height,
          keepAspect: true
        },
        img
      )
    })

  const selectedSpanByPage = useMemo(() => {
    const out: Record<number, Set<string>> = {}
    if (spanSel.byPage) {
      for (const [pg, arr] of Object.entries(spanSel.byPage)) {
        if (arr.length > 0) out[Number(pg)] = new Set(arr)
      }
    }
    if (spanSel.ids.length > 0) {
      out[spanSel.page] = new Set(spanSel.ids)
    }
    return out
  }, [spanSel])

  const selectedSpanIdSet = useMemo(() => new Set(spanSel.ids), [spanSel.ids])
  const selectedSpans: TextSpan[] = useMemo(() => {
    const p = parsedPagesForDoc[spanSel.page]
    if (!p || spanSel.ids.length === 0) return []
    return p.spans.filter((s) => selectedSpanIdSet.has(s.id))
  }, [parsedPagesForDoc, spanSel.page, spanSel.ids.length, selectedSpanIdSet])

  const onSelectSpans = useCallback((pageIndex: number, ids: string[], add: boolean): void => {
    setSpanSel((prev) => {
      if (!add) return { page: pageIndex, ids, byPage: ids.length ? { [pageIndex]: ids } : {} }
      // 跨页累积选区：支持按住 Ctrl/Shift 在不同页同时框选或点选
      const nextByPage: Record<number, string[]> = { ...(prev.byPage ?? {}) }
      const existing = new Set(nextByPage[pageIndex] ?? (prev.page === pageIndex ? prev.ids : []))
      for (const id of ids) {
        if (existing.has(id) && ids.length === 1) existing.delete(id)
        else existing.add(id)
      }
      const nextIds = [...existing]
      if (nextIds.length > 0) nextByPage[pageIndex] = nextIds
      else delete nextByPage[pageIndex]
      return { page: pageIndex, ids: nextIds, byPage: nextByPage }
    })
  }, [])

  // 顶栏/工具栏在窄窗口横向溢出时：彻底禁用滚轮滚动，改为鼠标悬停在左右边缘自动平滑移动
  useEffect(() => {
    let activeBar: HTMLElement | null = null
    let velocity = 0
    let rafId = 0

    const stop = (): void => {
      activeBar = null
      velocity = 0
      if (rafId) {
        window.cancelAnimationFrame(rafId)
        rafId = 0
      }
    }

    const tick = (): void => {
      if (activeBar && velocity !== 0) {
        const maxScroll = Math.max(0, activeBar.scrollWidth - activeBar.clientWidth)
        const next = Math.max(0, Math.min(maxScroll, activeBar.scrollLeft + velocity))
        activeBar.scrollLeft = next
        if ((velocity < 0 && next <= 0) || (velocity > 0 && next >= maxScroll)) {
          stop()
          return
        }
        rafId = window.requestAnimationFrame(tick)
      } else {
        rafId = 0
      }
    }

    const onMove = (e: MouseEvent): void => {
      const bars = document.querySelectorAll<HTMLElement>('.tabs, .doc-tabs, .toolbar-row')
      let matched: HTMLElement | null = null
      let nextVel = 0
      const edge = 64

      for (const bar of bars) {
        const maxScroll = bar.scrollWidth - bar.clientWidth
        if (maxScroll <= 1) continue
        const r = bar.getBoundingClientRect()
        if (e.clientY < r.top || e.clientY > r.bottom || e.clientX < r.left || e.clientX > r.right) {
          continue
        }
        if (e.clientX >= r.right - edge && bar.scrollLeft < maxScroll - 0.5) {
          const ratio = Math.min(1, (e.clientX - (r.right - edge)) / edge)
          matched = bar
          nextVel = 2.5 + ratio * 7
          break
        }
        if (e.clientX <= r.left + edge && bar.scrollLeft > 0.5) {
          const ratio = Math.min(1, (r.left + edge - e.clientX) / edge)
          matched = bar
          nextVel = -(2.5 + ratio * 7)
          break
        }
      }

      if (matched && nextVel !== 0) {
        activeBar = matched
        velocity = nextVel
        if (!rafId) rafId = window.requestAnimationFrame(tick)
      } else {
        stop()
      }
    }

    const onWheelBlock = (e: WheelEvent): void => {
      const target = e.target as HTMLElement | null
      if (target?.closest?.('.tabs, .doc-tabs, .toolbar-row')) {
        e.preventDefault()
      }
    }

    window.addEventListener('mousemove', onMove)
    window.addEventListener('wheel', onWheelBlock, { passive: false })
    window.addEventListener('mouseleave', stop)
    window.addEventListener('blur', stop)
    return () => {
      stop()
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('wheel', onWheelBlock)
      window.removeEventListener('mouseleave', stop)
      window.removeEventListener('blur', stop)
    }
  }, [])

  // 点击外部或外部滚动时关闭选字右键菜单（忽略菜单自身内部滚动，防止小窗口下滚动菜单即关闭）
  useEffect(() => {
    if (!textMenu) return
    const close = (): void => setTextMenu(null)
    const onScroll = (e: Event): void => {
      const target = e.target as HTMLElement | null
      if (target?.closest?.('.text-context-menu')) return
      setTextMenu(null)
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setTextMenu(null)
    }
    window.addEventListener('mousedown', close)
    window.addEventListener('keydown', onKey)
    window.addEventListener('scroll', onScroll, true)
    return () => {
      window.removeEventListener('mousedown', close)
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('scroll', onScroll, true)
    }
  }, [textMenu])

  const copyPlainText = async (text: string): Promise<void> => {
    if (!text) {
      info('当前未选中可复制的文字')
      return
    }
    try {
      await navigator.clipboard.writeText(text)
      info(`已复制 ${text.length} 个字符`)
    } catch {
      const ta = document.createElement('textarea')
      ta.value = text
      ta.style.position = 'fixed'
      ta.style.opacity = '0'
      document.body.appendChild(ta)
      ta.select()
      const ok = document.execCommand('copy')
      document.body.removeChild(ta)
      if (ok) info(`已复制 ${text.length} 个字符`)
      else fail('复制失败，请检查剪贴板权限')
    }
  }

  const copySpansText = async (spans: TextSpan[]): Promise<void> => {
    await copyPlainText(formatSpansAsText(spans))
  }

  const highlightBboxes = (
    pageIndex: number,
    bboxes: [number, number, number, number][],
    color = '#ffeb3b'
  ): Promise<void> =>
    guard('标记高光', async () => {
      if (!tab || !bytes || bboxes.length === 0) return
      // 合并为单个标准 PDF Highlight（Multiply 正片叠底）批注，黑字清晰不发灰、行间不叠深
      const out = unwrap(
        await window.api.addElement(bytes, {
          type: 'highlight',
          pageIndex,
          bbox: bboxes[0],
          bboxes,
          color,
          opacity: 0.45
        })
      )
      if (!out) return
      invalidateTabCache(tab.id)
      dispatch({ type: 'push', id: tab.id, bytes: out })
      info(`已为选中文字标记高光（${bboxes.length} 处，可撤销）`)
    })

  const highlightSpans = (pageIndex: number, spans: TextSpan[], color = '#ffeb3b'): Promise<void> =>
    highlightBboxes(pageIndex, mergeSpansToLineBboxes(spans), color)

  const deleteHighlightAt = (pageIndex: number, x: number, y: number): Promise<void> =>
    guard('删除高光', async () => {
      if (!tab || !bytes) return
      const out = unwrap(
        await window.api.addElement(bytes, {
          type: 'deleteHighlight',
          pageIndex,
          x,
          y
        })
      )
      if (!out) return
      invalidateTabCache(tab.id)
      dispatch({ type: 'push', id: tab.id, bytes: out })
      info('已删除该处高光（可撤销）')
    })

  const restartSidecar = (): void => {
    void window.api.restartSidecar().then(setSidecar)
  }

  const refreshRecent = (): void => void window.api.recentList().then(setRecent)

  /** 统一处理 Result：失败则提示并返回 undefined */
  const unwrap = <T,>(r: Result<T>): T | undefined => {
    if (r.ok) return r.data
    fail(r.error)
    return undefined
  }

  const openFiles = (files: OpenedFile[]): void => {
    for (const f of files) {
      const existing = f.path ? state.tabs.find((t) => t.path === f.path) : undefined
      if (existing) dispatch({ type: 'activate', id: existing.id })
      else dispatch({ type: 'open', tab: makeTab(f.name, f.path || null, f.bytes, true) })
    }
    if (files.length) refreshRecent()
  }

  const openDialog = async (): Promise<void> => {
    const files = unwrap(await window.api.openPdfDialog())
    if (files) openFiles(files)
  }

  const openPath = async (path: string): Promise<void> => {
    const f = unwrap(await window.api.readPdf(path))
    if (f) openFiles([f])
  }

  const onDrop = async (e: React.DragEvent): Promise<void> => {
    e.preventDefault()
    setDragOver(false)
    const files = Array.from(e.dataTransfer.files)
    const pdfs = files.filter((f) => /\.pdf$/i.test(f.name))
    if (pdfs.length === 0) {
      if (files.length) fail('只能拖入 .pdf 文件')
      return
    }
    for (const f of pdfs) await openPath(window.api.getPathForFile(f))
  }

  const closeTab = (t: DocTab): void => {
    if (isDirty(t) && !window.confirm(`“${t.name}”有未保存的修改，确定关闭吗？`)) return
    dispatch({ type: 'close', id: t.id })
  }

  const guard = async (label: string, fn: () => Promise<void>): Promise<void> => {
    if (busy) return
    setBusy(label)
    try {
      await fn()
    } catch (e) {
      fail((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const runOp = (
    label: string,
    op: PageOp,
    opts: { selectAfter?: number[]; asNewTab?: string; okMsg?: string } = {}
  ): Promise<void> =>
    guard(label, async () => {
      if (!tab || !bytes) return
      const out = unwrap(await window.api.applyOp(bytes, op))
      if (!out) return
      if (opts.asNewTab) {
        dispatch({ type: 'open', tab: makeTab(opts.asNewTab, null, out, false) })
      } else {
        invalidateTabCache(tab.id)
        dispatch({ type: 'push', id: tab.id, bytes: out, selected: opts.selectAfter })
      }
      info(opts.okMsg ?? `${label}完成`)
    })

  const needSel = (): boolean => {
    if (selected.length === 0) {
      info('请先在左侧缩略图中选择页面（Ctrl/Shift 可多选）')
      return false
    }
    return true
  }

  const doMerge = (): Promise<void> =>
    guard('合并', async () => {
      if (!tab || !bytes) return
      const files = unwrap(await window.api.openPdfDialog())
      if (!files || files.length === 0) return
      const out = unwrap(
        await window.api.applyOp(bytes, { type: 'merge', others: files.map((f) => f.bytes) })
      )
      if (!out) return
      dispatch({ type: 'push', id: tab.id, bytes: out })
      info(`已合并 ${files.length} 个文件到当前文档末尾`)
    })

  const doSplit = (spec: Extract<DialogResult, { kind: 'split' }>['spec']): Promise<void> =>
    guard('拆分', async () => {
      if (!tab || !bytes) return
      const r = unwrap(await window.api.splitPdf(bytes, spec, tab.name))
      if (r) info(`已拆分为 ${r.files.length} 个文件：${r.dir}`)
    })

  const doBlank = (r: Extract<DialogResult, { kind: 'blank' }>): Promise<void> => {
    const after =
      r.where === 'start' ? -1 : r.where === 'end' ? pageCount - 1 : selected[selected.length - 1]
    const first = after + 1
    return runOp(
      '插入空白页',
      { type: 'insertBlank', afterIndex: after, count: r.count },
      { selectAfter: Array.from({ length: r.count }, (_, k) => first + k) }
    )
  }

  const doExportImages = (r: Extract<DialogResult, { kind: 'images' }>): Promise<void> =>
    guard('导出图片', async () => {
      if (!tab || !doc) return
      const pages = r.pages === 'selected' ? selected : r.pages
      if (pages.length === 0) {
        info('未选择任何页面')
        return
      }
      const mime = `image/${r.format}` as 'image/png' | 'image/jpeg' | 'image/webp'
      const ext = r.format === 'jpeg' ? 'jpg' : r.format
      const width = String(pageCount).length
      const files: { name: string; bytes: Uint8Array }[] = []
      for (let k = 0; k < pages.length; k++) {
        setBusy(`渲染图片 ${k + 1}/${pages.length}`)
        const p = pages[k]
        files.push({
          name: `${stem(tab.name)}_p${String(p + 1).padStart(width, '0')}.${ext}`,
          bytes: await renderPageToBlob(doc, p, r.scale, mime)
        })
      }
      setBusy('写入文件')
      const res = unwrap(
        await window.api.exportImages({ baseName: stem(tab.name), format: r.format, files })
      )
      if (res) info(`已导出 ${res.count} 张图片：${res.dir}`)
    })

  const doExtractPages = (choice: Extract<DialogResult, { kind: 'pages' }>['pages']): Promise<void> => {
    if (!tab) return Promise.resolve()
    const pages = choice === 'selected' ? selected : choice
    if (pages.length === 0) {
      info('未选择任何页面')
      return Promise.resolve()
    }
    return runOp(
      '提取页面',
      { type: 'extract', pages },
      { asNewTab: `${stem(tab.name)}_提取.pdf`, okMsg: '已提取为新标签页（未保存）' }
    )
  }

  const doImagesToPdf = (): Promise<void> =>
    guard('图片转 PDF', async () => {
      const raws = unwrap(await window.api.pickImages())
      if (!raws || raws.length === 0) return
      const images = []
      for (const im of raws) {
        if (im.mime === 'image/jpeg' || im.mime === 'image/png') images.push(im)
        else
          images.push({
            name: im.name,
            mime: 'image/png',
            bytes: await toPngBytes(im.bytes, im.mime)
          })
      }
      const out = unwrap(await window.api.imagesToPdf(images))
      if (!out) return
      dispatch({ type: 'open', tab: makeTab('图片合并.pdf', null, out, false) })
      info(`已由 ${images.length} 张图片生成 PDF（未保存）`)
    })

  const saveDirect = (): Promise<void> =>
    guard('保存', async () => {
      if (!tab || !bytes) return
      if (!tab.path) {
        const r = unwrap(await window.api.saveAs(bytes, `${stem(tab.name)}.pdf`))
        if (!r) return
        dispatch({ type: 'saved', id: tab.id, path: r.path, name: r.path.split(/[\\/]/).pop() })
        refreshRecent()
        info(`已保存：${r.path}`)
        return
      }
      const ok = unwrap(await window.api.saveFile(tab.path, bytes))
      if (ok) {
        dispatch({ type: 'saved', id: tab.id })
        refreshRecent()
        info(`已保存：${tab.path}`)
      }
    })

  const saveCopy = (): Promise<void> =>
    guard('另存为', async () => {
      if (!tab || !bytes) return
      const r = unwrap(await window.api.saveAs(bytes, `${stem(tab.name)}_副本.pdf`))
      if (!r) return
      if (tab.path === null) {
        dispatch({ type: 'saved', id: tab.id, path: r.path, name: r.path.split(/[\\/]/).pop() })
      } else {
        dispatch({ type: 'saved', id: tab.id })
      }
      refreshRecent()
      info(`已导出副本：${r.path}`)
    })

  const overwriteOriginal = (): Promise<void> =>
    guard('覆盖原文件', async () => {
      if (!tab || !bytes || !tab.path) return
      const ok = unwrap(await window.api.overwrite(tab.path, bytes))
      if (ok) {
        dispatch({ type: 'saved', id: tab.id })
        info('已覆盖原文件')
      }
    })

  const undo = (): void => {
    if (tab) {
      setSpanSel({ page: 0, ids: [] })
      setLastEdit(null)
      dispatch({ type: 'undo', id: tab.id })
    }
  }
  const redo = (): void => {
    if (tab) {
      setSpanSel({ page: 0, ids: [] })
      setLastEdit(null)
      dispatch({ type: 'redo', id: tab.id })
    }
  }

  const jumpTo = useCallback((p: number): void => {
    setJump((j) => ({ page: p, nonce: (j?.nonce ?? 0) + 1 }))
  }, [])

  // 键盘快捷键（用 ref 保存最新处理函数，避免重复绑定）
  const keyHandler = useRef<(e: KeyboardEvent) => void>(() => {})
  keyHandler.current = (e) => {
    const target = e.target as HTMLElement
    const inInput = ['INPUT', 'SELECT', 'TEXTAREA'].includes(target.tagName)
    if (e.key === 'Escape' && certPickingBox) {
      setCertPickingBox(false)
      setEditTool('select')
      setCertOpen(true)
      info('已取消框选签章位置')
      return
    }
    if (e.key === 'Escape' && searchOpen) {
      setSearchOpen(false)
      setSearchMatches([])
      return
    }
    // 选字模式下 Ctrl+C 复制选中文字，Ctrl+A 全选当前页文字
    if (
      !inInput &&
      (e.ctrlKey || e.metaKey) &&
      !e.shiftKey &&
      !e.altKey &&
      mode === '编辑' &&
      editTool === 'select'
    ) {
      if (e.key.toLowerCase() === 'c') {
        const nativeSel = window.getSelection()?.toString() ?? ''
        if (nativeSel.trim()) {
          // 交给浏览器原生复制，或顺手提示
          return
        }
        if (selectedSpans.length > 0) {
          e.preventDefault()
          void copySpansText(selectedSpans)
          return
        }
      }
      if (e.key.toLowerCase() === 'a') {
        const curParsed = parsedPagesForDoc[page]
        if (curParsed && curParsed.spans.length > 0) {
          e.preventDefault()
          onSelectSpans(
            page,
            curParsed.spans.map((s) => s.id),
            false
          )
          info(`已全选第 ${page + 1} 页文字（${curParsed.spans.length} 段）`)
          return
        }
      }
    }
    // 拖动文字模式下方向键微调选中文字（±1pt，Shift ±5pt）；选字与拖动模式下 Delete 擦除
    if (
      !inInput &&
      !(e.ctrlKey || e.metaKey) &&
      mode === '编辑' &&
      selectedSpans.length > 0 &&
      sidecar?.state === 'running' &&
      !busy
    ) {
      if (editTool === 'move') {
        const step = e.shiftKey ? 5 : 1
        if (e.key === 'ArrowUp') {
          e.preventDefault()
          void nudgeOrErase(selectedSpans, 0, -step)
          return
        } else if (e.key === 'ArrowDown') {
          e.preventDefault()
          void nudgeOrErase(selectedSpans, 0, step)
          return
        } else if (e.key === 'ArrowLeft') {
          e.preventDefault()
          void nudgeOrErase(selectedSpans, -step, 0)
          return
        } else if (e.key === 'ArrowRight') {
          e.preventDefault()
          void nudgeOrErase(selectedSpans, step, 0)
          return
        }
      }
      if ((editTool === 'select' || editTool === 'move') && (e.key === 'Delete' || e.key === 'Backspace')) {
        e.preventDefault()
        void nudgeOrErase(selectedSpans, 0, 0, true)
        return
      }
    }
    const matchCombo = (ev: KeyboardEvent, combo: string): boolean => {
      const parts = combo.split('+').map((p) => p.trim().toLowerCase())
      const needCtrl = parts.includes('ctrl') || parts.includes('cmd')
      const needShift = parts.includes('shift')
      const needAlt = parts.includes('alt')
      const keyPart = parts.find((p) => !['ctrl', 'cmd', 'shift', 'alt'].includes(p)) ?? ''
      if (needCtrl !== (ev.ctrlKey || ev.metaKey)) return false
      if (needShift !== ev.shiftKey) return false
      if (needAlt !== ev.altKey) return false
      return ev.key.toLowerCase() === keyPart
    }
    const sc = settings.shortcuts
    if (matchCombo(e, sc.search)) {
      e.preventDefault()
      setSearchOpen(true)
      setTimeout(() => searchInputRef.current?.focus(), 0)
      return
    }
    if (inInput) return
    if (matchCombo(e, sc.home)) {
      e.preventDefault()
      setView((v) => (v === 'home' ? 'editor' : 'home'))
    } else if (matchCombo(e, sc.open)) {
      e.preventDefault()
      void openDialog()
    } else if (matchCombo(e, sc.undo)) {
      e.preventDefault()
      undo()
    } else if (matchCombo(e, sc.redo) || (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'z')) {
      e.preventDefault()
      redo()
    } else if (matchCombo(e, sc.saveAs)) {
      e.preventDefault()
      void saveCopy()
    } else if (matchCombo(e, sc.save)) {
      e.preventDefault()
      void saveDirect()
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'w' && tab) {
      e.preventDefault()
      closeTab(tab)
    }
  }
  useEffect(() => {
    const h = (e: KeyboardEvent): void => keyHandler.current(e)
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [])

  const disabled = !!busy
  const hasDoc = !!tab && !!doc

  const rotate = (angle: 90 | -90 | 180): void => {
    if (needSel()) void runOp('旋转', { type: 'rotate', pages: selected, angle }, { selectAfter: selected })
  }

  const handleSelectHubTool = async (toolId: HubToolId): Promise<void> => {
    if (toolId === 'edit-pdf') {
      const r = await window.api.openPdfDialog()
      if (r.ok && r.data.length > 0) {
        for (const f of r.data) {
          dispatch({ type: 'open', tab: makeTab(f.name, f.path, f.bytes, true) })
        }
        setMode('编辑')
        setView('editor')
        void refreshRecent()
      }
      return
    }
    if (toolId === 'reorder-pages') {
      const r = await window.api.openPdfDialog()
      if (r.ok && r.data.length > 0) {
        const f = r.data[0]
        dispatch({ type: 'open', tab: makeTab(f.name, f.path, f.bytes, true) })
        setMode('页面')
        setView('editor')
        void refreshRecent()
      }
      return
    }
    if (toolId === 'redact') {
      const r = await window.api.openPdfDialog()
      if (r.ok && r.data.length > 0) {
        const f = r.data[0]
        dispatch({ type: 'open', tab: makeTab(f.name, f.path, f.bytes, true) })
        setMode('OCR与脱敏')
        setRedactMode(true)
        setView('editor')
        void refreshRecent()
      }
      return
    }
    if (toolId === 'cert-sign') {
      setCertStandalone(true)
      setCertOpen(true)
      return
    }
    if (toolId === 'translate') {
      info('该功能已规划在后续批次（本地离线翻译模型挂载），敬请期待')
      return
    }
    setActiveHubTool(toolId)
  }

  if (view === 'home') {
    return (
      <div className="app">
        <HomeHub
          theme={theme}
          onToggleTheme={toggleTheme}
          settings={settings}
          appVersion={appVersion}
          onChangeSettings={updateSettings}
          updateStatus={updateStatus}
          onCheckUpdate={() => void window.api.checkForUpdates()}
          onDownloadUpdate={() => void window.api.downloadUpdate()}
          onInstallUpdate={() => void window.api.installUpdate()}
          recent={recent}
          openTabCount={state.tabs.length}
          sidecar={sidecar}
          loStatus={loStatus}
          onOpenEditor={() => void handleSelectHubTool('edit-pdf')}
          onBackToEditor={() => setView('editor')}
          onOpenRecent={(p) => {
            void openPath(p).then(() => applyOpenMode())
          }}
          onClearRecent={() => void window.api.recentClear().then(() => setRecent([]))}
          onDropFiles={(paths) => {
            void (async () => {
              for (const p of paths) await openPath(p)
              applyOpenMode()
            })()
          }}
          onSelectTool={(id) => void handleSelectHubTool(id)}
        />
        {activeHubTool && (
          <StandaloneToolModal
            toolId={activeHubTool}
            sidecar={sidecar}
            loStatus={loStatus}
            defaultImageFormat={settings.defaultImageFormat}
            defaultCompressLevel={settings.defaultCompressLevel}
            onLoStatusChange={setLoStatus}
            onClose={() => setActiveHubTool(null)}
            onOpenInEditor={(f) => {
              dispatch({ type: 'open', tab: makeTab(f.name, null, f.bytes, false) })
              setMode('编辑')
              setView('editor')
              info(`已在编辑器中打开：${f.name}`)
            }}
          />
        )}
        {certOpen && (
          <CertModal
            bytes={null}
            standalone
            onClose={() => {
              setCertOpen(false)
              setCertStandalone(false)
            }}
            onNotify={info}
          />
        )}
      </div>
    )
  }

  return (
    <div
      className="app"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault()
          setDragOver(true)
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragOver(false)
      }}
      onDrop={onDrop}
    >
      <header className="tabs" role="tablist">
        <button
          className="tab tab-home"
          onClick={() => setView('home')}
          title="返回工具中心首页（已打开的文档会保留）"
        >
          <HomeIcon size={14} />
          <span>首页</span>
        </button>
        {WORK_MODES.map((m) => (
          <button
            key={m}
            role="tab"
            aria-selected={m === mode}
            className={m === mode ? 'tab active' : 'tab'}
            onClick={() => setMode(m)}
          >
            {m}
          </button>
        ))}
      </header>

      <div className="doc-tabs" data-testid="doc-tabs">
        {state.tabs.map((t) => (
          <div
            key={t.id}
            className={'doc-tab' + (t.id === state.activeId ? ' active' : '')}
            onClick={() => dispatch({ type: 'activate', id: t.id })}
            title={t.path ?? '未保存的新文档'}
          >
            <span className="doc-tab-name">
              {isDirty(t) ? '● ' : ''}
              {t.name}
            </span>
            <button
              className="doc-tab-close"
              onClick={(e) => {
                e.stopPropagation()
                closeTab(t)
              }}
              aria-label="关闭"
            >
              ×
            </button>
          </div>
        ))}
        <button className="doc-tab-new" onClick={openDialog} title={`打开 PDF（${modKeyLabel()}O）`}>
          <ZoomInIcon size={14} />
        </button>
      </div>

      <div className="toolbar">
        <div className="toolbar-row toolbar-main">
          <div className="group qat">
            <button
              className="primary icon-btn qat-save"
              onClick={saveDirect}
              disabled={disabled || !hasDoc}
              title={`保存（${modKeyLabel()}S）；未保存过的新文档会弹出另存框`}
            >
              <SaveIcon />
              <span>保存</span>
              {tab && isDirty(tab) && <span className="unsaved-dot" aria-hidden="true" />}
            </button>
            <button
              className="icon-only"
              onClick={undo}
              disabled={disabled || !tab || tab.index === 0}
              title={`撤销（${modKeyLabel()}Z）`}
            >
              <UndoIcon />
            </button>
            <button
              className="icon-only"
              onClick={redo}
              disabled={disabled || !tab || tab.index >= tab.history.length - 1}
              title={`重做（${modKeyLabel()}Y）`}
            >
              <RedoIcon />
            </button>
          </div>
          <div className="group">
            <button className="icon-btn" onClick={openDialog} disabled={disabled}>
              <FolderOpenIcon />
              <span>打开</span>
            </button>
            <select
              className="recent-select"
              value=""
              disabled={disabled || recent.length === 0}
              onChange={(e) => e.target.value && void openPath(e.target.value)}
              title="最近文件"
            >
              <option value="">最近文件…</option>
              {recent.map((p) => (
                <option key={p} value={p}>
                  {p.split(/[\\/]/).pop()} — {p}
                </option>
              ))}
            </select>
            <button className="icon-btn" onClick={saveCopy} disabled={disabled || !hasDoc} title={`另存为副本（${fmtShortcut('Ctrl+Shift+S')}）`}>
              <CopyIcon />
              <span>另存为副本</span>
            </button>
            <button
              className="icon-btn"
              onClick={overwriteOriginal}
              disabled={disabled || !hasDoc || !tab?.path}
              title="覆盖原文件（需二次确认）"
            >
              <FileOverwriteIcon />
              <span>覆盖原文件…</span>
            </button>
          </div>

          <div className="group right">
            <button
              className={'icon-btn' + (showSidebar ? ' is-open' : '')}
              onClick={() => setShowSidebar((v) => !v)}
              disabled={!hasDoc}
              title={showSidebar ? '收起缩略图栏' : '展开缩略图栏'}
            >
              <SidebarIcon />
              <span>{showSidebar ? '隐藏预览' : '显示预览'}</span>
            </button>
            {mode === '编辑' && (
              <button
                className={'icon-btn' + (showInspector ? ' is-open' : '')}
                onClick={() => setShowInspector((v) => !v)}
                disabled={!hasDoc}
                title={showInspector ? '收起右侧属性栏' : '展开右侧属性栏'}
              >
                <SidebarIcon style={{ transform: 'scaleX(-1)' }} />
                <span>{showInspector ? '隐藏属性' : '显示属性'}</span>
              </button>
            )}
            <button
              className="icon-btn"
              onClick={() => {
                setSearchOpen((v) => !v)
                setTimeout(() => searchInputRef.current?.focus(), 0)
              }}
              disabled={!hasDoc || sidecar?.state !== 'running'}
              title={`查找文本（${modKeyLabel()}F）`}
            >
              <SearchIcon />
              <span>查找</span>
            </button>
            <button
              className="icon-only"
              onClick={() => setScale(ZOOMS[Math.max(0, ZOOMS.indexOf(scale) - 1)] ?? 1)}
              disabled={!hasDoc || scale <= ZOOMS[0]}
              title="缩小"
            >
              <ZoomOutIcon />
            </button>
            <select
              className="zoom-select"
              value={String(scale)}
              disabled={!hasDoc}
              onChange={(e) => setScale(Number(e.target.value))}
              title="选择缩放比例"
            >
              {ZOOMS.map((z) => (
                <option key={z} value={String(z)}>
                  {Math.round(z * 100)}%
                </option>
              ))}
            </select>
            <button
              className="icon-only"
              onClick={() => setScale(ZOOMS[Math.min(ZOOMS.length - 1, ZOOMS.indexOf(scale) + 1)] ?? 1)}
              disabled={!hasDoc || scale >= ZOOMS[ZOOMS.length - 1]}
              title="放大"
            >
              <ZoomInIcon />
            </button>
          </div>
        </div>

        <div className="toolbar-row toolbar-sub">
            {mode === '编辑' && (
              <>
                {(
                  [
                    ['select', '选择', <CursorIcon key="c" />],
                    ['move', '编辑/属性', <TextIcon key="ed" />],
                    ['shift', '移位/插行', <ShiftLinesIcon key="s" />],
                    ['text', '新增文本', <TextIcon key="t" />],
                    ['highlight', '高亮', <HighlightIcon key="hl" />],
                    ['note', '便签', <NoteIcon key="n" />],
                    ['ink', '画笔', <PenIcon key="p" />],
                    ['watermark', '水印', <WatermarkIcon key="wm" />]
                  ] as [EditTool, string, React.ReactNode][]
                ).map(([id, label, icon]) => (
                  <button
                    key={id}
                    className={'icon-btn' + (editTool === id ? ' active-tool' : '')}
                    onClick={() => setEditTool(id)}
                    disabled={disabled || !hasDoc}
                  >
                    {icon}
                    <span>{label}</span>
                  </button>
                ))}
                {editTool === 'ink' && (
                  <div className="ink-opts" title="画笔颜色与粗细">
                    {['#e6331a', '#0071e3', '#111827', '#16a34a', '#f59e0b'].map((c) => (
                      <button
                        key={c}
                        type="button"
                        className={'ink-dot' + (inkColor === c ? ' active' : '')}
                        style={{ background: c }}
                        onClick={() => setInkColor(c)}
                        title={`画笔颜色 ${c}`}
                      />
                    ))}
                    <input
                      type="color"
                      value={inkColor}
                      onChange={(e) => setInkColor(e.target.value)}
                      style={{ width: 22, height: 22, padding: 0, border: 0, background: 'transparent', cursor: 'pointer' }}
                      title="自定义画笔颜色"
                    />
                    <select
                      value={inkWidth}
                      onChange={(e) => setInkWidth(Number(e.target.value))}
                      style={{ fontSize: 11.5, padding: '2px 4px', borderRadius: 6 }}
                      title="笔迹粗细"
                    >
                      <option value={1.5}>细 1.5px</option>
                      <option value={2.5}>中 2.5px</option>
                      <option value={4}>粗 4px</option>
                      <option value={6}>加粗 6px</option>
                      <option value={9}>马克笔 9px</option>
                    </select>
                  </div>
                )}
                <span className="sub-divider" />
                <button
                  className="icon-btn"
                  onClick={() => setFlowOpen(true)}
                  disabled={disabled || !hasDoc || sidecar?.state !== 'running'}
                  title="Word 式流式重排编辑（自动折行与跨页顺延，不拉长单页）"
                >
                  <ShiftLinesIcon />
                  <span>流式重排</span>
                </button>
                <span className="sub-divider" />
                <button
                  className="icon-btn"
                  onClick={() => void insertImageElement()}
                  disabled={disabled || !hasDoc || sidecar?.state !== 'running'}
                >
                  <ImageIcon />
                  <span>插入图片</span>
                </button>
                <button
                  className="icon-btn"
                  onClick={() => setStampOpen(true)}
                  disabled={disabled || !hasDoc || sidecar?.state !== 'running'}
                  title="手写绘制签名或导入透明印章 PNG，一键盖章"
                >
                  <PenIcon />
                  <span>签名/印章</span>
                </button>
                <button
                  className="icon-btn"
                  onClick={() => setAnnotsOpen(true)}
                  disabled={!hasDoc}
                  title="查看文档全部批注并导出 Markdown 笔记"
                >
                  <NoteIcon />
                  <span>批注清单</span>
                </button>
                <button
                  className="icon-btn"
                  onClick={() => setEditDialog({ kind: 'headerFooter' })}
                  disabled={disabled || !hasDoc || sidecar?.state !== 'running'}
                >
                  <HeaderFooterIcon />
                  <span>页眉页脚</span>
                </button>
              </>
            )}
            {mode === '页面' && (
              <>
                <button className="icon-btn" onClick={doMerge} disabled={disabled || !hasDoc}>
                  <MergeIcon />
                  <span>合并…</span>
                </button>
                <button className="icon-btn" onClick={() => setDialog({ kind: 'split' })} disabled={disabled || !hasDoc}>
                  <SplitIcon />
                  <span>拆分…</span>
                </button>
                <button
                  className="icon-btn"
                  onClick={() => needSel() && void runOp('删除页面', { type: 'delete', pages: selected })}
                  disabled={disabled || !hasDoc}
                >
                  <TrashIcon />
                  <span>删除</span>
                </button>
                <span className="sub-divider" />
                <button className="icon-btn" onClick={() => rotate(-90)} disabled={disabled || !hasDoc}>
                  <RotateLeftIcon />
                  <span>左转</span>
                </button>
                <button className="icon-btn" onClick={() => rotate(90)} disabled={disabled || !hasDoc}>
                  <RotateRightIcon />
                  <span>右转</span>
                </button>
                <button className="icon-btn" onClick={() => rotate(180)} disabled={disabled || !hasDoc}>
                  <Rotate180Icon />
                  <span>180°</span>
                </button>
                <span className="sub-divider" />
                <button className="icon-btn" onClick={() => setDialog({ kind: 'pages', title: '提取页面' })} disabled={disabled || !hasDoc}>
                  <ExtractIcon />
                  <span>提取…</span>
                </button>
                <button className="icon-btn" onClick={() => setDialog({ kind: 'blank' })} disabled={disabled || !hasDoc}>
                  <FilePlusIcon />
                  <span>插入空白页…</span>
                </button>
              </>
            )}
            {mode === '转换' && (
              <>
                <button className="icon-btn" onClick={doImagesToPdf} disabled={disabled}>
                  <ImageIcon />
                  <span>图片转 PDF…</span>
                </button>
                <button className="icon-btn" onClick={() => setDialog({ kind: 'images' })} disabled={disabled || !hasDoc}>
                  <ImageExportIcon />
                  <span>导出为图片…</span>
                </button>
                <span className="sub-divider" />
                <button
                  className="icon-btn"
                  onClick={() => void handleExportText('txt')}
                  disabled={disabled || !hasDoc || sidecar?.state !== 'running'}
                >
                  <FileTextIcon />
                  <span>导出 TXT…</span>
                </button>
                <button
                  className="icon-btn"
                  onClick={() => void handleExportText('md')}
                  disabled={disabled || !hasDoc || sidecar?.state !== 'running'}
                >
                  <FileCodeIcon />
                  <span>导出 Markdown…</span>
                </button>
                <button
                  className="icon-btn"
                  onClick={() => void handleExportText('html')}
                  disabled={disabled || !hasDoc || sidecar?.state !== 'running'}
                >
                  <GlobeIcon />
                  <span>导出 HTML…</span>
                </button>
                <span className="sub-divider" />
                <button
                  className="icon-btn"
                  onClick={() => void handleOfficeToPdf()}
                  disabled={disabled || !loStatus?.available}
                  title={loStatus?.installHint}
                >
                  <FileInputIcon />
                  <span>Office/MD 转 PDF…</span>
                </button>
                <button
                  className="icon-btn"
                  onClick={() => void handlePdfToDocx()}
                  disabled={disabled || !hasDoc || !loStatus?.available}
                  title={loStatus?.installHint}
                >
                  <FileDocIcon />
                  <span>PDF 转 Word…</span>
                </button>
                {loStatus && !loStatus.available && (
                  <button
                    disabled={disabled}
                    style={{ fontSize: 11, marginLeft: 4 }}
                    title={loStatus.installHint}
                    onClick={() => {
                      void guard('安装 LibreOffice', async () => {
                        info('正在通过 winget 安装 LibreOffice，请稍候…')
                        const res = await window.api.installLibreOffice()
                        setLoStatus(res.status)
                        if (res.ok) info(res.message)
                        else fail(res.message)
                      })
                    }}
                  >
                    一键安装 LibreOffice
                  </button>
                )}
              </>
            )}
            {mode === 'OCR与脱敏' && (
              <>
                <button
                  className="icon-btn primary"
                  onClick={() => setP3Dialog({ kind: 'ocr' })}
                  disabled={disabled || !hasDoc || sidecar?.state !== 'running' || !sidecar?.ocrAvailable}
                  title={sidecar?.ocrAvailable ? '离线 RapidOCR 识别扫描件' : '未检测到 RapidOCR'}
                >
                  <ScanTextIcon />
                  <span>本地 OCR 识别…</span>
                </button>
                <button
                  className="icon-btn"
                  onClick={() => setP3Dialog({ kind: 'preprocess' })}
                  disabled={disabled || !hasDoc || sidecar?.state !== 'running' || !sidecar?.cv2Available}
                >
                  <SparklesIcon />
                  <span>纠偏/去阴影/去水印…</span>
                </button>
                <span className="sub-divider" />
                <button
                  className={'icon-btn' + (redactMode ? ' active-tool' : '')}
                  onClick={() => setRedactMode((v) => !v)}
                  disabled={disabled || !hasDoc || sidecar?.state !== 'running'}
                >
                  <RedactIcon />
                  <span>{redactMode ? '涂黑脱敏（拖拽框选，点击退出）' : '涂黑脱敏'}</span>
                </button>
                {redactMode && (
                  <span className="muted" style={{ fontSize: 11, marginLeft: 4 }}>
                    在页面拖拽矩形将永久销毁框内文字与像素（保存前可 {modKeyLabel()}Z 撤销）
                  </span>
                )}
              </>
            )}
            {mode === '安全与导出' && (
              <>
                <button
                  className="icon-btn"
                  onClick={() => setP3Dialog({ kind: 'security' })}
                  disabled={disabled || !hasDoc || sidecar?.state !== 'running'}
                >
                  <LockIcon />
                  <span>加密/解密与权限…</span>
                </button>
                <button
                  className="icon-btn"
                  onClick={() => setP3Dialog({ kind: 'compress' })}
                  disabled={disabled || !hasDoc || sidecar?.state !== 'running'}
                >
                  <CompressIcon />
                  <span>体积压缩…</span>
                </button>
                <button
                  className="icon-btn"
                  onClick={() => void openMetadataDialog()}
                  disabled={disabled || !hasDoc || sidecar?.state !== 'running'}
                >
                  <InfoIcon />
                  <span>元数据与隐藏信息…</span>
                </button>
                <span className="sub-divider" />
                <button
                  className="icon-btn"
                  onClick={() => setCertOpen(true)}
                  disabled={disabled || !hasDoc}
                  title="读取 Windows 本机电子证书（支持西班牙 FNMT / ACCV / DNIe）"
                >
                  <LockIcon />
                  <span>电子证书签名…</span>
                </button>
                <button
                  className="icon-btn"
                  onClick={() => setPrintOpen(true)}
                  disabled={disabled || !hasDoc}
                  title={`打印当前 PDF（支持单面/双面打印，快捷键 ${modKeyLabel()}P）`}
                >
                  <span>打印…</span>
                </button>
                <button
                  className="icon-btn"
                  onClick={() => setMacroOpen(true)}
                  disabled={disabled || !hasDoc || sidecar?.state !== 'running'}
                  title="一键批处理配方宏（压缩 → 加页码 → 加水印）"
                >
                  <SparklesIcon />
                  <span>配方宏…</span>
                </button>
                <button
                  className="icon-btn"
                  onClick={() => setCompareOpen(true)}
                  disabled={disabled || !hasDoc || sidecar?.state !== 'running'}
                  title="选择另一份 PDF 进行双版本文字差异对比"
                >
                  <SearchIcon />
                  <span>对比 PDF…</span>
                </button>
              </>
            )}
            {MODE_HINTS[mode] && <span className="muted" style={{ fontSize: 12 }}>{MODE_HINTS[mode]}</span>}
        </div>
      </div>

      <main className="workspace">
        {hasDoc && tab && doc ? (
          <>
            <aside
              className={'sidebar' + (showSidebar ? '' : ' collapsed')}
              style={{ width: showSidebar ? sidebarWidth : 0 }}
              aria-hidden={!showSidebar}
            >
              <div className="sidebar-inner" style={{ width: sidebarWidth }}>
                <Thumbnails
                  doc={doc}
                  pageCount={pageCount}
                  selected={selected}
                  currentPage={page}
                  onSelect={(sel) => dispatch({ type: 'select', id: tab.id, selected: sel })}
                  onJump={jumpTo}
                  onReorder={(order, newSel) =>
                    void runOp('重排页面', { type: 'reorder', order }, { selectAfter: newSel })
                  }
                />
              </div>
            </aside>
            {showSidebar && (
              <div
                className="sidebar-resizer"
                onMouseDown={startResizeSidebar}
                title="拖拽调整预览栏宽度"
              />
            )}
            <Viewer
              doc={doc}
              pageCount={pageCount}
              scale={scale}
              jump={jump}
              onPageChange={setPage}
              onWheelZoom={(dir) =>
                setScale((prev) => {
                  const i = ZOOMS.indexOf(prev)
                  if (i < 0) return dir > 0 ? 1.25 : 0.75
                  return ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, i + dir))]
                })
              }
              editMode={mode === '编辑' || (mode === 'OCR与脱敏' && redactMode)}
              editTool={mode === 'OCR与脱敏' && redactMode ? 'highlight' : editTool}
              parsedPages={parsedPagesForDoc}
              selectedSpanPage={spanSel.page}
              selectedSpanIds={selectedSpanIdSet}
              selectedSpanByPage={selectedSpanByPage}
              highlightFontName={highlightFontName}
              inkColor={inkColor}
              inkWidth={inkWidth}
              viewMode={viewMode}
              currentPage={page}
              panModifier={settings.panModifier}
              panWithMiddleClick={settings.panWithMiddleClick}
              onSelectSpans={onSelectSpans}
              onPlaceText={(p, x, y) => setEditDialog({ kind: 'text', pageIndex: p, x, y })}
              onPlaceNote={(p, x, y) => setEditDialog({ kind: 'note', pageIndex: p, x, y })}
              onPlaceWatermark={(offX, offY) => {
                setEditDialog({ kind: 'watermark', offsetX: offX, offsetY: offY })
                setEditTool('select')
              }}
              onHighlight={(p, bbox) => {
                if (mode === 'OCR与脱敏' && redactMode) {
                  void handleRedactBox(p, bbox)
                  return
                }
                void applyElement({
                  type: 'highlight',
                  pageIndex: p,
                  bbox,
                  color: '#ffeb3b',
                  opacity: 0.48
                })
              }}
              onPickSigBox={(p, bbox) => {
                void (async () => {
                  const pg = await doc.getPage(p + 1)
                  const vp = pg.getViewport({ scale: 1 })
                  const [x0, y0, x1, y1] = bbox
                  // 屏幕左上原点 (pt) -> PDF 标准左下原点 [llx, lly, urx, ury] (pt)
                  const llx = Math.max(0, Math.min(vp.width, x0))
                  const urx = Math.max(llx + 40, Math.min(vp.width, x1))
                  const lly = Math.max(0, Math.min(vp.height, vp.height - y1))
                  const ury = Math.max(lly + 24, Math.min(vp.height, vp.height - y0))
                  setPickedSigBox({
                    pageIndex: p,
                    box: [llx, lly, urx, ury],
                    pageW: vp.width,
                    pageH: vp.height
                  })
                  setCertPickingBox(false)
                  setEditTool('select')
                  setCertOpen(true)
                  info(`已框选第 ${p + 1} 页签章位置（${Math.round(urx - llx)} × ${Math.round(ury - lly)} pt）`)
                })()
              }}
              onInk={(p, points) =>
                void applyElement({
                  type: 'ink',
                  pageIndex: p,
                  points,
                  color: inkColor,
                  width: inkWidth
                })
              }
              onShiftAt={(p, y) => setEditDialog({ kind: 'shift', pageIndex: p, splitY: y })}
              onMoveSpans={(p, spans, dx, dy) => {
                setSpanSel({ page: p, ids: spans.map((s) => s.id) })
                void nudgeOrErase(spans, dx, dy, false)
              }}
              onDeleteHighlight={(p, x, y) => void deleteHighlightAt(p, x, y)}
              onContextMenuSpans={(p, info) => {
                // select 模式下完全与属性面板解耦，仅读取原生 TextLayer 划选结果
                const menuW = 212
                const menuH = info.hitHighlight ? 286 : 242
                const cx = Math.min(info.clientX, window.innerWidth - menuW - 8)
                const cy = Math.min(info.clientY, window.innerHeight - menuH - 8)
                setTextMenu({
                  clientX: Math.max(8, cx),
                  clientY: Math.max(8, cy),
                  pageIndex: p,
                  pdfX: info.pdfX,
                  pdfY: info.pdfY,
                  spans: [],
                  selectedText: info.selectedText,
                  selectedBboxes: info.selectedBboxes,
                  hitHighlight: info.hitHighlight
                })
              }}
              searchMatches={searchMatches}
              activeMatchIndex={activeMatchIdx}
            />
            {mode === '编辑' && showInspector && (
              <div
                className="sidebar-resizer"
                onMouseDown={startResizeInspector}
                title="拖拽调整属性栏宽度"
              />
            )}
            {mode === '编辑' && (
              <div
                className={'inspector-wrap' + (showInspector ? '' : ' collapsed')}
                style={{ width: showInspector ? inspectorWidth : 0 }}
                aria-hidden={!showInspector}
              >
                <InspectorPanel
                  sidecar={sidecar}
                  pageIndex={page}
                  parsed={currentParsed}
                  loading={parseLoading}
                  editing={!!busy}
                  error={parseError}
                  selectedSpans={selectedSpans}
                  fonts={fonts}
                  docFonts={docFonts}
                  recentColors={recentColors}
                  lastEdit={lastEdit}
                  onReparse={() => void parsePage(page, true)}
                  onRestartSidecar={restartSidecar}
                  onApplyEdit={(req) => void applyTextEdit(req)}
                  onUseColor={addRecentColor}
                  onDistribute={(spans, targetStep, alignMode, distribute) => {
                    setSpanSel({ page, ids: [] })
                    void applyElement({
                      type: 'distributeLines',
                      pageIndex: page,
                      spans,
                      targetStep,
                      alignMode,
                      distribute
                    })
                  }}
                  onNudge={(spans, dx, dy, eraseOnly) => void nudgeOrErase(spans, dx, dy, eraseOnly)}
                  highlightFontName={highlightFontName}
                  onHighlightFont={setHighlightFontName}
                />
              </div>
            )}
          </>
        ) : (
          <div className="welcome">
            <h2>{tab && !docError ? '加载中…' : '打开 PDF 开始'}</h2>
            <p className="muted">将 PDF 文件拖入窗口，或点击“打开”（{modKeyLabel()}O）</p>
            <button className="primary" onClick={openDialog}>
              打开 PDF…
            </button>
            {recent.length > 0 && (
              <div className="recent">
                <div className="recent-head">
                  <strong>最近文件</strong>
                  <button
                    className="link"
                    onClick={() => void window.api.recentClear().then(() => setRecent([]))}
                  >
                    清空
                  </button>
                </div>
                {recent.map((p) => (
                  <button key={p} className="recent-item" onClick={() => void openPath(p)} title={p}>
                    {p}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
        {dragOver && <div className="drop-overlay">释放以打开 PDF</div>}
        {searchOpen && hasDoc && (
          <div className="search-bar">
            <input
              ref={searchInputRef}
              type="text"
              placeholder="查找文字（回车搜索）…"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  if (e.shiftKey) stepSearch(-1)
                  else if (searchMatches.length > 0 && searchMatches[0].text === searchQuery) stepSearch(1)
                  else void runSearch(searchQuery)
                }
              }}
            />
            <span className="muted" style={{ fontSize: 11, minWidth: 36, textAlign: 'center' }}>
              {searchMatches.length > 0 ? `${activeMatchIdx + 1}/${searchMatches.length}` : '0/0'}
            </span>
            <button onClick={() => void runSearch(searchQuery)}>搜索</button>
            <button onClick={() => stepSearch(-1)} disabled={searchMatches.length === 0}>
              ↑
            </button>
            <button onClick={() => stepSearch(1)} disabled={searchMatches.length === 0}>
              ↓
            </button>
            <button
              onClick={() => {
                setSearchOpen(false)
                setSearchMatches([])
              }}
            >
              ×
            </button>
          </div>
        )}
      </main>

      <footer className="status">
        <span className={notice?.kind === 'error' ? 'err' : ''} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          {busy ? `⏳ ${busy}…` : (notice?.text ?? '就绪')}
          {!busy && notice && (
            <button
              type="button"
              onClick={() => setNotice(null)}
              title="关闭提示"
              style={{
                border: 0,
                background: 'transparent',
                color: 'inherit',
                cursor: 'pointer',
                fontSize: 13,
                lineHeight: 1,
                padding: '0 4px',
                opacity: 0.75
              }}
            >
              ×
            </button>
          )}
        </span>
        <span className="status-right">
          {hasDoc ? (
            <>
              <span className="view-mode-switch" role="group" aria-label="阅读视图模式">
                {(
                  [
                    ['continuous', '连续'],
                    ['dual', '双页']
                  ] as const
                ).map(([m, label]) => (
                  <button
                    key={m}
                    type="button"
                    className={viewMode === m ? 'active' : ''}
                    onClick={() => setViewMode(m)}
                  >
                    {label}
                  </button>
                ))}
              </span>
              <span className="page-jump">
              第
              <span className="page-jump-box">
                <input
                  type="number"
                  min={1}
                  max={pageCount}
                  value={page + 1}
                  aria-label="跳转页码"
                  onChange={(e) => {
                    const n = Number(e.target.value)
                    if (Number.isInteger(n) && n >= 1 && n <= pageCount) {
                      setPage(n - 1)
                      jumpTo(n - 1)
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowUp') {
                      e.preventDefault()
                      if (page > 0) {
                        setPage(page - 1)
                        jumpTo(page - 1)
                      }
                    } else if (e.key === 'ArrowDown') {
                      e.preventDefault()
                      if (page < pageCount - 1) {
                        setPage(page + 1)
                        jumpTo(page + 1)
                      }
                    }
                  }}
                />
                <span className="page-jump-arrows">
                  <button
                    type="button"
                    className="page-jump-btn"
                    title="上一页"
                    aria-label="上一页"
                    disabled={page <= 0}
                    onClick={() => {
                      if (page > 0) {
                        setPage(page - 1)
                        jumpTo(page - 1)
                      }
                    }}
                  >
                    ▲
                  </button>
                  <button
                    type="button"
                    className="page-jump-btn"
                    title="下一页"
                    aria-label="下一页"
                    disabled={page >= pageCount - 1}
                    onClick={() => {
                      if (page < pageCount - 1) {
                        setPage(page + 1)
                        jumpTo(page + 1)
                      }
                    }}
                  >
                    ▼
                  </button>
                </span>
              </span>
              /{pageCount} 页 · 已选 {selected.length} 页 ·
              </span>
            </>
          ) : null}
          <span
            className="status-sidecar"
            title={
              sidecar
                ? [
                    `状态：${sidecar.state}`,
                    sidecar.pymupdfVersion ? `PyMuPDF ${sidecar.pymupdfVersion}` : '',
                    sidecar.pid ? `PID ${sidecar.pid}` : '',
                    sidecar.port ? `127.0.0.1:${sidecar.port}` : '',
                    sidecar.message ?? ''
                  ]
                    .filter(Boolean)
                    .join(' · ')
                : ''
            }
          >
            <span className={'status-dot ' + (sidecar?.state ?? '')} />
            Sidecar：{sidecar ? sidecar.state : '检测中…'}
            {sidecar?.pymupdfVersion ? ` (PyMuPDF ${sidecar.pymupdfVersion})` : ''}
          </span>
        </span>
      </footer>

      <Dialogs
        state={dialog}
        pageCount={pageCount}
        selectedCount={selected.length}
        onCancel={() => setDialog(null)}
        onSubmit={(r) => {
          setDialog(null)
          if (r.kind === 'split') void doSplit(r.spec)
          else if (r.kind === 'blank') void doBlank(r)
          else if (r.kind === 'pages') void doExtractPages(r.pages)
          else void doExportImages(r)
        }}
      />
      {flowOpen && bytes && tab && (
        <FlowEditorModal
          sourceBytes={bytes}
          fileName={tab.name}
          focusText={selectedSpans[0]?.text}
          onClose={() => setFlowOpen(false)}
          onApply={(outBytes, pages) => {
            invalidateTabCache(tab.id)
            dispatch({ type: 'push', id: tab.id, bytes: outBytes })
            info(`已应用流式重排（共 ${pages} 页，可按 ${modKeyLabel()}Z 撤销）`)
          }}
        />
      )}
      {printOpen && bytes && (
        <PrintModal
          fileName={tab?.name || 'document.pdf'}
          pageCount={pageCount}
          onClose={() => setPrintOpen(false)}
          onPrint={async (opts) => {
            const r = await window.api.printPdf(bytes, tab?.name || 'document.pdf', opts)
            if (!r.ok) throw new Error(r.error)
            info(
              opts.duplexMode === 'simplex'
                ? '已发送至打印机（单面）'
                : `已发送至打印机（双面 · ${opts.duplexMode === 'longEdge' ? '长边翻转' : '短边翻转'}）`
            )
          }}
        />
      )}
      {stampOpen && (
        <StampLibraryModal
          onClose={() => setStampOpen(false)}
          onStamp={(sName, pngBytes) => {
            void applyElement(
              {
                type: 'image',
                pageIndex: page,
                x: 340,
                y: 660,
                width: 160,
                height: 60
              },
              { name: `${sName}.png`, mime: 'image/png', bytes: pngBytes }
            )
            info(`已盖章：${sName}（位于当前页右下角，可撤销）`)
          }}
        />
      )}
      {annotsOpen && doc && (
        <AnnotationsModal
          doc={doc}
          pageCount={pageCount}
          fileName={tab?.name || 'document.pdf'}
          onJump={jumpTo}
          onClose={() => setAnnotsOpen(false)}
          onNotify={info}
        />
      )}
      {macroOpen && bytes && tab && (
        <MacroModal
          onClose={() => setMacroOpen(false)}
          onRun={async (recipe: MacroRecipe) => {
            let cur: Uint8Array = bytes
            if (recipe.compress) {
              const r = await window.api.compressPdf(cur, recipe.compressLevel)
              if (!r.ok) { fail(`配方压缩失败：${r.error}`); return }
              cur = r.data.bytes
            }
            if (recipe.pageNumbers) {
              const r = await window.api.addElement(cur, {
                type: 'headerFooter',
                pages: 'all',
                footerCenter: '{page} / {total}',
                size: 10,
                color: '#666666',
                margin: 24
              })
              if (!r.ok) { fail(`配方加页码失败：${r.error}`); return }
              cur = r.data
            }
            if (recipe.watermark) {
              const r = await window.api.addElement(cur, {
                type: 'watermark',
                pages: 'all',
                text: recipe.watermarkText,
                size: 42,
                color: '#888888',
                opacity: 0.22,
                rotation: 45,
                offsetX: 0,
                offsetY: 0
              })
              if (!r.ok) { fail(`配方加水印失败：${r.error}`); return }
              cur = r.data
            }
            invalidateTabCache(tab.id)
            dispatch({ type: 'push', id: tab.id, bytes: cur })
            info(`配方「${recipe.name}」执行完成（可按 ${modKeyLabel()}Z 撤销）`)
          }}
        />
      )}
      {compareOpen && bytes && (
        <CompareModal
          sourceBytes={bytes}
          fileName={tab?.name || 'document.pdf'}
          onClose={() => setCompareOpen(false)}
          onNotify={info}
        />
      )}
      {certOpen && (
        <CertModal
          bytes={certStandalone ? null : bytes}
          fileName={certStandalone ? undefined : tab?.name || 'document.pdf'}
          pageIndex={page}
          standalone={certStandalone}
          pickedSigBox={pickedSigBox}
          onRequestPickBox={() => {
            setCertOpen(false)
            setCertPickingBox(true)
            setEditTool('sigbox')
            info('请在 PDF 页面上拖动框选签章位置（按 Esc 取消并返回）')
          }}
          onClose={() => {
            setCertOpen(false)
            setCertStandalone(false)
            setCertPickingBox(false)
          }}
          onNotify={info}
          onSigned={(signedBytes) => {
            if (!tab) return
            invalidateTabCache(tab.id)
            dispatch({ type: 'push', id: tab.id, bytes: signedBytes })
          }}
          onStampCert={(c, targetPage, sigBox, pageH) => {
            const cn = (c.subject.match(/CN=([^,]+)/i)?.[1] || c.subject).trim()
            const iss = (c.issuer.match(/CN=([^,]+)/i)?.[1] || c.issuer).trim()
            const stampText = `已数字签章：${cn}\n颁发者：${iss} · 有效期至 ${c.notAfter}`
            const [llx, lly, urx, ury] = sigBox
            const x = Math.max(0, llx)
            const y = Math.max(0, pageH - ury)
            const width = Math.max(120, urx - llx)
            const height = Math.max(40, ury - lly)
            void applyElement({
              type: 'text',
              pageIndex: targetPage,
              x,
              y,
              width,
              height,
              text: stampText,
              size: 9,
              color: '#0f4c81'
            })
            info(`已插入证书签章：${cn}（第 ${targetPage + 1} 页，仅供可视化预览，不具法律效力）`)
          }}
        />
      )}
      <EditDialogs
        state={editDialog}
        fonts={fonts}
        docFonts={docFonts}
        pageCount={pageCount}
        parsed={editDialog && 'pageIndex' in editDialog ? parsedPagesForDoc[editDialog.pageIndex] ?? null : null}
        onCancel={() => setEditDialog(null)}
        onSubmit={(payload) => {
          setEditDialog(null)
          void applyElement(payload)
        }}
      />
      <P3Dialogs
        state={p3Dialog}
        pageCount={pageCount}
        currentPage={page}
        onCancel={() => setP3Dialog(null)}
        onRunOcr={(pages, dpi) => {
          setP3Dialog(null)
          void handleRunOcr(pages, dpi)
        }}
        onRunPreprocess={(opts) => {
          setP3Dialog(null)
          void handleRunPreprocess(opts)
        }}
        onApplySecurity={(opts) => {
          setP3Dialog(null)
          void handleSecurity(opts)
        }}
        onCompress={(level) => {
          setP3Dialog(null)
          void handleCompress(level)
        }}
        onSaveMetadata={(meta) => {
          setP3Dialog(null)
          void handleSaveMetadata(meta)
        }}
      />
      {textMenu && (
        <div
          className="text-context-menu"
          style={{ left: textMenu.clientX, top: textMenu.clientY }}
          onMouseDown={(e) => e.stopPropagation()}
          onContextMenu={(e) => e.preventDefault()}
          role="menu"
          aria-label="文字操作菜单"
        >
          <button
            type="button"
            className="text-context-item"
            role="menuitem"
            disabled={!textMenu.selectedText && textMenu.spans.length === 0}
            onClick={() => {
              const txt = textMenu.selectedText
              const target = textMenu.spans
              setTextMenu(null)
              if (txt) void copyPlainText(txt)
              else void copySpansText(target)
            }}
          >
            <span className="text-context-item-left">
              <CopyIcon size={14} />
              <span>复制</span>
            </span>
            <span className="text-context-kbd">Ctrl+C</span>
          </button>
          <button
            type="button"
            className="text-context-item"
            role="menuitem"
            disabled={!textMenu.selectedBboxes?.length && textMenu.spans.length === 0}
            onClick={() => {
              const { pageIndex: pg, spans, selectedBboxes } = textMenu
              setTextMenu(null)
              if (selectedBboxes && selectedBboxes.length > 0) {
                void highlightBboxes(pg, selectedBboxes, '#ffeb3b')
              } else {
                void highlightSpans(pg, spans, '#ffeb3b')
              }
            }}
          >
            <span className="text-context-item-left">
              <HighlightIcon size={14} />
              <span>标记高光</span>
            </span>
          </button>
          <div className="text-context-swatches" aria-label="快捷高光颜色">
            <span className="text-context-swatch-label">高光颜色</span>
            <span className="text-context-swatch-row">
              {(
                [
                  ['#ffeb3b', '黄色高光'],
                  ['#4ade80', '绿色高光'],
                  ['#60a5fa', '蓝色高光'],
                  ['#f472b6', '粉色高光']
                ] as [string, string][]
              ).map(([c, label]) => (
                <button
                  key={c}
                  type="button"
                  className="text-context-swatch"
                  style={{ background: c }}
                  title={label}
                  aria-label={label}
                  disabled={!textMenu.selectedBboxes?.length && textMenu.spans.length === 0}
                  onClick={() => {
                    const { pageIndex: pg, spans, selectedBboxes } = textMenu
                    setTextMenu(null)
                    if (selectedBboxes && selectedBboxes.length > 0) {
                      void highlightBboxes(pg, selectedBboxes, c)
                    } else {
                      void highlightSpans(pg, spans, c)
                    }
                  }}
                />
              ))}
            </span>
          </div>
          <button
            type="button"
            className="text-context-item"
            role="menuitem"
            onClick={() => {
              const { pageIndex: pg, pdfX, pdfY, spans } = textMenu
              setTextMenu(null)
              const x = spans.length > 0 ? Math.max(...spans.map((s) => s.bbox[2])) : pdfX
              const y = spans.length > 0 ? Math.min(...spans.map((s) => s.bbox[1])) : pdfY
              setEditDialog({ kind: 'note', pageIndex: pg, x, y })
            }}
          >
            <span className="text-context-item-left">
              <NoteIcon size={14} />
              <span>添加便签</span>
            </span>
          </button>
          <div className="text-context-sep" />
          <button
            type="button"
            className="text-context-item"
            role="menuitem"
            disabled={!parsedPagesForDoc[textMenu.pageIndex]?.spans.length}
            onClick={() => {
              const pg = textMenu.pageIndex
              const parsedPg = parsedPagesForDoc[pg]
              setTextMenu(null)
              if (parsedPg) {
                onSelectSpans(
                  pg,
                  parsedPg.spans.map((s) => s.id),
                  false
                )
              }
            }}
          >
            <span className="text-context-item-left">
              <span>全选当前页文字</span>
            </span>
            <span className="text-context-kbd">Ctrl+A</span>
          </button>
          <button
            type="button"
            className="text-context-item"
            role="menuitem"
            disabled={!textMenu.selectedText && textMenu.spans.length === 0}
            onClick={() => {
              setTextMenu(null)
              window.getSelection()?.removeAllRanges()
              onSelectSpans(textMenu.pageIndex, [], false)
            }}
          >
            <span className="text-context-item-left">
              <span>取消选择</span>
            </span>
          </button>
          {textMenu.hitHighlight && (
            <>
              <div className="text-context-sep" />
              <button
                type="button"
                className="text-context-item danger"
                role="menuitem"
                onClick={() => {
                  const { pageIndex: pg, hitHighlight } = textMenu
                  setTextMenu(null)
                  if (hitHighlight) {
                    void deleteHighlightAt(pg, hitHighlight.x, hitHighlight.y)
                  }
                }}
              >
                <span className="text-context-item-left">
                  <TrashIcon size={14} />
                  <span>删除此处高光</span>
                </span>
              </button>
            </>
          )}
        </div>
      )}
    </div>
  )
}
