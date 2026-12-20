import { useEffect, useState } from 'react'
import type { PDFDocumentProxy } from '../pdf'

interface AnnotItem {
  pageIndex: number
  subtype: string
  contents: string
  title: string
}

interface Props {
  doc: PDFDocumentProxy
  pageCount: number
  fileName: string
  onJump: (pageIndex: number) => void
  onClose: () => void
  onNotify: (msg: string) => void
}

const TYPE_LABEL: Record<string, string> = {
  Highlight: '高亮',
  Text: '便签',
  Ink: '画笔',
  Underline: '下划线',
  StrikeOut: '删除线',
  FreeText: '文本框',
  Square: '矩形',
  Circle: '圆形'
}

export default function AnnotationsModal({ doc, pageCount, fileName, onJump, onClose, onNotify }: Props) {
  const [items, setItems] = useState<AnnotItem[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let alive = true
    setLoading(true)
    void (async () => {
      const list: AnnotItem[] = []
      for (let i = 0; i < pageCount; i++) {
        try {
          const page = await doc.getPage(i + 1)
          const annots = await page.getAnnotations()
          for (const a of annots as { subtype?: string; contents?: string; contentsObj?: { str?: string }; titleObj?: { str?: string }; title?: string }[]) {
            const sub = String(a.subtype || '')
            if (!sub || sub === 'Link' || sub === 'Widget' || sub === 'Popup') continue
            const contents = String(a.contentsObj?.str ?? a.contents ?? '').trim()
            const title = String(a.titleObj?.str ?? a.title ?? '').trim()
            list.push({ pageIndex: i, subtype: sub, contents, title })
          }
        } catch {
          /* ignore single page error */
        }
      }
      if (alive) {
        setItems(list)
        setLoading(false)
      }
    })()
    return () => {
      alive = false
    }
  }, [doc, pageCount])

  const exportMarkdown = async () => {
    const stem = fileName.replace(/\.pdf$/i, '') || 'document'
    const lines = [
      `# ${stem} — 批注笔记汇总`,
      '',
      `> 共提取 ${items.length} 条批注（导出自 PDF 工具箱）`,
      ''
    ]
    for (const it of items) {
      const label = TYPE_LABEL[it.subtype] || it.subtype
      const head = `## 第 ${it.pageIndex + 1} 页 · ${label}${it.title ? `（${it.title}）` : ''}`
      lines.push(head)
      if (it.contents) lines.push('', it.contents)
      lines.push('')
    }
    const r = await window.api.saveTextFile(lines.join('\n'), `${stem}_批注笔记.md`, 'md')
    if (r.ok && r.data) {
      onNotify(`已导出批注笔记：${r.data.path}`)
    } else if (!r.ok) {
      onNotify(`导出失败：${r.error}`)
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div
        className="modal hub-tool-modal"
        style={{ width: 'min(660px, 92vw)', maxWidth: '92vw' }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
          <h3 style={{ margin: 0 }}>批注清单与导出笔记</h3>
          <button
            type="button"
            className="primary"
            disabled={loading || items.length === 0}
            onClick={() => void exportMarkdown()}
          >
            导出 Markdown…
          </button>
        </div>

        {loading && <div className="queue-empty">正在扫描全部 {pageCount} 页批注…</div>}
        {!loading && items.length === 0 && (
          <div className="queue-empty">当前文档未包含可识别的批注（高亮、便签、画笔、下划线等）</div>
        )}
        {!loading && items.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 380, overflowY: 'auto' }}>
            {items.map((it, idx) => (
              <div
                key={idx}
                style={{
                  border: '1px solid var(--border)',
                  borderRadius: 10,
                  padding: '9px 12px',
                  background: 'var(--bg-subtle)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 12.5, fontWeight: 600 }}>
                    第 {it.pageIndex + 1} 页 · {TYPE_LABEL[it.subtype] || it.subtype}
                    {it.title ? `（${it.title}）` : ''}
                  </div>
                  {it.contents && (
                    <div className="muted" style={{ fontSize: 12, marginTop: 2, wordBreak: 'break-word' }}>
                      {it.contents}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  style={{ flexShrink: 0, fontSize: 12, padding: '4px 10px' }}
                  onClick={() => {
                    onJump(it.pageIndex)
                    onClose()
                  }}
                >
                  跳转
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="modal-actions" style={{ marginTop: 14 }}>
          <button onClick={onClose}>关闭</button>
        </div>
      </div>
    </div>
  )
}
