import { useEffect, useRef, useState } from 'react'
import PageCanvas from './PageCanvas'
import PdfTextLayer from './PdfTextLayer'
import TextOverlay, { type EditTool } from './TextOverlay'
import NoteBubbleLayer from './NoteBubbleLayer'
import type { PDFDocumentProxy } from '../pdf'
import type { ParseTextResult, SearchMatch } from '@shared/ipc'
import type { PanModifier } from './SettingsModal'

interface Props {
  doc: PDFDocumentProxy
  pageCount: number
  scale: number
  /** 外部请求跳转：每次递增 nonce 触发 */
  jump: { page: number; nonce: number } | null
  onPageChange(i: number): void
  onWheelZoom?(dir: 1 | -1): void
  editMode?: boolean
  editTool?: EditTool
  parsedPages?: Record<number, ParseTextResult>
  selectedSpanPage?: number
  selectedSpanIds?: Set<string>
  selectedSpanByPage?: Record<number, Set<string>>
  highlightFontName?: string | null
  inkColor?: string
  inkWidth?: number
  viewMode?: 'continuous' | 'dual'
  currentPage?: number
  panModifier?: PanModifier
  panWithMiddleClick?: boolean
  onSelectSpans?(pageIndex: number, ids: string[], add: boolean): void
  onPlaceText?(pageIndex: number, x: number, y: number): void
  onPlaceNote?(pageIndex: number, x: number, y: number): void
  onPlaceWatermark?(offsetX: number, offsetY: number): void
  onHighlight?(pageIndex: number, bbox: [number, number, number, number]): void
  onPickSigBox?(pageIndex: number, bbox: [number, number, number, number]): void
  onInk?(pageIndex: number, points: [number, number][]): void
  onShiftAt?(pageIndex: number, y: number): void
  onMoveSpans?(pageIndex: number, spans: import('@shared/ipc').TextSpan[], dx: number, dy: number): void
  onDeleteHighlight?(pageIndex: number, x: number, y: number): void
  onContextMenuSpans?(
    pageIndex: number,
    info: {
      clientX: number
      clientY: number
      pdfX: number
      pdfY: number
      spanId?: string
      selectedText?: string
      selectedBboxes?: [number, number, number, number][]
      hitHighlight?: { x: number; y: number }
    }
  ): void
  searchMatches?: SearchMatch[]
  activeMatchIndex?: number
}

