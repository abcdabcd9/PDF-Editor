import { useEffect, useRef, useState } from 'react'
import type { ParseTextResult, TextSpan } from '@shared/ipc'

export type EditTool = 'select' | 'pan' | 'text' | 'highlight' | 'note' | 'ink' | 'shift' | 'watermark'

interface Props {
  parsed?: ParseTextResult
  scale: number
  tool: EditTool
  selectedIds: Set<string>
  highlightFontName?: string | null
  inkColor?: string
  inkWidth?: number
  onSelect(ids: string[], add: boolean): void
  onPlaceText?(x: number, y: number): void
  onPlaceNote?(x: number, y: number): void
  onPlaceWatermark?(offsetX: number, offsetY: number): void
  onHighlight?(bbox: [number, number, number, number]): void
  onInk?(points: [number, number][]): void
  onShiftAt?(y: number): void
  onMoveSpans?(spans: TextSpan[], dx: number, dy: number): void
}

interface Box {
  x0: number
  y0: number
  x1: number
  y1: number
}

function intersects(a: Box, b: Box): boolean {
  return a.x0 <= b.x1 && a.x1 >= b.x0 && a.y0 <= b.y1 && a.y1 >= b.y0
}

export default function TextOverlay({
  parsed,
  scale,
  tool,
  selectedIds,
  highlightFontName,
  inkColor = '#e6331a',
  inkWidth = 2.5,
  onSelect,
  onPlaceText,
  onPlaceNote,
  onPlaceWatermark,
  onHighlight,
  onInk,
  onShiftAt,
  onMoveSpans
}: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const dragStart = useRef<{ x: number; y: number } | null>(null)
  const inkPoints = useRef<[number, number][]>([])
  const [marquee, setMarquee] = useState<Box | null>(null)
  const marqueeRef = useRef<Box | null>(null)
  const [draggingActive, setDraggingActive] = useState(false)
  const [inkPreview, setInkPreview] = useState<[number, number][]>([])
  const [hoverY, setHoverY] = useState<number | null>(null)
  const [hoverPt, setHoverPt] = useState<{ x: number; y: number; cx: number; cy: number; snappedX: boolean; snappedY: boolean } | null>(null)
  const [spanDrag, setSpanDrag] = useState<{
    spans: TextSpan[]
    originBox: Box
    startX: number
    startY: number
    dxPt: number
    dyPt: number
    guideX?: number
    guideY?: number
    label: string
  } | null>(null)
  const spanDragRef = useRef<typeof spanDrag>(null)
  const [textSnap, setTextSnap] = useState<{
    x: number
    y: number
    guideY: number
    guideX?: number
    caretX?: number
    snapped: boolean
    inline: boolean
    label: string
  } | null>(null)

  const computeTextSnap = (rawX: number, rawY: number) => {
    const px = rawX / scale
    const py = rawY / scale
    if (!parsed || parsed.spans.length === 0) {
      return { x: rawX, y: rawY, guideY: rawY, snapped: false, inline: false, label: '在此处插入文字' }
    }
    let best: TextSpan | null = null
    let bestScore = Infinity
    for (const s of parsed.spans) {
      if (!s.text.trim()) continue
      const [bx0, by0, bx1, by1] = s.bbox
      const cy = (by0 + by1) / 2
      const dy = Math.abs(cy - py)
      if (dy > 26) continue
      const dx = px < bx0 ? bx0 - px : px > bx1 ? px - bx1 : 0
      const score = dy * 2.0 + dx * 0.45
      if (score < bestScore) {
        bestScore = score
        best = s
      }
    }
    // 1. 光标落在该行垂直范围内 → 行内基线吸附（支持插入到行中间并向后顺延）
    if (best) {
      const [bx0, by0, bx1, by1] = best.bbox
      if (py >= by0 - 2 && py <= by1 + 2) {
        const clampedX = Math.max(bx0, px)
        const atEnd = px >= bx1 - 4
        return {
          x: (atEnd ? bx1 + 3 : clampedX) * scale,
          y: by0 * scale,
          guideY: by1 * scale,
          caretX: (atEnd ? bx1 + 3 : clampedX) * scale,
          snapped: true,
          inline: true,
          label: atEnd ? `行末接续 · 对齐「${best.text.slice(-8)}」` : `行内基线对齐 · 在此顺延插入`
        }
      }
    }
    // 2. 空白位置 → 查找上方最近行与下方最近行，自动垂直居中均分间距并左对齐
    let above: TextSpan | null = null
    let below: TextSpan | null = null
    for (const s of parsed.spans) {
      if (!s.text.trim()) continue
      if (s.bbox[3] <= py + 1) {
        if (!above || s.bbox[3] > above.bbox[3]) above = s
      } else if (s.bbox[1] >= py - 1) {
        if (!below || s.bbox[1] < below.bbox[1]) below = s
      }
    }
    if (above && below && below.bbox[1] - above.bbox[3] >= 6) {
      const gap = below.bbox[1] - above.bbox[3]
      const estH = Math.max(8, Math.min(above.bbox[3] - above.bbox[1], gap * 0.85))
      const midY = above.bbox[3] + (gap - estH) / 2
      const alignX = Math.abs(px - below.bbox[0]) < Math.abs(px - above.bbox[0]) ? below.bbox[0] : above.bbox[0]
      const topDist = Math.round(midY - above.bbox[3])
      const botDist = Math.round(below.bbox[1] - (midY + estH))
      return {
        x: alignX * scale,
        y: midY * scale,
        guideY: (midY + estH / 2) * scale,
        guideX: alignX * scale,
        snapped: true,
        inline: false,
        label: `空白居中 · 距上 ${topDist}pt / 距下 ${botDist}pt`
      }
    }
    if (best) {
      const [bx0, by0, , by1] = best.bbox
      const lineH = Math.max(8, by1 - by0)
      if (py < by0) {
        return {
          x: bx0 * scale,
          y: Math.max(0, by0 - lineH - 2) * scale,
          guideY: by0 * scale,
          guideX: bx0 * scale,
          snapped: true,
          inline: false,
          label: `吸附至上方 · 与「${best.text.slice(0, 10)}」左对齐`
        }
      }
      return {
        x: bx0 * scale,
        y: (by1 + 2) * scale,
        guideY: by1 * scale,
        guideX: bx0 * scale,
        snapped: true,
        inline: false,
        label: `吸附至下方 · 与「${best.text.slice(0, 10)}」左对齐`
      }
    }
    return { x: rawX, y: rawY, guideY: rawY, snapped: false, inline: false, label: '在此处插入文字' }
  }

  const getLocalPoint = (clientX: number, clientY: number): { x: number; y: number } => {
    const r = ref.current!.getBoundingClientRect()
    return {
      x: Math.max(0, Math.min(r.width, clientX - r.left)),
      y: Math.max(0, Math.min(r.height, clientY - r.top))
    }
  }

  // 拖动框选/高亮/画笔时绑定 window 监听，拖出页面边界不中断，并在靠近/越过视口边缘时自动滚动
  useEffect(() => {
    if (!draggingActive) return
    let lastClientX = 0
    let lastClientY = 0
    let hasCursor = false
    let rafId = 0

    const updateFromCursor = (clientX: number, clientY: number): void => {
      if (!ref.current) return
      const pt = getLocalPoint(clientX, clientY)
      if (tool === 'ink' && inkPoints.current.length > 0) {
        inkPoints.current.push([pt.x, pt.y])
        setInkPreview([...inkPoints.current])
        return
      }
      if (!dragStart.current) return
      const box: Box = {
        x0: Math.min(dragStart.current.x, pt.x),
        y0: Math.min(dragStart.current.y, pt.y),
        x1: Math.max(dragStart.current.x, pt.x),
        y1: Math.max(dragStart.current.y, pt.y)
      }
      marqueeRef.current = box
      setMarquee(box)
    }

    const tickScroll = (): void => {
      const scroller = ref.current?.closest('.viewer') as HTMLElement | null
      if (scroller && hasCursor) {
        const vr = scroller.getBoundingClientRect()
        const edge = 36
        let vx = 0
        let vy = 0
        if (lastClientX < vr.left + edge) vx = -Math.min(24, (vr.left + edge - lastClientX) * 0.4 + 4)
        else if (lastClientX > vr.right - edge) vx = Math.min(24, (lastClientX - (vr.right - edge)) * 0.4 + 4)
        if (lastClientY < vr.top + edge) vy = -Math.min(24, (vr.top + edge - lastClientY) * 0.4 + 4)
        else if (lastClientY > vr.bottom - edge) vy = Math.min(24, (lastClientY - (vr.bottom - edge)) * 0.4 + 4)
        if (vx !== 0 || vy !== 0) {
          const prevL = scroller.scrollLeft
          const prevT = scroller.scrollTop
          scroller.scrollLeft += vx
          scroller.scrollTop += vy
          if (scroller.scrollLeft !== prevL || scroller.scrollTop !== prevT) {
            updateFromCursor(lastClientX, lastClientY)
          }
        }
      }
      rafId = window.requestAnimationFrame(tickScroll)
    }

    const onMove = (e: MouseEvent): void => {
      lastClientX = e.clientX
      lastClientY = e.clientY
      hasCursor = true
      updateFromCursor(e.clientX, e.clientY)
    }
    const onUp = (e: MouseEvent): void => {
      setDraggingActive(false)
      if (tool === 'ink' && inkPoints.current.length > 0) {
        const pts = inkPoints.current
        inkPoints.current = []
        setInkPreview([])
        if (pts.length >= 2) {
          onInk?.(pts.map(([x, y]) => [x / scale, y / scale]))
        }
        return
      }
      if (!dragStart.current) return
      const box = marqueeRef.current
      dragStart.current = null
      marqueeRef.current = null
      setMarquee(null)
      if (!box) return
      const moved = box.x1 - box.x0 > 4 || box.y1 - box.y0 > 4
      if (tool === 'highlight') {
        if (moved) {
          onHighlight?.([box.x0 / scale, box.y0 / scale, box.x1 / scale, box.y1 / scale])
        }
        return
      }
      if (!moved) {
        if (!e.ctrlKey && !e.shiftKey) onSelect([], false)
        return
      }
      if (!parsed) return
      const pdfBox: Box = {
        x0: box.x0 / scale,
        y0: box.y0 / scale,
        x1: box.x1 / scale,
        y1: box.y1 / scale
      }
      const hits = parsed.spans
        .filter((s: TextSpan) =>
          intersects(pdfBox, { x0: s.bbox[0], y0: s.bbox[1], x1: s.bbox[2], y1: s.bbox[3] })
        )
        .map((s) => s.id)
      onSelect(hits, e.ctrlKey || e.shiftKey)
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
    rafId = window.requestAnimationFrame(tickScroll)
    return () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
      window.cancelAnimationFrame(rafId)
    }
  }, [draggingActive, tool, parsed, scale, onSelect, onHighlight, onInk])

  // 自由拖拽已选中的文本块（带磁吸对齐参考线与间距提示）
  useEffect(() => {
    if (!spanDrag) return
    const SNAP_TOL = 4.5
    const onMove = (e: MouseEvent): void => {
      const cur = spanDragRef.current
      if (!cur || !parsed) return
      const pt = getLocalPoint(e.clientX, e.clientY)
      let dxPt = (pt.x - cur.startX) / scale
      let dyPt = (pt.y - cur.startY) / scale
      const moveIds = new Set(cur.spans.map((s) => s.id))
      const others = parsed.spans.filter((s) => !moveIds.has(s.id) && s.text.trim())

      const nx0 = cur.originBox.x0 + dxPt
      const nx1 = cur.originBox.x1 + dxPt
      const ncx = (nx0 + nx1) / 2
      const ny0 = cur.originBox.y0 + dyPt
      const ny1 = cur.originBox.y1 + dyPt
      const ncy = (ny0 + ny1) / 2

      let bestXDelta = Infinity
      let guideX: number | undefined
      let bestYDelta = Infinity
      let guideY: number | undefined
      const notes: string[] = []

      for (const o of others) {
        const [ox0, oy0, ox1, oy1] = o.bbox
        const ocx = (ox0 + ox1) / 2
        const ocy = (oy0 + oy1) / 2
        // 水平方向对齐：左 / 右 / 中
        for (const [mine, target] of [
          [nx0, ox0],
          [nx1, ox1],
          [ncx, ocx]
        ] as [number, number][]) {
          const d = target - mine
          if (Math.abs(d) < SNAP_TOL && Math.abs(d) < Math.abs(bestXDelta)) {
            bestXDelta = d
            guideX = target * scale
          }
        }
        // 垂直方向对齐：顶 / 底(基线) / 中
        for (const [mine, target] of [
          [ny0, oy0],
          [ny1, oy1],
          [ncy, ocy]
        ] as [number, number][]) {
          const d = target - mine
          if (Math.abs(d) < SNAP_TOL && Math.abs(d) < Math.abs(bestYDelta)) {
            bestYDelta = d
            guideY = target * scale
          }
        }
      }
      if (Math.abs(bestXDelta) < SNAP_TOL) {
        dxPt += bestXDelta
        notes.push('X对齐')
      }
      if (Math.abs(bestYDelta) < SNAP_TOL) {
        dyPt += bestYDelta
        notes.push('Y对齐')
      }

      // 等距吸附：如果落在两行之间的中点附近，自动居中均分间距
      let above: TextSpan | null = null
      let below: TextSpan | null = null
      const testY0 = cur.originBox.y0 + dyPt
      const testY1 = cur.originBox.y1 + dyPt
      const testCy = (testY0 + testY1) / 2
      for (const o of others) {
        if (o.bbox[3] <= testCy) {
          if (!above || o.bbox[3] > above.bbox[3]) above = o
        } else if (o.bbox[1] >= testCy) {
          if (!below || o.bbox[1] < below.bbox[1]) below = o
        }
      }
      if (above && below && below.bbox[1] - above.bbox[3] >= 6) {
        const gap = below.bbox[1] - above.bbox[3]
        const h = testY1 - testY0
        const midY0 = above.bbox[3] + (gap - h) / 2
        const diff = midY0 - testY0
        if (Math.abs(diff) < 5) {
          dyPt += diff
          guideY = (above.bbox[3] + gap / 2) * scale
          notes.push(`居中均分`)
        }
      }

      const next = {
        ...cur,
        dxPt: Number(dxPt.toFixed(1)),
        dyPt: Number(dyPt.toFixed(1)),
        guideX,
        guideY,
        label: `Δ ${dxPt.toFixed(1)}, ${dyPt.toFixed(1)} pt${notes.length ? ' · ' + notes.join(' / ') : ''}`
      }
      spanDragRef.current = next
      setSpanDrag(next)
    }
    const onUp = (): void => {
      const cur = spanDragRef.current
      spanDragRef.current = null
      setSpanDrag(null)
      if (!cur) return
      if (Math.abs(cur.dxPt) >= 1.5 || Math.abs(cur.dyPt) >= 1.5) {
        onMoveSpans?.(cur.spans, cur.dxPt, cur.dyPt)
      }
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
    return () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
  }, [Boolean(spanDrag), parsed, scale, onMoveSpans])

  const onMouseDown = (e: React.MouseEvent): void => {
    if (tool === 'pan') return
    if (e.button !== 0) return
    const pt = getLocalPoint(e.clientX, e.clientY)

    if (tool === 'text') {
      e.preventDefault()
      const snap = computeTextSnap(pt.x, pt.y)
      onPlaceText?.(snap.x / scale, snap.y / scale)
      return
    }
    if (tool === 'note') {
      e.preventDefault()
      onPlaceNote?.(pt.x / scale, pt.y / scale)
      return
    }
    if (tool === 'watermark') {
      e.preventDefault()
      const el = ref.current
      const w = el ? el.clientWidth : 595 * scale
      const h = el ? el.clientHeight : 842 * scale
      const cx = w / 2
      const cy = h / 2
      const sx = Math.abs(pt.x - cx) < 18 ? cx : pt.x
      const sy = Math.abs(pt.y - cy) < 18 ? cy : pt.y
      const offX = Math.round((sx - cx) / scale)
      const offY = Math.round((sy - cy) / scale)
      onPlaceWatermark?.(offX, offY)
      return
    }
    if (tool === 'shift') {
      e.preventDefault()
      onShiftAt?.(pt.y / scale)
      return
    }
    if (tool === 'ink') {
      e.preventDefault()
      inkPoints.current = [[pt.x, pt.y]]
      setInkPreview([[pt.x, pt.y]])
      setDraggingActive(true)
      return
    }
    if (tool === 'highlight') {
      e.preventDefault()
      dragStart.current = pt
      const b = { x0: pt.x, y0: pt.y, x1: pt.x, y1: pt.y }
      marqueeRef.current = b
      setMarquee(b)
      setDraggingActive(true)
      return
    }
    // select 模式：如果点在 span 上，交给 span 的 click 处理
    if ((e.target as HTMLElement).dataset.spanId) return
    e.preventDefault()
    dragStart.current = pt
    const b = { x0: pt.x, y0: pt.y, x1: pt.x, y1: pt.y }
    marqueeRef.current = b
    setMarquee(b)
    setDraggingActive(true)
  }

  const onMouseMove = (e: React.MouseEvent): void => {
    const pt = getLocalPoint(e.clientX, e.clientY)
    if (tool === 'shift') {
      setHoverY(pt.y)
    } else if (tool === 'text') {
      setTextSnap(computeTextSnap(pt.x, pt.y))
    } else if (tool === 'note' || tool === 'watermark') {
      const el = ref.current
      const cx = el ? el.clientWidth / 2 : 297.5 * scale
      const cy = el ? el.clientHeight / 2 : 421 * scale
      const snappedX = Math.abs(pt.x - cx) < 18
      const snappedY = Math.abs(pt.y - cy) < 18
      setHoverPt({
        x: snappedX ? cx : pt.x,
        y: snappedY ? cy : pt.y,
        cx,
        cy,
        snappedX,
        snappedY
      })
    }
  }

  return (
    <div
      ref={ref}
      className={'text-overlay tool-' + tool}
      onMouseDown={onMouseDown}
      onMouseMove={onMouseMove}
      onDoubleClick={(e) => {
        if (tool !== 'select') return
        if ((e.target as HTMLElement).dataset.spanId) return
        const pt = getLocalPoint(e.clientX, e.clientY)
        const snap = computeTextSnap(pt.x, pt.y)
        onPlaceText?.(snap.x / scale, snap.y / scale)
      }}
      onMouseLeave={() => {
        setHoverY(null)
        setTextSnap(null)
        setHoverPt(null)
      }}
    >
      {spanDrag && (
        <>
          {spanDrag.guideX !== undefined && (
            <div className="text-snap-vguide" style={{ left: spanDrag.guideX }} />
          )}
          {spanDrag.guideY !== undefined && (
            <div className="text-snap-guide" style={{ top: spanDrag.guideY }} />
          )}
          <div
            className="text-ghost-box is-snapped"
            style={{
              left: (spanDrag.originBox.x0 + spanDrag.dxPt) * scale,
              top: (spanDrag.originBox.y0 + spanDrag.dyPt) * scale,
              width: Math.max(24, (spanDrag.originBox.x1 - spanDrag.originBox.x0) * scale),
              height: Math.max(16, (spanDrag.originBox.y1 - spanDrag.originBox.y0) * scale)
            }}
          >
            <span>{spanDrag.label}</span>
          </div>
        </>
      )}
      {highlightFontName &&
        parsed?.spans
          .filter((s) => {
            const norm = (str: string) => str.toLowerCase().replace(/^[a-z]{6}\+/, '').replace(/[\s\-_]+/g, '')
            const t = norm(highlightFontName)
            const f = norm(s.font)
            return Boolean(t && (f === t || f.startsWith(t) || t.startsWith(f)))
          })
          .map((s) => {
            const [x0, y0, x1, y1] = s.bbox
            return (
              <div
                key={`fh-${s.id}`}
                className="font-hit-box"
                style={{
                  left: x0 * scale,
                  top: y0 * scale,
                  width: Math.max(2, (x1 - x0) * scale),
                  height: Math.max(2, (y1 - y0) * scale)
                }}
              />
            )
          })}
      {tool === 'text' && textSnap && (
        <>
          {textSnap.snapped && (
            <div className="text-snap-guide" style={{ top: textSnap.guideY }} />
          )}
          {textSnap.snapped && textSnap.guideX !== undefined && (
            <div className="text-snap-vguide" style={{ left: textSnap.guideX }} />
          )}
          {textSnap.inline && textSnap.caretX !== undefined && (
            <div
              className="text-inline-caret"
              style={{
                left: textSnap.caretX,
                top: textSnap.y,
                height: Math.max(12, textSnap.guideY - textSnap.y)
              }}
            />
          )}
          <div
            className={'text-ghost-box' + (textSnap.snapped ? ' is-snapped' : '')}
            style={{
              left: textSnap.x,
              top: textSnap.y,
              width: Math.max(120, 185 * scale),
              height: Math.max(20, 22 * scale)
            }}
          >
            <span>{textSnap.label}</span>
          </div>
        </>
      )}
      {tool === 'select' &&
        parsed?.spans.map((s) => {
          const [x0, y0, x1, y1] = s.bbox
          const selected = selectedIds.has(s.id)
          return (
            <div
              key={s.id}
              data-span-id={s.id}
              className={'text-span' + (selected ? ' selected' : '')}
              style={{
                left: x0 * scale,
                top: y0 * scale,
                width: Math.max(2, (x1 - x0) * scale),
                height: Math.max(2, (y1 - y0) * scale)
              }}
              title={`${s.font} · ${s.size}pt · ${s.color}（选中后可直接拖拽移动）`}
              onMouseDown={(e) => {
                if (e.button !== 0 || !selected || !onMoveSpans || !parsed) return
                e.stopPropagation()
                const pt = getLocalPoint(e.clientX, e.clientY)
                const moving = parsed.spans.filter((sp) => selectedIds.has(sp.id))
                if (moving.length === 0) return
                const originBox: Box = {
                  x0: Math.min(...moving.map((sp) => sp.bbox[0])),
                  y0: Math.min(...moving.map((sp) => sp.bbox[1])),
                  x1: Math.max(...moving.map((sp) => sp.bbox[2])),
                  y1: Math.max(...moving.map((sp) => sp.bbox[3]))
                }
                const init = {
                  spans: moving,
                  originBox,
                  startX: pt.x,
                  startY: pt.y,
                  dxPt: 0,
                  dyPt: 0,
                  label: '拖拽移动（自动磁吸对齐）'
                }
                spanDragRef.current = init
                setSpanDrag(init)
              }}
              onClick={(e) => {
                e.stopPropagation()
                onSelect([s.id], e.ctrlKey || e.shiftKey)
              }}
            />
          )
        })}
      {marquee && (
        <div
          className={tool === 'highlight' ? 'marquee highlight' : 'marquee'}
          style={{
            left: marquee.x0,
            top: marquee.y0,
            width: marquee.x1 - marquee.x0,
            height: marquee.y1 - marquee.y0
          }}
        />
      )}
      {tool === 'note' && hoverPt && (
        <div
          className="text-ghost-box is-snapped"
          style={{
            left: hoverPt.x - 10,
            top: hoverPt.y - 10,
            width: 132,
            height: 26,
            borderColor: '#f59e0b',
            background: 'rgba(245, 158, 11, 0.16)',
            color: '#b45309'
          }}
        >
          <span>点击此处放置便签</span>
        </div>
      )}
      {tool === 'watermark' && hoverPt && (
        <>
          {hoverPt.snappedX && <div className="text-snap-vguide" style={{ left: hoverPt.cx }} />}
          {hoverPt.snappedY && <div className="text-snap-guide" style={{ top: hoverPt.cy }} />}
          <div
            className="text-ghost-box is-snapped"
            style={{
              left: hoverPt.x - 90,
              top: hoverPt.y - 26,
              width: 180,
              height: 52,
              justifyContent: 'center',
              transform: 'rotate(-22deg)',
              borderColor: '#0071e3',
              background: 'rgba(0, 113, 227, 0.10)',
              color: '#0071e3',
              fontSize: 13,
              fontWeight: 700
            }}
          >
            <span>
              {hoverPt.snappedX && hoverPt.snappedY
                ? '水印 · 正中对齐（点击生成）'
                : '水印预览（点击生成）'}
            </span>
          </div>
        </>
      )}
      {tool === 'shift' && hoverY !== null && (
        <div className="shift-guide" style={{ top: hoverY }}>
          <span>点击此处分割并整体上下平移</span>
        </div>
      )}
      {inkPreview.length >= 2 && (
        <svg className="ink-svg">
          <polyline
            points={inkPreview.map(([x, y]) => `${x},${y}`).join(' ')}
            fill="none"
            stroke={inkColor}
            strokeWidth={inkWidth}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      )}
    </div>
  )
}
