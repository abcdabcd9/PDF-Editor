import { useEffect, useState } from 'react'
import type { PDFDocumentProxy } from '../pdf'

interface OutlineNode {
  title: string
  pageIndex: number | null
  items: OutlineNode[]
}

interface Props {
  doc: PDFDocumentProxy
  onJump: (pageIndex: number) => void
}

async function resolveDest(doc: PDFDocumentProxy, dest: unknown): Promise<number | null> {
  try {
    let resolved = dest
    if (typeof resolved === 'string') {
      resolved = await doc.getDestination(resolved)
    }
    if (Array.isArray(resolved) && resolved[0]) {
      return await doc.getPageIndex(resolved[0] as Parameters<PDFDocumentProxy['getPageIndex']>[0])
    }
  } catch {
    return null
  }
  return null
}

async function buildNodes(doc: PDFDocumentProxy, items: unknown[]): Promise<OutlineNode[]> {
  const out: OutlineNode[] = []
  for (const raw of items) {
    const it = raw as { title?: string; dest?: unknown; items?: unknown[] }
    const pageIndex = it.dest ? await resolveDest(doc, it.dest) : null
    const children = Array.isArray(it.items) && it.items.length > 0 ? await buildNodes(doc, it.items) : []
    out.push({ title: (it.title || '未命名书签').trim(), pageIndex, items: children })
  }
  return out
}

export default function OutlinePanel({ doc, onJump }: Props) {
  const [nodes, setNodes] = useState<OutlineNode[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let alive = true
    setLoading(true)
    void (async () => {
      try {
        const outline = await doc.getOutline()
        if (!alive) return
        if (!outline || outline.length === 0) {
          setNodes([])
        } else {
          const built = await buildNodes(doc, outline)
          if (alive) setNodes(built)
        }
      } catch {
        if (alive) setNodes([])
      } finally {
        if (alive) setLoading(false)
      }
    })()
    return () => {
      alive = false
    }
  }, [doc])

  const renderList = (list: OutlineNode[], depth = 0) => (
    <ul className="outline-list" style={{ paddingLeft: depth > 0 ? 12 : 0 }}>
      {list.map((n, i) => (
        <li key={`${depth}-${i}-${n.title}`}>
          <button
            type="button"
            className="outline-item"
            disabled={n.pageIndex === null}
            onClick={() => {
              if (n.pageIndex !== null) onJump(n.pageIndex)
            }}
            title={n.pageIndex !== null ? `跳转至第 ${n.pageIndex + 1} 页` : '无有效页码'}
          >
            <span className="outline-title">{n.title}</span>
            {n.pageIndex !== null && <span className="outline-page">{n.pageIndex + 1}</span>}
          </button>
          {n.items.length > 0 && renderList(n.items, depth + 1)}
        </li>
      ))}
    </ul>
  )

  if (loading) {
    return <div className="muted" style={{ padding: 12, fontSize: 12 }}>正在读取目录…</div>
  }
  if (nodes.length === 0) {
    return <div className="muted" style={{ padding: 12, fontSize: 12 }}>该 PDF 未包含目录书签</div>
  }
  return <div className="outline-wrap">{renderList(nodes)}</div>
}
