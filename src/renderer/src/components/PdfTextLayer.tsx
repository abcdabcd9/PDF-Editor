import { useEffect, useRef, useState } from 'react'
import { TextLayer, type PDFDocumentProxy } from '../pdf'

interface HighlightGroup {
  id: string
  rects: [number, number, number, number][]
  bounds: [number, number, number, number]
  hitPoint: { x: number; y: number }
}

interface Props {
  doc: PDFDocumentProxy
  pageIndex: number
  scale: number
  active: boolean
  onDeleteHighlight?(x: number, y: number): void
  onContextMenuSelection?(info: {
    clientX: number
    clientY: number
    pdfX: number
    pdfY: number
    selectedText?: string
    selectedBboxes?: [number, number, number, number][]
    hitHighlight?: { x: number; y: number }
  }): void
}

/** 找到距离 (clientX, clientY) 最近的文本 span 内的字符位置（用于空白处起拖锚定，避免跳到页面底部） */
function findNearestCaret(container: HTMLElement, clientX: number, clientY: number): { node: Text; offset: number } | null {
  const spans = container.querySelectorAll<HTMLSpanElement>('span')
  let bestSpan: HTMLSpanElement | null = null
  let bestDist = Infinity
  for (const sp of spans) {
    const child = sp.firstChild
    if (!child || child.nodeType !== Node.TEXT_NODE || !child.textContent) continue
    const r = sp.getBoundingClientRect()
    if (r.width === 0 || r.height === 0) continue
    const dy = clientY < r.top ? r.top - clientY : clientY > r.bottom ? clientY - r.bottom : 0
    const dx = clientX < r.left ? r.left - clientX : clientX > r.right ? clientX - r.right : 0
    const dist = dy * 4 + dx
    if (dist < bestDist) {
      bestDist = dist
      bestSpan = sp
    }
  }
  const textNode = bestSpan?.firstChild
  if (!bestSpan || !textNode || textNode.nodeType !== Node.TEXT_NODE) return null
  const r = bestSpan.getBoundingClientRect()
  const len = (textNode as Text).length
  if (clientX <= r.left) return { node: textNode as Text, offset: 0 }
  if (clientX >= r.right) return { node: textNode as Text, offset: len }
  const ratio = Math.max(0, Math.min(1, (clientX - r.left) / Math.max(1, r.width)))
  return { node: textNode as Text, offset: Math.round(ratio * len) }
}

/** 将 Range 客户端矩形按垂直重叠度合并为连续行级矩形（消除公式下标白块与多行重叠变深） */
function mergeRangeRects(
  range: Range,
  baseRect: DOMRect,
  horizontalGapTol: number
): [number, number, number, number][] {
  const raw: [number, number, number, number][] = []
  for (const rc of Array.from(range.getClientRects())) {
    if (rc.width < 1 || rc.height < 1) continue
    const x0 = Math.max(0, rc.left - baseRect.left)
    const y0 = Math.max(0, rc.top - baseRect.top)
    const x1 = Math.min(baseRect.width, rc.right - baseRect.left)
    const y1 = Math.min(baseRect.height, rc.bottom - baseRect.top)
    if (x1 > x0 && y1 > y0) raw.push([x0, y0, x1, y1])
  }
  if (raw.length === 0) return []
  const merged: [number, number, number, number][] = []
  for (const r of raw) {
    const rH = r[3] - r[1]
    let hit: [number, number, number, number] | null = null
    for (const m of merged) {
      const overlapY = Math.min(m[3], r[3]) - Math.max(m[1], r[1])
      const minH = Math.max(1, Math.min(m[3] - m[1], rH))
      const gap = Math.max(r[0] - m[2], m[0] - r[2])
      if (overlapY > minH * 0.3 && gap < horizontalGapTol) {
        hit = m
        break
      }
    }
    if (hit) {
      hit[0] = Math.min(hit[0], r[0])
      hit[1] = Math.min(hit[1], r[1])
      hit[2] = Math.max(hit[2], r[2])
      hit[3] = Math.max(hit[3], r[3])
    } else {
      merged.push([...r])
    }
  }
  merged.sort((a, b) => a[1] - b[1] || a[0] - b[0])
  for (let i = 1; i < merged.length; i++) {
    const prev = merged[i - 1]
    const cur = merged[i]
    const sameCol = Math.min(prev[2], cur[2]) > Math.max(prev[0], cur[0])
    if (sameCol && cur[1] < prev[3]) {
      const mid = (prev[3] + cur[1]) / 2
      prev[3] = mid
      cur[1] = mid
    }
  }
  return merged
}

