import { useRef, useState } from 'react'
import type { ParseTextResult, TextSpan } from '@shared/ipc'

interface Props {
  parsed: ParseTextResult
  scale: number
  selectedIds: Set<string>
  onSelect(ids: string[], add: boolean): void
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

export default function TextOverlay({ parsed, scale, selectedIds, onSelect }: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const dragStart = useRef<{ x: number; y: number } | null>(null)
  const [marquee, setMarquee] = useState<Box | null>(null)

  const getLocalPoint = (e: React.MouseEvent): { x: number; y: number } => {
    const r = ref.current!.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }

  const onMouseDown = (e: React.MouseEvent): void => {
    if (e.button !== 0) return
    // 如果点在 span 上，交给 span 的 click 处理
    if ((e.target as HTMLElement).dataset.spanId) return
    e.preventDefault()
    const pt = getLocalPoint(e)
    dragStart.current = pt
    setMarquee({ x0: pt.x, y0: pt.y, x1: pt.x, y1: pt.y })
  }

  const onMouseMove = (e: React.MouseEvent): void => {
    if (!dragStart.current) return
    const pt = getLocalPoint(e)
    setMarquee({
      x0: Math.min(dragStart.current.x, pt.x),
      y0: Math.min(dragStart.current.y, pt.y),
      x1: Math.max(dragStart.current.x, pt.x),
      y1: Math.max(dragStart.current.y, pt.y)
    })
  }

  const onMouseUp = (e: React.MouseEvent): void => {
    if (!dragStart.current) return
    const box = marquee
    dragStart.current = null
    setMarquee(null)
    if (!box) return
    const moved = box.x1 - box.x0 > 4 || box.y1 - box.y0 > 4
    if (!moved) {
      if (!e.ctrlKey && !e.shiftKey) onSelect([], false)
      return
    }
    // 转换为 PDF 逻辑点坐标进行相交判断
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

  return (
    <div
      ref={ref}
      className="text-overlay"
      onMouseDown={onMouseDown}
      onMouseMove={onMouseMove}
      onMouseUp={onMouseUp}
      onMouseLeave={onMouseUp}
    >
      {parsed.spans.map((s) => {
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
            title={`${s.font} · ${s.size}pt · ${s.color}`}
            onClick={(e) => {
              e.stopPropagation()
              onSelect([s.id], e.ctrlKey || e.shiftKey)
            }}
          />
        )
      })}
      {marquee && (
        <div
          className="marquee"
          style={{
            left: marquee.x0,
            top: marquee.y0,
            width: marquee.x1 - marquee.x0,
            height: marquee.y1 - marquee.y0
          }}
        />
      )}
    </div>
  )
}
