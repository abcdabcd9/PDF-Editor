import { useEffect, useState } from 'react'
import type { PDFDocumentProxy } from '../pdf'

interface NoteAnnot {
  id: string
  left: number
  top: number
  width: number
  height: number
  title: string
  contents: string
}

interface Props {
  doc: PDFDocumentProxy
  pageIndex: number
  scale: number
}

/**
 * 读取 PDF 原生 Text（便签）批注，在黄色图标位置叠加可点击热区；
 * 点击后弹出与 Liquid Glass 主题一致的轻量内容气泡（阅读/编辑模式均可用）。
 */
export default function NoteBubbleLayer({ doc, pageIndex, scale }: Props) {
  const [notes, setNotes] = useState<NoteAnnot[]>([])
  const [openId, setOpenId] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    setOpenId(null)
    void (async () => {
      try {
        const page = await doc.getPage(pageIndex + 1)
        const viewport = page.getViewport({ scale })
        const annots = await page.getAnnotations()
        if (!alive) return
        const out: NoteAnnot[] = []
        for (let i = 0; i < annots.length; i++) {
          const a = annots[i] as {
            id?: string
            subtype?: string
            rect?: number[]
            title?: string
            titleObj?: { str?: string }
            contents?: string
            contentsObj?: { str?: string }
          }
          if (a.subtype !== 'Text' || !Array.isArray(a.rect) || a.rect.length < 4) continue
          const [rx0, ry0, rx1, ry1] = a.rect
          const [vx0, vy0] = viewport.convertToViewportPoint(rx0, ry0)
          const [vx1, vy1] = viewport.convertToViewportPoint(rx1, ry1)
          const left = Math.min(vx0, vx1)
          const top = Math.min(vy0, vy1)
          const width = Math.max(20, Math.abs(vx1 - vx0))
          const height = Math.max(20, Math.abs(vy1 - vy0))
          const title = String(a.titleObj?.str ?? a.title ?? '').trim() || '便签'
          const contents = String(a.contentsObj?.str ?? a.contents ?? '').trim()
          out.push({
            id: String(a.id || `note-${pageIndex}-${i}`),
            left,
            top,
            width,
            height,
            title,
            contents
          })
        }
        setNotes(out)
      } catch {
        if (alive) setNotes([])
      }
    })()
    return () => {
      alive = false
    }
  }, [doc, pageIndex, scale])

  if (notes.length === 0) return null

  return (
    <div className="note-bubble-layer">
      {notes.map((n) => {
        const isOpen = openId === n.id
        return (
          <div
            key={n.id}
            className="note-pin-wrap"
            style={{ left: n.left, top: n.top, width: n.width, height: n.height }}
          >
            <button
              type="button"
              className={'note-pin-hit' + (isOpen ? ' open' : '')}
              title={`${n.title}（点击查看内容）`}
              aria-label={`查看便签：${n.title}`}
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation()
                setOpenId((prev) => (prev === n.id ? null : n.id))
              }}
            />
            {isOpen && (
              <div
                className="note-popover"
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
              >
                <div className="note-popover-head">
                  <strong>{n.title}</strong>
                  <button
                    type="button"
                    className="note-popover-close"
                    aria-label="关闭便签"
                    onClick={() => setOpenId(null)}
                  >
                    ×
                  </button>
                </div>
                <div className="note-popover-body">
                  {n.contents || <span className="muted">（空白便签）</span>}
                </div>
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}
