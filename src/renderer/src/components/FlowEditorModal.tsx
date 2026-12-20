import { useEffect, useState } from 'react'
import type { FlowBlock, FlowIr, FlowParagraphBlock } from '@shared/ipc'

interface Props {
  sourceBytes: Uint8Array
  fileName: string
  focusText?: string
  onClose: () => void
  onApply: (bytes: Uint8Array, pageCount: number) => void
}

function makeParagraph(ref?: FlowParagraphBlock): FlowParagraphBlock {
  return {
    id: `p-new-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    type: 'paragraph',
    text: '',
    font: ref?.font ?? 'Helvetica',
    size: ref?.size ?? 11,
    color: ref?.color ?? '#1d1d1f',
    bold: false,
    italic: false,
    align: ref?.align ?? 'left',
    lineHeight: ref?.lineHeight ?? 1.4,
    spaceAfter: ref?.spaceAfter ?? 6
  }
}

export default function FlowEditorModal({ sourceBytes, fileName, focusText, onClose, onApply }: Props) {
  const [ir, setIr] = useState<FlowIr | null>(null)
  const [loading, setLoading] = useState(true)
  const [rendering, setRendering] = useState(false)
  const [err, setErr] = useState('')
  const [keepVerticalMargin, setKeepVerticalMargin] = useState(true)
  const [showMargins, setShowMargins] = useState(false)
  const [activeId, setActiveId] = useState<string | null>(null)
  const [expandedStyleId, setExpandedStyleId] = useState<string | null>(null)
  const [lastPageCount, setLastPageCount] = useState<number | null>(null)

  useEffect(() => {
    let alive = true
    void (async () => {
      setLoading(true)
      setErr('')
      const res = await window.api.extractFlowIr(sourceBytes)
      if (!alive) return
      if (!res.ok) setErr(res.error)
      else {
        setIr(res.data)
        const needle = (focusText ?? '').trim().toLowerCase()
        if (needle) {
          const hit = res.data.blocks.find(
            (b) => b.type === 'paragraph' && b.text.toLowerCase().includes(needle)
          )
          if (hit) {
            setActiveId(hit.id)
            setTimeout(() => {
              document.querySelector(`[data-flow-id="${hit.id}"]`)?.scrollIntoView({
                behavior: 'smooth',
                block: 'center'
              })
            }, 80)
          }
        }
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
      setActiveId(nextBlock.id)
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
    const isActive = activeId === b.id
    if (b.type === 'image') {
      return (
        <div
          key={b.id}
          className={'flow-doc-block flow-doc-img' + (isActive ? ' active' : '')}
          onClick={() => setActiveId(b.id)}
        >
          <div className="flow-float-bar">
            <span className="muted" style={{ fontSize: 11, marginRight: 4 }}>图片</span>
            <button type="button" disabled={idx === 0} onClick={() => moveBlock(idx, -1)} title="上移">↑</button>
            <button type="button" disabled={idx === total - 1} onClick={() => moveBlock(idx, 1)} title="下移">↓</button>
            <button type="button" onClick={() => insertAfter(idx)} title="在下方插入新段落">+</button>
            <button type="button" className="danger" onClick={() => removeBlock(b.id)} title="删除">×</button>
          </div>
          <img src={b.dataUrl} alt="" style={{ maxHeight: 120, maxWidth: '100%', borderRadius: 6 }} />
        </div>
      )
    }

    const styleOpen = expandedStyleId === b.id

    return (
      <div
        key={b.id}
        data-flow-id={b.id}
        className={'flow-doc-block' + (isActive ? ' active' : '')}
        onFocus={() => setActiveId(b.id)}
        onClick={() => setActiveId(b.id)}
      >
        {/* 仅在选中或悬停时显示精简浮动工具条，阅读时完全干净 */}
        <div className="flow-float-bar">
          <button
            type="button"
            className={b.bold ? 'on' : ''}
            onClick={() => updateBlock(b.id, { bold: !b.bold })}
            title="加粗"
          >
            <strong>B</strong>
          </button>
          <button
            type="button"
            className={b.italic ? 'on' : ''}
            onClick={() => updateBlock(b.id, { italic: !b.italic })}
            title="斜体"
          >
            <em>I</em>
          </button>
          <button
            type="button"
            className={styleOpen ? 'on' : ''}
            onClick={() => setExpandedStyleId(styleOpen ? null : b.id)}
            title="字号、颜色、对齐与间距"
          >
            样式
          </button>
          <span className="flow-bar-sep" />
          <button type="button" disabled={idx === 0} onClick={() => moveBlock(idx, -1)} title="上移">↑</button>
          <button type="button" disabled={idx === total - 1} onClick={() => moveBlock(idx, 1)} title="下移">↓</button>
          <button type="button" onClick={() => insertAfter(idx)} title="在下方插入新段落">+ 段</button>
          <button type="button" className="danger" onClick={() => removeBlock(b.id)} title="删除此段">×</button>
        </div>

        <textarea
          className="flow-paper-input"
          rows={Math.max(1, Math.min(10, Math.ceil((b.text.length || 1) / 68)))}
          value={b.text}
          placeholder="点击输入内容（自动折行，放不下自动顺延到下一页）…"
          style={{
            fontWeight: b.bold ? 700 : 400,
            fontStyle: b.italic ? 'italic' : 'normal',
            textAlign: b.align,
            fontSize: `${Math.max(12, Math.min(20, b.size * 1.12))}px`
          }}
          onChange={(e) => updateBlock(b.id, { text: e.target.value })}
        />

        {styleOpen && (
          <div className="flow-style-popover">
            <label>
              字号
              <input
                type="number"
                className="flow-num"
                min={5}
                max={64}
                step="0.5"
                value={b.size}
                onChange={(e) => updateBlock(b.id, { size: Number(e.target.value) || 10 })}
              />
            </label>
            <label>
              颜色
              <input
                type="color"
                className="flow-color"
                value={b.color}
                onChange={(e) => updateBlock(b.id, { color: e.target.value })}
              />
            </label>
            <label>
              对齐
              <select
                className="flow-select"
                value={b.align}
                onChange={(e) => updateBlock(b.id, { align: e.target.value as FlowParagraphBlock['align'] })}
              >
                <option value="left">左对齐</option>
                <option value="center">居中</option>
                <option value="right">右对齐</option>
              </select>
            </label>
            <label>
              行距
              <input
                type="number"
                className="flow-num"
                min={1.0}
                max={2.6}
                step="0.05"
                value={b.lineHeight}
                onChange={(e) => updateBlock(b.id, { lineHeight: Number(e.target.value) || 1.38 })}
              />
            </label>
            <label>
              段距
              <input
                type="number"
                className="flow-num"
                min={0}
                max={48}
                step="1"
                value={b.spaceAfter}
                onChange={(e) => updateBlock(b.id, { spaceAfter: Number(e.target.value) || 0 })}
              />
            </label>
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="modal-backdrop" onMouseDown={() => !rendering && onClose()}>
      <div className="modal flow-modal" onMouseDown={(e) => e.stopPropagation()}>
        <div className="flow-head">
          <div>
            <h3>流式重排编辑</h3>
            <p className="muted" style={{ margin: '2px 0 0', fontSize: 12 }}>
              像编辑文档一样直接点击文字修改，放不下时自动折行并顺延到下一页（原页高不变）
            </p>
          </div>
          {ir && (
            <div className="flow-head-actions">
              <span className="flow-meta-pill">
                原 {ir.sourcePages} 页{lastPageCount ? ` → 新 ${lastPageCount} 页` : ''}
              </span>
              <button type="button" onClick={() => setShowMargins((v) => !v)}>
                {showMargins ? '收起页边距' : '页边距设置'}
              </button>
              <button type="button" onClick={() => insertAfter(ir.blocks.length - 1)}>
                + 添加段落
              </button>
            </div>
          )}
        </div>

        {loading && <div className="queue-empty" style={{ margin: '20px 0' }}>正在提取文档正文段落…</div>}
        {err && <div className="modal-err">{err}</div>}

        {ir && !loading && (
          <>
            {showMargins && (
              <div className="flow-margins-bar">
                <span className="muted" style={{ fontSize: 12 }}>页面留白 (pt)：</span>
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
                    保留右侧边注/验证码
                  </label>
                )}
              </div>
            )}

            {/* 模拟干净的纸张文档流视图 */}
            <div className="flow-paper-scroll">
              <div className="flow-paper-sheet">
                {ir.blocks.length === 0 ? (
                  <div className="queue-empty">未检测到正文段落（若是扫描件，请先使用「本地 OCR 识别」）</div>
                ) : (
                  ir.blocks.map((b, i) => renderBlock(b, i, ir.blocks.length))
                )}
              </div>
            </div>
          </>
        )}

        <div className="modal-actions">
          <button onClick={onClose} disabled={rendering}>
            取消
          </button>
          <button onClick={() => void renderAndDo('download')} disabled={!ir || rendering || loading}>
            下载 PDF…
          </button>
          <button className="primary" onClick={() => void renderAndDo('apply')} disabled={!ir || rendering || loading}>
            {rendering ? '正在生成…' : '应用到当前文档'}
          </button>
        </div>
      </div>
    </div>
  )
}
