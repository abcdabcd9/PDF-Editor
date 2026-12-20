import { useEffect, useState } from 'react'
import type { FlowBlock, FlowIr, FlowParagraphBlock } from '@shared/ipc'
import { modKeyLabel } from '../platform'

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
  const [past, setPast] = useState<FlowIr[]>([])
  const [future, setFuture] = useState<FlowIr[]>([])
  const [loading, setLoading] = useState(true)
  const [rendering, setRendering] = useState(false)
  const [err, setErr] = useState('')
  const [keepVerticalMargin, setKeepVerticalMargin] = useState(true)
  const [showMargins, setShowMargins] = useState(false)
  const [activeId, setActiveId] = useState<string | null>(null)
  const [lastPageCount, setLastPageCount] = useState<number | null>(null)

  const commitIr = (updater: (prev: FlowIr) => FlowIr) => {
    setIr((prev) => {
      if (!prev) return prev
      const next = updater(prev)
      if (next === prev) return prev
      setPast((p) => [...p.slice(-39), prev])
      setFuture([])
      return next
    })
  }

  const undo = () => {
    setPast((p) => {
      if (p.length === 0 || !ir) return p
      const prev = p[p.length - 1]
      setFuture((f) => [ir, ...f.slice(0, 39)])
      setIr(prev)
      return p.slice(0, -1)
    })
  }

  const redo = () => {
    setFuture((f) => {
      if (f.length === 0 || !ir) return f
      const next = f[0]
      setPast((p) => [...p.slice(-39), ir])
      setIr(next)
      return f.slice(1)
    })
  }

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
        setPast([])
        setFuture([])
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
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        if (past.length > 0) {
          e.preventDefault()
          undo()
        }
        return
      }
      if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z'))) {
        if (future.length > 0) {
          e.preventDefault()
          redo()
        }
        return
      }
      if (e.key === 'Escape' && !rendering) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const updateBlock = (id: string, patch: Partial<FlowParagraphBlock>) => {
    commitIr((prev) => ({
      ...prev,
      blocks: prev.blocks.map((b) =>
        b.id === id && b.type === 'paragraph' ? { ...b, ...patch } : b
      )
    }))
  }

  const insertAfter = (idx: number) => {
    let createdId = ''
    commitIr((prev) => {
      const ref = prev.blocks[idx]
      const nextBlock = makeParagraph(ref?.type === 'paragraph' ? ref : undefined)
      createdId = nextBlock.id
      const blocks = [...prev.blocks]
      blocks.splice(idx + 1, 0, nextBlock)
      return { ...prev, blocks }
    })
    if (createdId) {
      setActiveId(createdId)
      setTimeout(() => {
        const el = document.querySelector(`[data-flow-id="${createdId}"] textarea`) as HTMLTextAreaElement | null
        el?.focus()
      }, 30)
    }
  }

  const splitBlock = (idx: number, cursorPos: number) => {
    let createdId = ''
    commitIr((prev) => {
      const cur = prev.blocks[idx]
      if (!cur || cur.type !== 'paragraph') return prev
      const head = cur.text.slice(0, cursorPos)
      const tail = cur.text.slice(cursorPos)
      const nextBlock = { ...makeParagraph(cur), text: tail }
      createdId = nextBlock.id
      const blocks = [...prev.blocks]
      blocks[idx] = { ...cur, text: head }
      blocks.splice(idx + 1, 0, nextBlock)
      return { ...prev, blocks }
    })
    if (createdId) {
      setActiveId(createdId)
      setTimeout(() => {
        const el = document.querySelector(`[data-flow-id="${createdId}"] textarea`) as HTMLTextAreaElement | null
        el?.focus()
        el?.setSelectionRange(0, 0)
      }, 30)
    }
  }

  const mergeWithPrev = (idx: number) => {
    if (idx <= 0 || !ir) return
    const prevBlock = ir.blocks[idx - 1]
    const curBlock = ir.blocks[idx]
    if (!prevBlock || prevBlock.type !== 'paragraph' || !curBlock || curBlock.type !== 'paragraph') return
    const mergePos = prevBlock.text.length
    commitIr((prev) => {
      const blocks = [...prev.blocks]
      const p = blocks[idx - 1]
      const c = blocks[idx]
      if (!p || p.type !== 'paragraph' || !c || c.type !== 'paragraph') return prev
      blocks[idx - 1] = { ...p, text: p.text + c.text }
      blocks.splice(idx, 1)
      return { ...prev, blocks }
    })
    setActiveId(prevBlock.id)
    setTimeout(() => {
      const el = document.querySelector(`[data-flow-id="${prevBlock.id}"] textarea`) as HTMLTextAreaElement | null
      el?.focus()
      el?.setSelectionRange(mergePos, mergePos)
    }, 30)
  }

  const moveBlock = (idx: number, dir: -1 | 1) => {
    commitIr((prev) => {
      const target = idx + dir
      if (target < 0 || target >= prev.blocks.length) return prev
      const blocks = [...prev.blocks]
      ;[blocks[idx], blocks[target]] = [blocks[target], blocks[idx]]
      return { ...prev, blocks }
    })
  }

  const removeBlock = (id: string) => {
    commitIr((prev) => ({ ...prev, blocks: prev.blocks.filter((b) => b.id !== id) }))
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
          placeholder="点击输入（Enter 拆段 · Shift+Enter 换行 · 开头按 Backspace 合并上段）…"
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
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              splitBlock(idx, e.currentTarget.selectionStart ?? b.text.length)
            } else if (
              e.key === 'Backspace' &&
              idx > 0 &&
              e.currentTarget.selectionStart === 0 &&
              e.currentTarget.selectionEnd === 0
            ) {
              e.preventDefault()
              mergeWithPrev(idx)
            }
          }}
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
              <button type="button" disabled={past.length === 0} onClick={undo} title={`撤回（${modKeyLabel()}Z）`}>
                ↩ 撤回
              </button>
              <button type="button" disabled={future.length === 0} onClick={redo} title={`重做（${modKeyLabel()}Y）`}>
                ↪ 重做
              </button>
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

            {/* 模拟干净宽敞的纸张文档流视图（含实时预估分页虚线） */}
            <div className="flow-paper-scroll">
              <div className="flow-paper-sheet">
                {ir.blocks.length === 0 ? (
                  <div className="queue-empty">未检测到正文段落（若是扫描件，请先使用「本地 OCR 识别」）</div>
                ) : (
                  (() => {
                    const usableH = Math.max(200, (ir.pageHeight || 842) - (ir.margins.top || 48) - (ir.margins.bottom || 48))
                    const usableW = Math.max(200, (ir.pageWidth || 595) - (ir.margins.left || 48) - (ir.margins.right || 48))
                    let y = 0
                    let pageNum = 1
                    const els: React.ReactNode[] = []
                    ir.blocks.forEach((b, i) => {
                      let bh = 0
                      if (b.type === 'image') {
                        bh = Math.min(260, Math.max(48, (b.height || 100) * 0.6)) + 10
                      } else {
                        const charsPerLine = Math.max(16, Math.floor(usableW / Math.max(5.5, (b.size || 10) * 0.56)))
                        const lines = Math.max(
                          1,
                          b.text
                            .split('\n')
                            .reduce((acc, ln) => acc + Math.max(1, Math.ceil((ln.length || 1) / charsPerLine)), 0)
                        )
                        bh = lines * (b.size || 10) * (b.lineHeight || 1.4) + (b.spaceAfter || 6)
                      }
                      if (y > 0 && y + bh > usableH) {
                        els.push(
                          <div key={`pb-${pageNum}-${b.id}`} className="flow-page-break">
                            <span>第 {pageNum} 页结束 · 以下内容自动顺延至第 {pageNum + 1} 页（预估）</span>
                          </div>
                        )
                        pageNum += 1
                        y = 0
                      }
                      y += bh
                      els.push(renderBlock(b, i, ir.blocks.length))
                    })
                    return els
                  })()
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
