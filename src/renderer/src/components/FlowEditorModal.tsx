import { useEffect, useState } from 'react'
import type { FlowBlock, FlowIr, FlowParagraphBlock } from '@shared/ipc'

interface Props {
  sourceBytes: Uint8Array
  fileName: string
  onClose: () => void
  onApply: (bytes: Uint8Array, pageCount: number) => void
}

function makeParagraph(ref?: FlowParagraphBlock): FlowParagraphBlock {
  return {
    id: `p-new-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    type: 'paragraph',
    text: '',
    font: ref?.font ?? 'Helvetica',
    size: ref?.size ?? 10.5,
    color: ref?.color ?? '#1d1d1f',
    bold: false,
    italic: false,
    align: ref?.align ?? 'left',
    lineHeight: ref?.lineHeight ?? 1.38,
    spaceAfter: ref?.spaceAfter ?? 6
  }
}

export default function FlowEditorModal({ sourceBytes, fileName, onClose, onApply }: Props) {
  const [ir, setIr] = useState<FlowIr | null>(null)
  const [loading, setLoading] = useState(true)
  const [rendering, setRendering] = useState(false)
  const [err, setErr] = useState('')
  const [keepVerticalMargin, setKeepVerticalMargin] = useState(true)
  const [lastPageCount, setLastPageCount] = useState<number | null>(null)

  useEffect(() => {
    let alive = true
    void (async () => {
      setLoading(true)
      setErr('')
      const res = await window.api.extractFlowIr(sourceBytes)
      if (!alive) return
      if (!res.ok) {
        setErr(res.error)
      } else {
        setIr(res.data)
      }
      setLoading(false)
    })()
    return () => {
      alive = false
    }
  }, [sourceBytes])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !rendering) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [rendering, onClose])

  const updateBlock = (id: string, patch: Partial<FlowParagraphBlock>) => {
    setIr((prev) =>
      prev
        ? {
            ...prev,
            blocks: prev.blocks.map((b) =>
              b.id === id && b.type === 'paragraph' ? { ...b, ...patch } : b
            )
          }
        : prev
    )
  }

  const insertAfter = (idx: number) => {
    setIr((prev) => {
      if (!prev) return prev
      const ref = prev.blocks[idx]
      const nextBlock = makeParagraph(ref?.type === 'paragraph' ? ref : undefined)
      const blocks = [...prev.blocks]
      blocks.splice(idx + 1, 0, nextBlock)
      return { ...prev, blocks }
    })
  }

  const moveBlock = (idx: number, dir: -1 | 1) => {
    setIr((prev) => {
      if (!prev) return prev
      const target = idx + dir
      if (target < 0 || target >= prev.blocks.length) return prev
      const blocks = [...prev.blocks]
      ;[blocks[idx], blocks[target]] = [blocks[target], blocks[idx]]
      return { ...prev, blocks }
    })
  }

  const removeBlock = (id: string) => {
    setIr((prev) =>
      prev ? { ...prev, blocks: prev.blocks.filter((b) => b.id !== id) } : prev
    )
  }

  const renderAndDo = async (mode: 'apply' | 'download') => {
    if (!ir) return
    setRendering(true)
    setErr('')
    try {
      const res = await window.api.renderFlowPdf(ir, sourceBytes, keepVerticalMargin)
      if (!res.ok) {
        setErr(res.error)
        return
      }
      setLastPageCount(res.data.pageCount)
      if (mode === 'download') {
        const stem = fileName.replace(/\.pdf$/i, '') || 'document'
        const saved = await window.api.saveAs(res.data.bytes, `${stem}_流式重排.pdf`)
        if (!saved.ok) setErr(saved.error)
      } else {
        onApply(res.data.bytes, res.data.pageCount)
        onClose()
      }
    } finally {
      setRendering(false)
    }
  }

  const renderBlock = (b: FlowBlock, idx: number, total: number) => {
    if (b.type === 'image') {
      return (
        <div key={b.id} className="flow-block flow-block-img">
          <div className="flow-block-bar">
            <span className="muted">图片块（{Math.round(b.width)} × {Math.round(b.height)} pt）</span>
            <div className="flow-block-actions">
              <button type="button" className="queue-btn" disabled={idx === 0} onClick={() => moveBlock(idx, -1)} title="上移">↑</button>
              <button type="button" className="queue-btn" disabled={idx === total - 1} onClick={() => moveBlock(idx, 1)} title="下移">↓</button>
              <button type="button" className="queue-btn" onClick={() => insertAfter(idx)} title="在下方插入段落">+ 段</button>
              <button type="button" className="queue-btn danger" onClick={() => removeBlock(b.id)} title="删除图片">×</button>
            </div>
          </div>
          <img src={b.dataUrl} alt="" style={{ maxHeight: 110, maxWidth: '100%', borderRadius: 6 }} />
        </div>
      )
    }

    return (
      <div key={b.id} className="flow-block">
        <div className="flow-block-bar">
          <div className="flow-style-controls">
            <span className="flow-idx">#{idx + 1}</span>
            <input
              type="number"
              className="flow-num"
              min={5}
              max={64}
              step="0.5"
              value={b.size}
              title="字号 (pt)"
              onChange={(e) => updateBlock(b.id, { size: Number(e.target.value) || 10 })}
            />
            <span className="muted" style={{ fontSize: 10.5 }}>pt</span>
            <button
              type="button"
              className={'flow-toggle' + (b.bold ? ' active' : '')}
              onClick={() => updateBlock(b.id, { bold: !b.bold })}
              title="加粗"
            >
              <strong>B</strong>
            </button>
            <button
              type="button"
              className={'flow-toggle' + (b.italic ? ' active' : '')}
              onClick={() => updateBlock(b.id, { italic: !b.italic })}
              title="斜体"
            >
              <em>I</em>
            </button>
            <input
              type="color"
              className="flow-color"
              value={b.color}
              title="文字颜色"
              onChange={(e) => updateBlock(b.id, { color: e.target.value })}
            />
            <select
              className="flow-select"
              value={b.align}
              title="对齐方式"
              onChange={(e) => updateBlock(b.id, { align: e.target.value as FlowParagraphBlock['align'] })}
            >
              <option value="left">左对齐</option>
              <option value="center">居中</option>
              <option value="right">右对齐</option>
            </select>
            <span className="muted" style={{ fontSize: 10.5, marginLeft: 2 }}>行距</span>
            <input
              type="number"
              className="flow-num"
              min={1.0}
              max={2.6}
              step="0.05"
              value={b.lineHeight}
              title="行距倍数"
              onChange={(e) => updateBlock(b.id, { lineHeight: Number(e.target.value) || 1.38 })}
            />
            <span className="muted" style={{ fontSize: 10.5 }}>段距</span>
            <input
              type="number"
              className="flow-num"
              min={0}
              max={48}
              step="1"
              value={b.spaceAfter}
              title="段后距 (pt)"
              onChange={(e) => updateBlock(b.id, { spaceAfter: Number(e.target.value) || 0 })}
            />
          </div>
          <div className="flow-block-actions">
            <button type="button" className="queue-btn" disabled={idx === 0} onClick={() => moveBlock(idx, -1)} title="上移">↑</button>
            <button type="button" className="queue-btn" disabled={idx === total - 1} onClick={() => moveBlock(idx, 1)} title="下移">↓</button>
            <button type="button" className="queue-btn" onClick={() => insertAfter(idx)} title="在下方插入新段落">+ 段</button>
            <button type="button" className="queue-btn danger" onClick={() => removeBlock(b.id)} title="删除段落">×</button>
          </div>
        </div>
        <textarea
          className="flow-textarea"
          rows={Math.max(2, Math.min(8, Math.ceil((b.text.length || 1) / 76)))}
          value={b.text}
          placeholder="输入段落内容（自动按页宽折行并在放不下时顺延到下一页）…"
          style={{
            fontWeight: b.bold ? 700 : 400,
            fontStyle: b.italic ? 'italic' : 'normal',
            textAlign: b.align
          }}
          onChange={(e) => updateBlock(b.id, { text: e.target.value })}
        />
      </div>
    )
  }

  return (
    <div className="modal-backdrop" onMouseDown={() => !rendering && onClose()}>
      <div className="modal flow-modal" onMouseDown={(e) => e.stopPropagation()}>
        <div className="flow-head">
          <div>
            <h3>流式重排编辑（Word 式自动折行与跨页顺延）</h3>
            <p className="muted" style={{ margin: '2px 0 0', fontSize: 12 }}>
              适合通知、合同、论文、公文等正文类 PDF：严格锁定页面宽高，增删段落会自动折行并顺延到下一页。
            </p>
          </div>
          {ir && (
            <span className="flow-meta-pill">
              {Math.round(ir.pageWidth)} × {Math.round(ir.pageHeight)} pt · 原 {ir.sourcePages} 页 · {ir.blocks.length} 块
              {lastPageCount ? ` → 新 ${lastPageCount} 页` : ''}
            </span>
          )}
        </div>

        {loading && <div className="queue-empty" style={{ margin: '20px 0' }}>正在解析 PDF 段落结构与字体样式…</div>}
        {err && <div className="modal-err">{err}</div>}

        {ir && !loading && (
          <>
            <div className="flow-margins-bar">
              <span className="muted" style={{ fontSize: 12 }}>页边距 (pt)：</span>
              {(['top', 'right', 'bottom', 'left'] as const).map((k) => (
                <label key={k} className="flow-margin-item">
                  <span>{k === 'top' ? '上' : k === 'right' ? '右' : k === 'bottom' ? '下' : '左'}</span>
                  <input
                    type="number"
                    className="flow-num"
                    min={16}
                    max={140}
                    value={ir.margins[k]}
                    onChange={(e) =>
                      setIr((prev) =>
                        prev
                          ? { ...prev, margins: { ...prev.margins, [k]: Number(e.target.value) || 40 } }
                          : prev
                      )
                    }
                  />
                </label>
              ))}
              {ir.hasVerticalMargin && (
                <label className="field-check" style={{ marginLeft: 'auto', fontSize: 12 }}>
                  <input
                    type="checkbox"
                    checked={keepVerticalMargin}
                    onChange={(e) => setKeepVerticalMargin(e.target.checked)}
                  />
                  保留右侧竖排边注
                </label>
              )}
              <button
                type="button"
                className="link"
                onClick={() => insertAfter(ir.blocks.length - 1)}
              >
                + 末尾新增段落
              </button>
            </div>

            <div className="flow-body">
              {ir.blocks.length === 0 ? (
                <div className="queue-empty">未提取到可编辑段落（若是扫描件，请先执行「本地 OCR 识别」）</div>
              ) : (
                ir.blocks.map((b, i) => renderBlock(b, i, ir.blocks.length))
              )}
            </div>
          </>
        )}

        <div className="modal-actions">
          <button onClick={onClose} disabled={rendering}>
            取消
          </button>
          <button
            onClick={() => void renderAndDo('download')}
            disabled={!ir || rendering || loading}
          >
            下载重排 PDF…
          </button>
          <button
            className="primary"
            onClick={() => void renderAndDo('apply')}
            disabled={!ir || rendering || loading}
          >
            {rendering ? '正在重排生成…' : '应用到当前文档（可撤销）'}
          </button>
        </div>
      </div>
    </div>
  )
}
