import { useEffect, useState } from 'react'

export interface MacroRecipe {
  id: string
  name: string
  compress: boolean
  compressLevel: 'low' | 'medium' | 'high'
  watermark: boolean
  watermarkText: string
  pageNumbers: boolean
}

const STORAGE_KEY = 'ues-pdf:macros:v1'

const DEFAULT_MACROS: MacroRecipe[] = [
  {
    id: 'preset-share',
    name: '外发归档（压缩 + 水印）',
    compress: true,
    compressLevel: 'medium',
    watermark: true,
    watermarkText: '内部资料 · 请勿外传',
    pageNumbers: true
  }
]

function loadMacros(): MacroRecipe[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return DEFAULT_MACROS
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : DEFAULT_MACROS
  } catch {
    return DEFAULT_MACROS
  }
}

interface Props {
  onClose: () => void
  onRun: (recipe: MacroRecipe) => Promise<void>
}

export default function MacroModal({ onClose, onRun }: Props) {
  const [macros, setMacros] = useState<MacroRecipe[]>(() => loadMacros())
  const [runningId, setRunningId] = useState<string | null>(null)
  const [name, setName] = useState('自定义配方')
  const [compress, setCompress] = useState(true)
  const [compressLevel, setCompressLevel] = useState<'low' | 'medium' | 'high'>('medium')
  const [watermark, setWatermark] = useState(true)
  const [watermarkText, setWatermarkText] = useState('CONFIDENTIAL')
  const [pageNumbers, setPageNumbers] = useState(true)

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(macros))
    } catch {
      /* ignore */
    }
  }, [macros])

  const addRecipe = () => {
    if (!compress && !watermark && !pageNumbers) return
    setMacros((prev) => [
      {
        id: `m-${Date.now()}`,
        name: name.trim() || '自定义配方',
        compress,
        compressLevel,
        watermark,
        watermarkText: watermarkText.trim() || '内部资料',
        pageNumbers
      },
      ...prev
    ])
  }

  return (
    <div className="modal-backdrop" onMouseDown={() => !runningId && onClose()}>
      <div
        className="modal hub-tool-modal"
        style={{ width: 'min(640px, 92vw)', maxWidth: '92vw' }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <h3>一键批处理配方宏</h3>
        <p className="muted" style={{ margin: '0 0 12px', fontSize: 12 }}>
          把常用的多步操作组合保存为配方，点击「运行」即可在当前文档上顺序执行（结果自动压入撤销栈，安全无损）。
        </p>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 14, maxHeight: 220, overflowY: 'auto' }}>
          {macros.map((m) => {
            const steps = [
              m.compress ? `压缩(${m.compressLevel})` : '',
              m.pageNumbers ? '加页码' : '',
              m.watermark ? `水印「${m.watermarkText}」` : ''
            ]
              .filter(Boolean)
              .join(' → ')
            return (
              <div
                key={m.id}
                style={{
                  border: '1px solid var(--border)',
                  borderRadius: 10,
                  padding: '10px 12px',
                  background: 'var(--bg-subtle)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 13, fontWeight: 600 }}>{m.name}</div>
                  <div className="muted" style={{ fontSize: 11.5, marginTop: 2 }}>{steps}</div>
                </div>
                <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                  <button
                    type="button"
                    className="primary"
                    disabled={Boolean(runningId)}
                    onClick={async () => {
                      setRunningId(m.id)
                      try {
                        await onRun(m)
                        onClose()
                      } finally {
                        setRunningId(null)
                      }
                    }}
                  >
                    {runningId === m.id ? '执行中…' : '运行'}
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(runningId)}
                    onClick={() => setMacros((prev) => prev.filter((x) => x.id !== m.id))}
                  >
                    删
                  </button>
                </div>
              </div>
            )
          })}
        </div>

        <div className="settings-card" style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <strong style={{ fontSize: 12.5 }}>新建配方</strong>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="配方名称" style={{ flex: 1, minWidth: 160 }} />
            <label style={{ fontSize: 12 }}>
              <input type="checkbox" checked={compress} onChange={(e) => setCompress(e.target.checked)} />
              压缩
            </label>
            {compress && (
              <select value={compressLevel} onChange={(e) => setCompressLevel(e.target.value as 'low' | 'medium' | 'high')}>
                <option value="low">轻度</option>
                <option value="medium">均衡</option>
                <option value="high">强力</option>
              </select>
            )}
            <label style={{ fontSize: 12 }}>
              <input type="checkbox" checked={pageNumbers} onChange={(e) => setPageNumbers(e.target.checked)} />
              加页码
            </label>
            <label style={{ fontSize: 12 }}>
              <input type="checkbox" checked={watermark} onChange={(e) => setWatermark(e.target.checked)} />
              水印
            </label>
            {watermark && (
              <input type="text" value={watermarkText} onChange={(e) => setWatermarkText(e.target.value)} placeholder="水印文字" style={{ width: 130 }} />
            )}
            <button type="button" onClick={addRecipe}>+ 保存配方</button>
          </div>
        </div>

        <div className="modal-actions" style={{ marginTop: 14 }}>
          <button onClick={onClose} disabled={Boolean(runningId)}>关闭</button>
        </div>
      </div>
    </div>
  )
}
