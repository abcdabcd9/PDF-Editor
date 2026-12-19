import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react'
import {
  WORK_MODES,
  type OpenedFile,
  type PageOp,
  type ParseTextResult,
  type Result,
  type SidecarStatus,
  type TextSpan,
  type WorkMode
} from '@shared/ipc'
import { currentBytes, initialState, isDirty, makeTab, reducer, type DocTab } from './store'
import { renderPageToBlob, toPngBytes, usePdfDoc } from './pdf'
import Thumbnails from './components/Thumbnails'
import Viewer from './components/Viewer'
import Dialogs, { type DialogResult, type DialogState } from './components/Dialogs'
import InspectorPanel from './components/InspectorPanel'

const MODE_HINTS: Record<WorkMode, string> = {
  编辑: '',
  页面: '',
  转换: '',
  OCR与脱敏: '本地 OCR、涂黑脱敏（P3 实现）',
  安全与导出: '加密、权限、压缩与元数据（P3/P4 实现）'
}

const stem = (name: string): string => name.replace(/\.pdf$/i, '')
const ZOOMS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3]

type Notice = { text: string; kind: 'info' | 'error' } | null

export default function App() {
  const [mode, setMode] = useState<WorkMode>('页面')
  const [sidecar, setSidecar] = useState<SidecarStatus | null>(null)
  const [state, dispatch] = useReducer(reducer, initialState)
  const [notice, setNotice] = useState<Notice>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [dialog, setDialog] = useState<DialogState>(null)
  const [recent, setRecent] = useState<string[]>([])
  const [scale, setScale] = useState(1)
  const [page, setPage] = useState(0)
  const [jump, setJump] = useState<{ page: number; nonce: number } | null>(null)
  const [dragOver, setDragOver] = useState(false)
  const [parseCache, setParseCache] = useState<Record<string, ParseTextResult>>({})
  const [parseLoading, setParseLoading] = useState(false)
  const [parseError, setParseError] = useState<string | null>(null)
  const [spanSel, setSpanSel] = useState<{ page: number; ids: string[] }>({ page: 0, ids: [] })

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
    return window.api.onSidecarStatusChange(setSidecar)
  }, [])
  useEffect(() => {
    setPage(0)
    setSpanSel({ page: 0, ids: [] })
  }, [state.activeId])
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

  const selectedSpanIdSet = useMemo(() => new Set(spanSel.ids), [spanSel.ids])
  const selectedSpans: TextSpan[] = useMemo(() => {
    const p = parsedPagesForDoc[spanSel.page]
    if (!p || spanSel.ids.length === 0) return []
    return p.spans.filter((s) => selectedSpanIdSet.has(s.id))
  }, [parsedPagesForDoc, spanSel.page, spanSel.ids.length, selectedSpanIdSet])

  const onSelectSpans = useCallback((pageIndex: number, ids: string[], add: boolean): void => {
    setSpanSel((prev) => {
      if (!add || prev.page !== pageIndex) return { page: pageIndex, ids }
      const merged = new Set(prev.ids)
      for (const id of ids) {
        if (merged.has(id) && ids.length === 1) merged.delete(id)
        else merged.add(id)
      }
      return { page: pageIndex, ids: [...merged] }
    })
  }, [])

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
    if (tab) dispatch({ type: 'undo', id: tab.id })
  }
  const redo = (): void => {
    if (tab) dispatch({ type: 'redo', id: tab.id })
  }

  const jumpTo = useCallback((p: number): void => {
    setJump((j) => ({ page: p, nonce: (j?.nonce ?? 0) + 1 }))
  }, [])

  // 键盘快捷键（用 ref 保存最新处理函数，避免重复绑定）
  const keyHandler = useRef<(e: KeyboardEvent) => void>(() => {})
  keyHandler.current = (e) => {
    if (!(e.ctrlKey || e.metaKey)) return
    const target = e.target as HTMLElement
    if (['INPUT', 'SELECT', 'TEXTAREA'].includes(target.tagName)) return
    const k = e.key.toLowerCase()
    if (k === 'o') {
      e.preventDefault()
      void openDialog()
    } else if (k === 'z' && !e.shiftKey) {
      e.preventDefault()
      undo()
    } else if (k === 'y' || (k === 'z' && e.shiftKey)) {
      e.preventDefault()
      redo()
    } else if (k === 's' && e.shiftKey) {
      e.preventDefault()
      void saveCopy()
    } else if (k === 'w' && tab) {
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
        <button className="doc-tab-new" onClick={openDialog} title="打开 PDF（Ctrl+O）">
          ＋
        </button>
      </div>

      <div className="toolbar">
        <div className="group">
          <button onClick={openDialog} disabled={disabled}>
            打开
          </button>
          <select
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
        </div>
        <div className="group">
          <button onClick={undo} disabled={disabled || !tab || tab.index === 0} title="撤销（Ctrl+Z）">
            撤销
          </button>
          <button
            onClick={redo}
            disabled={disabled || !tab || tab.index >= tab.history.length - 1}
            title="重做（Ctrl+Y）"
          >
            重做
          </button>
        </div>
        <div className="group">
          <button onClick={saveCopy} disabled={disabled || !hasDoc} title="另存为副本（Ctrl+Shift+S）">
            另存为副本
          </button>
          <button
            onClick={overwriteOriginal}
            disabled={disabled || !hasDoc || !tab?.path}
            title="覆盖原文件（需二次确认）"
          >
            覆盖原文件…
          </button>
        </div>

        {mode === '编辑' && (
          <div className="group">
            <button
              onClick={() => void parsePage(page, true)}
              disabled={disabled || !hasDoc || sidecar?.state !== 'running' || parseLoading}
            >
              解析当前页
            </button>
            <span className="muted">只读文本解析与属性查看（暂不写回）</span>
          </div>
        )}
        {mode === '页面' && (
          <div className="group">
            <button onClick={doMerge} disabled={disabled || !hasDoc}>
              合并…
            </button>
            <button onClick={() => setDialog({ kind: 'split' })} disabled={disabled || !hasDoc}>
              拆分…
            </button>
            <button
              onClick={() => needSel() && void runOp('删除页面', { type: 'delete', pages: selected })}
              disabled={disabled || !hasDoc}
            >
              删除
            </button>
            <button onClick={() => rotate(-90)} disabled={disabled || !hasDoc}>
              ⟲ 左转
            </button>
            <button onClick={() => rotate(90)} disabled={disabled || !hasDoc}>
              ⟳ 右转
            </button>
            <button onClick={() => rotate(180)} disabled={disabled || !hasDoc}>
              180°
            </button>
            <button onClick={() => setDialog({ kind: 'pages', title: '提取页面' })} disabled={disabled || !hasDoc}>
              提取…
            </button>
            <button onClick={() => setDialog({ kind: 'blank' })} disabled={disabled || !hasDoc}>
              插入空白页…
            </button>
          </div>
        )}
        {mode === '转换' && (
          <div className="group">
            <button onClick={doImagesToPdf} disabled={disabled}>
              图片转 PDF…
            </button>
            <button onClick={() => setDialog({ kind: 'images' })} disabled={disabled || !hasDoc}>
              导出为图片…
            </button>
            <span className="muted">Office/HTML/Markdown 互转将在 P3 提供</span>
          </div>
        )}
        {MODE_HINTS[mode] && <span className="muted">{MODE_HINTS[mode]}</span>}

        <div className="group right">
          <button
            onClick={() => setScale(ZOOMS[Math.max(0, ZOOMS.indexOf(scale) - 1)] ?? 1)}
            disabled={!hasDoc || scale <= ZOOMS[0]}
          >
            －
          </button>
          <span className="zoom">{Math.round(scale * 100)}%</span>
          <button
            onClick={() => setScale(ZOOMS[Math.min(ZOOMS.length - 1, ZOOMS.indexOf(scale) + 1)] ?? 1)}
            disabled={!hasDoc || scale >= ZOOMS[ZOOMS.length - 1]}
          >
            ＋
          </button>
        </div>
      </div>

      <main className="workspace">
        {hasDoc && tab && doc ? (
          <>
            <aside className="sidebar">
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
            </aside>
            <Viewer
              doc={doc}
              pageCount={pageCount}
              scale={scale}
              jump={jump}
              onPageChange={setPage}
              editMode={mode === '编辑'}
              parsedPages={parsedPagesForDoc}
              selectedSpanPage={spanSel.page}
              selectedSpanIds={selectedSpanIdSet}
              onSelectSpans={onSelectSpans}
            />
            {mode === '编辑' && (
              <InspectorPanel
                sidecar={sidecar}
                pageIndex={page}
                parsed={currentParsed}
                loading={parseLoading}
                error={parseError}
                selectedSpans={selectedSpans}
                onReparse={() => void parsePage(page, true)}
                onRestartSidecar={restartSidecar}
              />
            )}
          </>
        ) : (
          <div className="welcome">
            <h2>{tab && !docError ? '加载中…' : '打开 PDF 开始'}</h2>
            <p className="muted">将 PDF 文件拖入窗口，或点击“打开”（Ctrl+O）</p>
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
      </main>

      <footer className="status">
        <span className={notice?.kind === 'error' ? 'err' : ''}>
          {busy ? `⏳ ${busy}…` : (notice?.text ?? '就绪')}
        </span>
        <span className="status-right">
          {hasDoc ? `第 ${page + 1}/${pageCount} 页 · 已选 ${selected.length} 页 · ` : ''}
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
    </div>
  )
}