export default function Viewer({
  doc,
  pageCount,
  scale,
  jump,
  onPageChange,
  onWheelZoom,
  editMode,
  editTool = 'select',
  parsedPages,
  selectedSpanPage,
  selectedSpanIds,
  selectedSpanByPage,
  highlightFontName,
  inkColor,
  inkWidth,
  viewMode = 'continuous',
  panModifier = 'ctrl',
  panWithMiddleClick = true,
  onSelectSpans,
  onPlaceText,
  onPlaceNote,
  onPlaceWatermark,
  onHighlight,
  onPickSigBox,
  onInk,
  onShiftAt,
  onMoveSpans,
  onDeleteHighlight,
  onContextMenuSpans,
  searchMatches,
  activeMatchIndex
}: Props) {
  const scroller = useRef<HTMLDivElement>(null)
  const panState = useRef<{ x: number; y: number; left: number; top: number } | null>(null)
  const [panning, setPanning] = useState(false)
  const [panKeyDown, setPanKeyDown] = useState(false)
  const [base, setBase] = useState<{ w: number; h: number }>({ w: 595, h: 842 })

  const showTextLayer = (!editMode || editTool === 'select') && editTool !== 'sigbox'
  const showGrabCursor = editTool === 'pan' || panKeyDown

  useEffect(() => {
    const matchesKey = (e: KeyboardEvent): boolean => {
      if (panModifier === 'ctrl') return e.key === 'Control' || e.ctrlKey || e.metaKey
      if (panModifier === 'alt') return e.key === 'Alt' || e.altKey
      if (panModifier === 'shift') return e.key === 'Shift' || e.shiftKey
      return e.code === 'Space'
    }
    const down = (e: KeyboardEvent): void => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement).tagName)) return
      if (matchesKey(e)) setPanKeyDown(true)
    }
    const up = (e: KeyboardEvent): void => {
      if (panModifier === 'ctrl' && (e.key === 'Control' || e.key === 'Meta' || (!e.ctrlKey && !e.metaKey))) {
        setPanKeyDown(false)
      } else if (panModifier === 'alt' && (e.key === 'Alt' || !e.altKey)) {
        setPanKeyDown(false)
      } else if (panModifier === 'shift' && (e.key === 'Shift' || !e.shiftKey)) {
        setPanKeyDown(false)
      } else if (panModifier === 'space' && e.code === 'Space') {
        setPanKeyDown(false)
      }
    }
    const onBlur = (): void => setPanKeyDown(false)
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', onBlur)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      window.removeEventListener('blur', onBlur)
    }
  }, [panModifier])

  // Ctrl + 鼠标滚轮放大缩小（必须 passive: false 才能阻止浏览器默认缩放）
  const wheelZoomRef = useRef(onWheelZoom)
  wheelZoomRef.current = onWheelZoom
  useEffect(() => {
    const el = scroller.current
    if (!el) return
    const onWheel = (e: WheelEvent): void => {
      if (!(e.ctrlKey || e.metaKey)) return
      e.preventDefault()
      if (e.deltaY === 0) return
      wheelZoomRef.current?.(e.deltaY < 0 ? 1 : -1)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  // 抓手平移：拖动期间绑定 window 监听，防止拖出容器中断
  useEffect(() => {
    if (!panning) return
    const onMove = (e: MouseEvent): void => {
      const p = panState.current
      const el = scroller.current
      if (!p || !el) return
      el.scrollLeft = p.left - (e.clientX - p.x)
      el.scrollTop = p.top - (e.clientY - p.y)
    }
    const onUp = (): void => {
      panState.current = null
      setPanning(false)
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
    return () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
  }, [panning])

  const onPanStart = (e: React.MouseEvent): void => {
    const el = scroller.current
    if (!el) return
    const isMiddle = e.button === 1 && panWithMiddleClick
    const modPressed =
      (panModifier === 'ctrl' && (e.ctrlKey || e.metaKey)) ||
      (panModifier === 'alt' && e.altKey) ||
      (panModifier === 'shift' && e.shiftKey) ||
      (panModifier === 'space' && panKeyDown)
    const isLeftPan = e.button === 0 && (editTool === 'pan' || modPressed)
    if (!isMiddle && !isLeftPan) return
    e.preventDefault()
    window.getSelection()?.removeAllRanges()
    panState.current = { x: e.clientX, y: e.clientY, left: el.scrollLeft, top: el.scrollTop }
    setPanning(true)
  }

  useEffect(() => {
    let alive = true
    doc.getPage(1).then((p) => {
      const v = p.getViewport({ scale: 1 })
      if (alive) setBase({ w: v.width, h: v.height })
    })
    return () => {
      alive = false
    }
  }, [doc])

  useEffect(() => {
    if (!jump) return
    scroller.current
      ?.querySelector<HTMLElement>(`[data-page="${jump.page}"]`)
      ?.scrollIntoView({ block: 'start' })
  }, [jump])

  const onScroll = (): void => {
    const el = scroller.current
    if (!el) return
    const top = el.getBoundingClientRect().top
    let best = 0
    const nodes = el.querySelectorAll<HTMLElement>('[data-page]')
    for (const n of nodes) {
      if (n.getBoundingClientRect().top - top <= el.clientHeight * 0.3) best = Number(n.dataset.page)
      else break
    }
    onPageChange(best)
  }

  const visibleIndices = Array.from({ length: pageCount }, (_, i) => i)

  return (
    <div
      className={
        'viewer' +
        (showGrabCursor ? ' can-pan' : '') +
        (panning ? ' panning' : '') +
        (viewMode === 'dual' ? ' mode-dual' : '')
      }
      ref={scroller}
      onScroll={onScroll}
      onMouseDown={onPanStart}
    >
      {visibleIndices.map((i) => {
        const parsed = editMode ? parsedPages?.[i] : undefined
        const pageMatches = searchMatches
          ? searchMatches
              .map((m, idx) => ({ m, idx }))
              .filter(({ m }) => m.pageIndex === i)
          : []
        const searchLayer =
          pageMatches.length > 0 ? (
            <div className="search-layer">
              {pageMatches.map(({ m, idx }) => (
                <div
                  key={idx}
                  className={'search-hit' + (idx === activeMatchIndex ? ' active' : '')}
                  style={{
                    left: m.bbox[0] * scale,
                    top: m.bbox[1] * scale,
                    width: Math.max(4, (m.bbox[2] - m.bbox[0]) * scale),
                    height: Math.max(4, (m.bbox[3] - m.bbox[1]) * scale)
                  }}
                />
              ))}
            </div>
          ) : null
        const overlay = (
          <>
            {searchLayer}
            {showTextLayer ? (
              <PdfTextLayer
                doc={doc}
                pageIndex={i}
                scale={scale}
                active={showTextLayer}
                onDeleteHighlight={
                  onDeleteHighlight ? (x, y) => onDeleteHighlight(i, x, y) : undefined
                }
                onContextMenuSelection={
                  onContextMenuSpans ? (info) => onContextMenuSpans(i, info) : undefined
                }
              />
            ) : null}
            {(editMode && onSelectSpans && editTool !== 'select') || editTool === 'sigbox' ? (
              <TextOverlay
                parsed={parsed}
                scale={scale}
                tool={editTool}
                highlightFontName={highlightFontName}
                inkColor={inkColor}
                inkWidth={inkWidth}
                selectedIds={
                  selectedSpanByPage?.[i] ??
                  (selectedSpanPage === i && selectedSpanIds ? selectedSpanIds : new Set())
                }
                onSelect={(ids, add) => onSelectSpans?.(i, ids, add)}
                onPlaceText={(x, y) => onPlaceText?.(i, x, y)}
                onPlaceNote={(x, y) => onPlaceNote?.(i, x, y)}
                onPlaceWatermark={(offX, offY) => onPlaceWatermark?.(offX, offY)}
                onHighlight={(bbox) => onHighlight?.(i, bbox)}
                onPickSigBox={(bbox) => onPickSigBox?.(i, bbox)}
                onInk={(pts) => onInk?.(i, pts)}
                onShiftAt={(y) => onShiftAt?.(i, y)}
                onMoveSpans={(spans, dx, dy) => onMoveSpans?.(i, spans, dx, dy)}
              />
            ) : null}
            <NoteBubbleLayer doc={doc} pageIndex={i} scale={scale} />
          </>
        )
        return (
          <div key={i} data-page={i} className="vpage">
            <PageCanvas
              doc={doc}
              pageIndex={i}
              scale={scale}
              placeholder={{ w: base.w * scale, h: base.h * scale }}
              className="vpage-canvas"
              overlay={overlay}
            />
          </div>
        )
      })}
    </div>
  )
}
