import { useEffect, useRef, useState } from 'react'
import PageCanvas from './PageCanvas'
import TextOverlay from './TextOverlay'
import type { PDFDocumentProxy } from '../pdf'
import type { ParseTextResult } from '@shared/ipc'

interface Props {
  doc: PDFDocumentProxy
  pageCount: number
  scale: number
  /** 外部请求跳转：每次递增 nonce 触发 */
  jump: { page: number; nonce: number } | null
  onPageChange(i: number): void
  editMode?: boolean
  parsedPages?: Record<number, ParseTextResult>
  selectedSpanPage?: number
  selectedSpanIds?: Set<string>
  onSelectSpans?(pageIndex: number, ids: string[], add: boolean): void
}

export default function Viewer({
  doc,
  pageCount,
  scale,
  jump,
  onPageChange,
  editMode,
  parsedPages,
  selectedSpanPage,
  selectedSpanIds,
  onSelectSpans
}: Props) {
  const scroller = useRef<HTMLDivElement>(null)
  const [base, setBase] = useState<{ w: number; h: number }>({ w: 595, h: 842 })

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

  return (
    <div className="viewer" ref={scroller} onScroll={onScroll}>
      {Array.from({ length: pageCount }, (_, i) => {
        const parsed = editMode ? parsedPages?.[i] : undefined
        const overlay =
          parsed && onSelectSpans ? (
            <TextOverlay
              parsed={parsed}
              scale={scale}
              selectedIds={selectedSpanPage === i && selectedSpanIds ? selectedSpanIds : new Set()}
              onSelect={(ids, add) => onSelectSpans(i, ids, add)}
            />
          ) : undefined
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
