import { useRef, useState } from 'react'
import PageCanvas from './PageCanvas'
import type { PDFDocumentProxy } from '../pdf'

interface Props {
  doc: PDFDocumentProxy
  pageCount: number
  selected: number[]
  currentPage: number
  onSelect(sel: number[]): void
  onJump(i: number): void
  /** order 为新顺序；newSelected 为移动后的页位置 */
  onReorder(order: number[], newSelected: number[]): void
}

export function computeReorder(
  count: number,
  moving: number[],
  insertBefore: number
): { order: number[]; newSelected: number[] } {
  const set = new Set(moving)
  const remaining = Array.from({ length: count }, (_, i) => i).filter((i) => !set.has(i))
  const pos = remaining.filter((i) => i < insertBefore).length
  const order = [...remaining.slice(0, pos), ...moving, ...remaining.slice(pos)]
  return { order, newSelected: moving.map((_, k) => pos + k) }
}

export default function Thumbnails({
  doc,
  pageCount,
  selected,
  currentPage,
  onSelect,
  onJump,
  onReorder
}: Props) {
  const anchor = useRef(0)
  const dragging = useRef<number[]>([])
  const [drop, setDrop] = useState<number | null>(null) // 插入到该下标之前

  const click = (e: React.MouseEvent, i: number): void => {
    if (e.shiftKey) {
      const [a, b] = [Math.min(anchor.current, i), Math.max(anchor.current, i)]
      onSelect(Array.from({ length: b - a + 1 }, (_, k) => a + k))
    } else if (e.ctrlKey || e.metaKey) {
      onSelect(
        selected.includes(i) ? selected.filter((x) => x !== i) : [...selected, i].sort((a, b) => a - b)
      )
      anchor.current = i
    } else {
      onSelect([i])
      anchor.current = i
    }
    onJump(i)
  }

  return (
    <div className="thumbs" onDragLeave={() => setDrop(null)}>
      {Array.from({ length: pageCount }, (_, i) => (
        <div
          key={i}
          className={
            'thumb' +
            (selected.includes(i) ? ' selected' : '') +
            (i === currentPage ? ' current' : '') +
            (drop === i ? ' drop-before' : '') +
            (drop === pageCount && i === pageCount - 1 ? ' drop-after' : '')
          }
          draggable
          onClick={(e) => click(e, i)}
          onDragStart={(e) => {
            dragging.current = selected.includes(i) ? selected : [i]
            if (!selected.includes(i)) onSelect([i])
            e.dataTransfer.effectAllowed = 'move'
            e.dataTransfer.setData('text/plain', 'pdf-pages')
          }}
          onDragOver={(e) => {
            if (dragging.current.length === 0) return
            e.preventDefault()
            const r = e.currentTarget.getBoundingClientRect()
            setDrop(e.clientY < r.top + r.height / 2 ? i : i + 1)
          }}
          onDrop={(e) => {
            e.preventDefault()
            e.stopPropagation()
            const target = drop ?? i
            const moving = dragging.current
            dragging.current = []
            setDrop(null)
            if (moving.length === 0) return
            const { order, newSelected } = computeReorder(pageCount, moving, target)
            if (order.every((v, k) => v === k)) return
            onReorder(order, newSelected)
          }}
          onDragEnd={() => {
            dragging.current = []
            setDrop(null)
          }}
        >
          <PageCanvas
            doc={doc}
            pageIndex={i}
            fitWidth={110}
            placeholder={{ w: 110, h: 150 }}
            className="thumb-canvas"
          />
          <div className="thumb-label">{i + 1}</div>
        </div>
      ))}
    </div>
  )
}