/**
 * 基于 pdf.js 官方 TextLayer 的逐字精准划选层：
 * - 用独立 DOM ref + rAF 合并绘制选区高亮层（零 React 重渲染闪烁、零下标白块、零多行重叠变深）
 * - 放大后拖选接近画幅边缘时慢速平滑自动滚动
 * - 单击已有高光显示整个高光的虚线选中框，支持右键删除或 Delete 删除
 */
export default function PdfTextLayer({
  doc,
  pageIndex,
  scale,
  active,
  onDeleteHighlight,
  onContextMenuSelection
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null)
  const selLayerRef = useRef<HTMLDivElement>(null)
  const highlightsRef = useRef<HighlightGroup[]>([])
  const [visible, setVisible] = useState(false)
  const [selectedHl, setSelectedHl] = useState<HighlightGroup | null>(null)

  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const io = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), {
      rootMargin: '200px 0px'
    })
    io.observe(el)
    return () => io.disconnect()
  }, [])

  // 选中高光后支持 Delete/Backspace 直接删除、Escape 取消选中
  useEffect(() => {
    if (!selectedHl) return
    const onKey = (e: KeyboardEvent): void => {
      const tag = (e.target as HTMLElement)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
      if (e.key === 'Escape') {
        setSelectedHl(null)
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (!onDeleteHighlight) return
        e.preventDefault()
        const { x, y } = selectedHl.hitPoint
        setSelectedHl(null)
        onDeleteHighlight(x, y)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [selectedHl, onDeleteHighlight])

  // 渲染 pdf.js 官方逐字文本层 + 缓存当页高光批注分组
  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    container.innerHTML = ''
    if (selLayerRef.current) selLayerRef.current.innerHTML = ''
    highlightsRef.current = []
    setSelectedHl(null)
    if (!active || !visible) return

    let cancelled = false
    let layer: TextLayer | null = null
    ;(async () => {
      try {
        const page = await doc.getPage(pageIndex + 1)
        if (cancelled) return
        const viewport = page.getViewport({ scale })
        const baseViewport = page.getViewport({ scale: 1 })
        container.style.setProperty('--total-scale-factor', String(viewport.scale))
        container.style.width = `${viewport.width}px`
        container.style.height = `${viewport.height}px`
        if (selLayerRef.current) {
          selLayerRef.current.style.width = `${viewport.width}px`
          selLayerRef.current.style.height = `${viewport.height}px`
        }
        const [textContent, annots] = await Promise.all([
          page.getTextContent(),
          page.getAnnotations()
        ])
        if (cancelled) return

        const groups: HighlightGroup[] = []
        for (let idx = 0; idx < annots.length; idx++) {
          const a = annots[idx] as {
            id?: string
            subtype?: string
            rect?: number[]
            quadPoints?: Float32Array | number[]
          }
          if (a.subtype !== 'Highlight' && a.subtype !== 'Square') continue
          const rects: [number, number, number, number][] = []
          const qp = a.quadPoints
          if (a.subtype === 'Highlight' && qp && qp.length >= 8) {
            for (let i = 0; i + 7 < qp.length; i += 8) {
              const xs = [qp[i], qp[i + 2], qp[i + 4], qp[i + 6]]
              const ys = [qp[i + 1], qp[i + 3], qp[i + 5], qp[i + 7]]
              const [vx0, vy0] = baseViewport.convertToViewportPoint(Math.min(...xs), Math.max(...ys))
              const [vx1, vy1] = baseViewport.convertToViewportPoint(Math.max(...xs), Math.min(...ys))
              rects.push([Math.min(vx0, vx1), Math.min(vy0, vy1), Math.max(vx0, vx1), Math.max(vy0, vy1)])
            }
          } else if (Array.isArray(a.rect) && a.rect.length >= 4) {
            const [rx0, ry0, rx1, ry1] = a.rect
            const [vx0, vy0] = baseViewport.convertToViewportPoint(rx0, ry1)
            const [vx1, vy1] = baseViewport.convertToViewportPoint(rx1, ry0)
            rects.push([Math.min(vx0, vx1), Math.min(vy0, vy1), Math.max(vx0, vx1), Math.max(vy0, vy1)])
          }
          if (rects.length === 0) continue
          const bounds: [number, number, number, number] = [
            Math.min(...rects.map((r) => r[0])),
            Math.min(...rects.map((r) => r[1])),
            Math.max(...rects.map((r) => r[2])),
            Math.max(...rects.map((r) => r[3]))
          ]
          const first = rects[0]
          groups.push({
            id: String(a.id || `hl-${pageIndex}-${idx}`),
            rects,
            bounds,
            hitPoint: { x: (first[0] + first[2]) / 2, y: (first[1] + first[3]) / 2 }
          })
        }
        highlightsRef.current = groups

        // 渲染前再次清空并清除旧文档选区，严防新旧文本层叠加错位
        window.getSelection()?.removeAllRanges()
        container.innerHTML = ''
        layer = new TextLayer({
          textContentSource: textContent,
          container,
          viewport
        })
        await layer.render()
        if (cancelled) {
          layer.cancel()
          container.innerHTML = ''
          return
        }
        // 关键修复：插入文字/流式重排写入 PDF 后，新增文字在内容流中的顺序晚于原正文，
        // 导致 TextLayer DOM 顺序与视觉顺序不一致（拖选时直接跳过或跳到页尾）。
        // 在保持绝对定位坐标 1px 不动的前提下，按真实视觉阅读顺序（先行 cy、再列 left）重排全部 text span！
        const spans = Array.from(container.querySelectorAll<HTMLSpanElement>('span')).filter(
          (el) => el.childNodes.length > 0 && el.firstChild?.nodeType === Node.TEXT_NODE && Boolean(el.textContent)
        )
        if (spans.length > 1) {
          const items = spans.map((el) => {
            const r = el.getBoundingClientRect()
            return { el, left: r.left, cy: (r.top + r.bottom) / 2, h: Math.max(1, r.height) }
          })
          items.sort((a, b) => {
            const tol = Math.max(3, Math.min(a.h, b.h) * 0.45)
            if (Math.abs(a.cy - b.cy) > tol) return a.cy - b.cy
            return a.left - b.left
          })
          const frag = document.createDocumentFragment()
          for (const it of items) frag.appendChild(it.el)
          container.innerHTML = ''
          container.appendChild(frag)
        }
      } catch {
        /* 取消或文档销毁时忽略 */
      }
    })()

    return () => {
      cancelled = true
      layer?.cancel()
      container.innerHTML = ''
      if (selLayerRef.current) selLayerRef.current.innerHTML = ''
    }
  }, [active, visible, doc, pageIndex, scale])

  // 使用直接 DOM 操作 + rAF 绘制连续选区高亮（避免高频 setState 造成闪烁）
  useEffect(() => {
    const selLayer = selLayerRef.current
    if (!active || !visible || !selLayer) {
      if (selLayer) selLayer.innerHTML = ''
      return
    }
    let rafId = 0
    const paint = (): void => {
      rafId = 0
      const container = containerRef.current
      const target = selLayerRef.current
      if (!container || !target) return
      const sel = window.getSelection()
      if (!sel || sel.isCollapsed || sel.rangeCount === 0) {
        if (target.firstChild) target.innerHTML = ''
        return
      }
      const range = sel.getRangeAt(0)
      if (
        !container.contains(range.startContainer) &&
        !container.contains(range.endContainer) &&
        !range.intersectsNode(container)
      ) {
        if (target.firstChild) target.innerHTML = ''
        return
      }
      const baseRect = container.getBoundingClientRect()
      const merged = mergeRangeRects(range, baseRect, 26 * scale)
      const frag = document.createDocumentFragment()
      for (const [x0, y0, x1, y1] of merged) {
        const div = document.createElement('div')
        div.className = 'sel-hl-rect'
        div.style.left = `${x0}px`
        div.style.top = `${y0}px`
        div.style.width = `${x1 - x0}px`
        div.style.height = `${y1 - y0}px`
        frag.appendChild(div)
      }
      target.replaceChildren(frag)
    }
    const schedule = (): void => {
      if (!rafId) rafId = window.requestAnimationFrame(paint)
    }
    document.addEventListener('selectionchange', schedule)
    return () => {
      document.removeEventListener('selectionchange', schedule)
      if (rafId) window.cancelAnimationFrame(rafId)
    }
  }, [active, visible, scale])

  const findHighlightAt = (pdfX: number, pdfY: number): HighlightGroup | null => {
    const groups = highlightsRef.current
    for (let i = groups.length - 1; i >= 0; i--) {
      const g = groups[i]
      for (const [x0, y0, x1, y1] of g.rects) {
        if (pdfX >= x0 - 2 && pdfX <= x1 + 2 && pdfY >= y0 - 2 && pdfY <= y1 + 2) {
          return g
        }
      }
    }
    return null
  }

  if (!active) return null

  return (
    <>
      <div ref={selLayerRef} className="sel-hl-layer" aria-hidden="true" />
      <div
        ref={containerRef}
        className="textLayer pdf-text-layer"
        onMouseDown={(e) => {
          if (e.button !== 0 || e.ctrlKey || e.metaKey || e.altKey) return
          const container = containerRef.current
          if (!container) return
          const scroller = container.closest('.viewer') as HTMLElement | null
          const startedOnBlank = !(e.target as HTMLElement).closest('span')
          const startX = e.clientX
          const startY = e.clientY

          if (startedOnBlank) {
            const anchor = findNearestCaret(container, e.clientX, e.clientY)
            if (!anchor) return
            e.preventDefault()
            const sel = window.getSelection()
            if (sel) sel.setBaseAndExtent(anchor.node, anchor.offset, anchor.node, anchor.offset)
          }

          let lastX = e.clientX
          let lastY = e.clientY
          let moved = false
          let rafId = 0

          const tickLoop = (): void => {
            if (startedOnBlank && moved) {
              const focus = findNearestCaret(container, lastX, lastY)
              const curSel = window.getSelection()
              if (focus && curSel) {
                try {
                  curSel.extend(focus.node, focus.offset)
                } catch {
                  /* 忽略跨容器边界异常 */
                }
              }
            }
            if (scroller && moved) {
              const vr = scroller.getBoundingClientRect()
              const edge = 40
              let vx = 0
              let vy = 0
              if (lastY < vr.top + edge) vy = -Math.min(8, (vr.top + edge - lastY) * 0.14 + 1.5)
              else if (lastY > vr.bottom - edge) vy = Math.min(8, (lastY - (vr.bottom - edge)) * 0.14 + 1.5)
              if (lastX < vr.left + edge) vx = -Math.min(8, (vr.left + edge - lastX) * 0.14 + 1.5)
              else if (lastX > vr.right - edge) vx = Math.min(8, (lastX - (vr.right - edge)) * 0.14 + 1.5)
              if (vx !== 0 || vy !== 0) {
                scroller.scrollTop += vy
                scroller.scrollLeft += vx
              }
            }
            rafId = window.requestAnimationFrame(tickLoop)
          }

          const onMove = (ev: MouseEvent): void => {
            lastX = ev.clientX
            lastY = ev.clientY
            if (!moved && (Math.abs(lastX - startX) > 4 || Math.abs(lastY - startY) > 4)) {
              moved = true
              setSelectedHl(null)
            }
          }
          const onUp = (ev: MouseEvent): void => {
            window.removeEventListener('mousemove', onMove)
            window.removeEventListener('mouseup', onUp)
            window.removeEventListener('blur', onBlur)
            window.cancelAnimationFrame(rafId)
            if (!moved && containerRef.current) {
              const r = containerRef.current.getBoundingClientRect()
              const px = (ev.clientX - r.left) / scale
              const py = (ev.clientY - r.top) / scale
              const hit = findHighlightAt(px, py)
              if (hit) {
                window.getSelection()?.removeAllRanges()
                setSelectedHl(hit)
              } else {
                setSelectedHl(null)
              }
            }
          }
          const onBlur = (): void => {
            window.removeEventListener('mousemove', onMove)
            window.removeEventListener('mouseup', onUp)
            window.removeEventListener('blur', onBlur)
            window.cancelAnimationFrame(rafId)
          }
          window.addEventListener('mousemove', onMove)
          window.addEventListener('mouseup', onUp)
          window.addEventListener('blur', onBlur)
          rafId = window.requestAnimationFrame(tickLoop)
        }}
        onContextMenu={(e) => {
          if (!onContextMenuSelection || !containerRef.current) return
          const rect = containerRef.current.getBoundingClientRect()
          const pdfX = Math.max(0, Math.min(rect.width, e.clientX - rect.left)) / scale
          const pdfY = Math.max(0, Math.min(rect.height, e.clientY - rect.top)) / scale

          const hitGroup =
            findHighlightAt(pdfX, pdfY) ??
            (selectedHl &&
            pdfX >= selectedHl.bounds[0] - 2 &&
            pdfX <= selectedHl.bounds[2] + 2 &&
            pdfY >= selectedHl.bounds[1] - 2 &&
            pdfY <= selectedHl.bounds[3] + 2
              ? selectedHl
              : null)
          if (hitGroup) setSelectedHl(hitGroup)

          const sel = window.getSelection()
          const selectedText = sel && !sel.isCollapsed ? sel.toString() : ''
          const selectedBboxes: [number, number, number, number][] = []
          if (sel && !sel.isCollapsed && sel.rangeCount > 0) {
            const pxMerged = mergeRangeRects(sel.getRangeAt(0), rect, 22 * scale)
            for (const [x0, y0, x1, y1] of pxMerged) {
              selectedBboxes.push([x0 / scale, y0 / scale, x1 / scale, y1 / scale])
            }
          }
          e.preventDefault()
          e.stopPropagation()
          onContextMenuSelection({
            clientX: e.clientX,
            clientY: e.clientY,
            pdfX,
            pdfY,
            selectedText: selectedText.trim() ? selectedText : undefined,
            selectedBboxes: selectedBboxes.length > 0 ? selectedBboxes : undefined,
            hitHighlight: hitGroup ? hitGroup.hitPoint : undefined
          })
        }}
      />
      {selectedHl && (
        <div
          className="highlight-select-box"
          style={{
            left: selectedHl.bounds[0] * scale - 3,
            top: selectedHl.bounds[1] * scale - 2,
            width: Math.max(8, (selectedHl.bounds[2] - selectedHl.bounds[0]) * scale + 6),
            height: Math.max(8, (selectedHl.bounds[3] - selectedHl.bounds[1]) * scale + 4)
          }}
        />
      )}
    </>
  )
}
