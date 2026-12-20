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

  const activeBlock = ir?.blocks.find((b) => b.id === activeId) ?? null
  const activeIdx = ir ? ir.blocks.findIndex((b) => b.id === activeId) : -1
  const activePara = activeBlock?.type === 'paragraph' ? activeBlock : null

  const renderBlock = (b: FlowBlock, idx: number, total: number) => {
    const isActive = activeId === b.id
    if (b.type === 'image') {
      return (
        <div
          key={b.id}
          data-flow-id={b.id}
          className={'flow-doc-block flow-doc-img' + (isActive ? ' active' : '')}
          onClick={() => setActiveId(b.id)}
        >
          <img src={b.dataUrl} alt="" style={{ maxHeight: 160, maxWidth: '100%', borderRadius: 6 }} />
          {isActive && (
            <div className="flow-img-caption">
              <span>已选中图片（第 {idx + 1} / {total} 块，可在上方工具栏移动或删除）</span>
            </div>
          )}
        </div>
      )
    }

    const lineEstimate = Math.max(
      1,
      b.text
        .split('\n')
        .reduce((acc, line) => acc + Math.max(1, Math.ceil(line.length / 46)), 0)
    )

    return (
      <div
        key={b.id}
        data-flow-id={b.id}
        className={'flow-doc-block' + (isActive ? ' active' : '')}
        onFocus={() => setActiveId(b.id)}
        onClick={() => setActiveId(b.id)}
      >
        <textarea
          className="flow-paper-input"
          rows={Math.min(18, lineEstimate)}
          value={b.text}
          placeholder="点击输入内容（自动折行，放不下自动顺延到下一页）…"
          style={{
            fontWeight: b.bold ? 700 : 400,
            fontStyle: b.italic ? 'italic' : 'normal',
            textAlign: b.align,
            color: b.color || undefined,
            fontSize: `${Math.max(13, Math.min(24, b.size * 1.18))}px`,
            lineHeight: b.lineHeight || 1.55,
            marginBottom: `${Math.max(0, Math.min(18, b.spaceAfter * 0.5))}px`
          }}
          onChange={(e) => updateBlock(b.id, { text: e.target.value })}
        />
        <button
          type="button"
          className="flow-insert-line"
          title="在此段落下方插入新段落"
          onClick={(e) => {
            e.stopPropagation()
            insertAfter(idx)
          }}
        >
          <span>+ 在此处插入新段落</span>
        </button>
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
              点击任意段落即可编辑，上方工具栏调整格式与顺序；内容超出页高时自动顺延到下一页
            </p>
          </div>
          {ir && (
            <div className="flow-head-actions">
              <span className="flow-meta-pill">
                原 {ir.sourcePages} 页{lastPageCount ? ` → 新 ${lastPageCount} 页` : ''} · {ir.blocks.length} 段
              </span>
              <button type="button" onClick={() => setShowMargins((v) => !v)}>
                {showMargins ? '收起页边距' : '页边距设置'}
              </button>
              <button type="button" onClick={() => insertAfter(ir.blocks.length - 1)}>
                + 末尾加段
              </button>
            </div>
          )}
        </div>

        {loading && <div className="queue-empty" style={{ margin: '28px 0' }}>正在提取文档正文段落…</div>}
        {err && <div className="modal-err">{err}</div>}

        {ir && !loading && (
          <>
            {/* 固定顶部格式工具栏：选中任意段落即可直接操作，无需追逐悬浮小按钮 */}
            <div className="flow-toolbar">
              {activeBlock ? (
                <>
                  <span className="flow-tb-tag">
                    {activePara ? `第 ${activeIdx + 1} 段` : `图片 ${activeIdx + 1}`}
                  </span>
                  {activePara && (
                    <>
                      <button
                        type="button"
                        className={'flow-tb-btn' + (activePara.bold ? ' on' : '')}
                        onClick={() => updateBlock(activePara.id, { bold: !activePara.bold })}
                        title="加粗"
                      >
                        <strong>B</strong>
                      </button>
                      <button
                        type="button"
                        className={'flow-tb-btn' + (activePara.italic ? ' on' : '')}
                        onClick={() => updateBlock(activePara.id, { italic: !activePara.italic })}
                        title="斜体"
                      >
                        <em>I</em>
                      </button>
                      <span className="flow-bar-sep" />
                      <label className="flow-tb-field">
                        <span>字号</span>
                        <input
                          type="number"
                          className="flow-num"
                          min={5}
                          max={64}
                          step="0.5"
                          value={activePara.size}
                          onChange={(e) => updateBlock(activePara.id, { size: Number(e.target.value) || 10 })}
                        />
                      </label>
                      <label className="flow-tb-field">
                        <span>颜色</span>
                        <input
                          type="color"
                          className="flow-color"
                          value={activePara.color}
                          onChange={(e) => updateBlock(activePara.id, { color: e.target.value })}
                        />
                      </label>
                      <label className="flow-tb-field">
                        <span>对齐</span>
                        <select
                          className="flow-select"
                          value={activePara.align}
                          onChange={(e) =>
                            updateBlock(activePara.id, { align: e.target.value as FlowParagraphBlock['align'] })
                          }
                        >
                          <option value="left">左对齐</option>
                          <option value="center">居中</option>
                          <option value="right">右对齐</option>
                        </select>
                      </label>
                      <label className="flow-tb-field">
                        <span>行距</span>
                        <input
                          type="number"
                          className="flow-num"
                          min={1.0}
                          max={2.6}
                          step="0.05"
                          value={activePara.lineHeight}
                          onChange={(e) => updateBlock(activePara.id, { lineHeight: Number(e.target.value) || 1.38 })}
                        />
                      </label>
                      <label className="flow-tb-field">
                        <span>段距</span>
                        <input
                          type="number"
                          className="flow-num"
                          min={0}
                          max={48}
                          step="1"
                          value={activePara.spaceAfter}
                          onChange={(e) => updateBlock(activePara.id, { spaceAfter: Number(e.target.value) || 0 })}
                        />
                      </label>
                      <span className="flow-bar-sep" />
                    </>
                  )}
                  <button
                    type="button"
                    className="flow-tb-btn"
                    disabled={activeIdx <= 0}
                    onClick={() => moveBlock(activeIdx, -1)}
                    title="上移一段"
                  >
                    ↑ 上移
                  </button>
                  <button
                    type="button"
                    className="flow-tb-btn"
                    disabled={activeIdx < 0 || activeIdx >= ir.blocks.length - 1}
                    onClick={() => moveBlock(activeIdx, 1)}
                    title="下移一段"
                  >
                    ↓ 下移
                  </button>
                  <button
                    type="button"
                    className="flow-tb-btn"
                    onClick={() => insertAfter(activeIdx)}
                    title="在当前段下方插入新段落"
                  >
                    + 插段
                  </button>
                  <button
                    type="button"
                    className="flow-tb-btn danger"
                    onClick={() => {
                      removeBlock(activeBlock.id)
                      setActiveId(null)
                    }}
                    title="删除当前段"
                  >
                    删除
                  </button>
                </>
              ) : (
                <span className="muted" style={{ fontSize: 12 }}>
                  请点击下方纸张中的任意段落，即可在此调整加粗、字号、颜色、对齐、行距与段落顺序
                </span>
              )}
            </div>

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

            {/* 模拟干净宽敞的纸张文档流视图 */}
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
