import { useState } from 'react'
import type { CompareResult } from '@shared/ipc'

interface Props {
  sourceBytes: Uint8Array
  fileName: string
  onClose: () => void
  onNotify: (msg: string) => void
}

export default function CompareModal({ sourceBytes, fileName, onClose, onNotify }: Props) {
  const [otherName, setOtherName] = useState('')
  const [otherBytes, setOtherBytes] = useState<Uint8Array | null>(null)
  const [loading, setLoading] = useState(false)
  const [err, setErr] = useState('')
  const [result, setResult] = useState<CompareResult | null>(null)

  const pickOther = async () => {
    const r = await window.api.openPdfDialog()
    if (!r.ok) {
      setErr(r.error)
      return
    }
    if (r.data.length === 0) return
    const f = r.data[0]
    setOtherName(f.name)
    setOtherBytes(f.bytes)
    setResult(null)
    setErr('')
  }

  const runCompare = async () => {
    if (!otherBytes) return
    setLoading(true)
    setErr('')
    try {
      const r = await window.api.comparePdfs(sourceBytes, otherBytes)
      if (!r.ok) setErr(r.error)
      else setResult(r.data)
    } finally {
      setLoading(false)
    }
  }

  const exportHtml = async () => {
    if (!result?.htmlReport) return
    const stem = fileName.replace(/\.pdf$/i, '') || 'document'
    const r = await window.api.saveTextFile(result.htmlReport, `${stem}_对比报告.html`, 'html')
    if (r.ok && r.data) onNotify(`已导出对比报告：${r.data.path}`)
    else if (!r.ok) setErr(r.error)
  }

  return (
    <div className="modal-backdrop" onMouseDown={() => !loading && onClose()}>
      <div
        className="modal hub-tool-modal"
        style={{ width: 'min(920px, 94vw)', maxWidth: '94vw', maxHeight: '88vh', display: 'flex', flexDirection: 'column' }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
          <h3 style={{ margin: 0 }}>PDF 双版本差异对比（Diff）</h3>
          {result?.htmlReport && (
            <button type="button" onClick={() => void exportHtml()}>
              导出 HTML 报告…
            </button>
          )}
        </div>

        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginBottom: 12 }}>
          <span className="flow-meta-pill">基准：{fileName}</span>
          <span className="muted" style={{ fontSize: 12 }}>vs</span>
          <button type="button" onClick={() => void pickOther()} disabled={loading}>
            {otherName ? `对比文件：${otherName}` : '选择要对比的 PDF…'}
          </button>
          <button
            type="button"
            className="primary"
            disabled={!otherBytes || loading}
            onClick={() => void runCompare()}
          >
            {loading ? '正在对比…' : '开始对比'}
          </button>
        </div>

        {err && <div className="modal-err" style={{ marginBottom: 8 }}>{err}</div>}

        {result && (
          <>
            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', fontSize: 12.5, marginBottom: 10 }}>
              <span>共对比 <strong>{Math.max(result.pagesA, result.pagesB)}</strong> 页</span>
              <span>差异页数：<strong>{result.changedPages}</strong></span>
              <span style={{ color: '#16a34a' }}>+ 新增 {result.totalAdded} 行</span>
              <span style={{ color: '#dc2626' }}>- 删除 {result.totalRemoved} 行</span>
            </div>

            <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 10, maxHeight: '56vh' }}>
              {result.diffs.filter((d) => d.added > 0 || d.removed > 0).length === 0 ? (
                <div className="queue-empty">两份 PDF 文本内容完全一致，未检测到差异。</div>
              ) : (
                result.diffs
                  .filter((d) => d.added > 0 || d.removed > 0)
                  .map((d) => (
                    <div
                      key={d.page}
                      style={{
                        border: '1px solid var(--border)',
                        borderRadius: 10,
                        overflow: 'hidden',
                        background: 'var(--bg-subtle)'
                      }}
                    >
                      <div
                        style={{
                          padding: '6px 12px',
                          borderBottom: '1px solid var(--border)',
                          fontSize: 12,
                          fontWeight: 600,
                          display: 'flex',
                          gap: 10
                        }}
                      >
                        <span>第 {d.page} 页</span>
                        <span style={{ color: '#16a34a' }}>+{d.added}</span>
                        <span style={{ color: '#dc2626' }}>-{d.removed}</span>
                      </div>
                      <pre
                        style={{
                          margin: 0,
                          padding: '8px 12px',
                          fontSize: 11.5,
                          lineHeight: 1.55,
                          whiteSpace: 'pre-wrap',
                          wordBreak: 'break-word',
                          fontFamily: 'ui-monospace, Consolas, monospace'
                        }}
                      >
                        {d.diff.split('\n').map((ln, idx) => {
                          const isAdd = ln.startsWith('+') && !ln.startsWith('+++')
                          const isDel = ln.startsWith('-') && !ln.startsWith('---')
                          return (
                            <div
                              key={idx}
                              style={{
                                background: isAdd
                                  ? 'rgba(22, 163, 74, 0.14)'
                                  : isDel
                                    ? 'rgba(220, 38, 38, 0.14)'
                                    : undefined,
                                color: isAdd ? '#15803d' : isDel ? '#b91c1c' : undefined,
                                padding: '0 4px',
                                borderRadius: 3
                              }}
                            >
                              {ln}
                            </div>
                          )
                        })}
                      </pre>
                    </div>
                  ))
              )}
            </div>
          </>
        )}

        <div className="modal-actions" style={{ marginTop: 14 }}>
          <button onClick={onClose} disabled={loading}>关闭</button>
        </div>
      </div>
    </div>
  )
}
