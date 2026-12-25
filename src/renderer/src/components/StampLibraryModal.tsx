import { useEffect, useRef, useState } from 'react'
import { TrashIcon } from './Icons'

export interface SavedStamp {
  id: string
  name: string
  dataUrl: string
}

const STORAGE_KEY = 'ues-pdf:stamps:v1'

function loadStamps(): SavedStamp[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function saveStamps(list: SavedStamp[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list))
  } catch {
    /* ignore quota errors */
  }
}

function dataUrlToBytes(dataUrl: string): Uint8Array {
  const b64 = dataUrl.split(',')[1] || ''
  const bin = atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

interface Props {
  onClose: () => void
  onStamp: (name: string, bytes: Uint8Array) => void
}

export default function StampLibraryModal({ onClose, onStamp }: Props) {
  const [stamps, setStamps] = useState<SavedStamp[]>(() => loadStamps())
  const [tab, setTab] = useState<'lib' | 'draw'>('lib')
  const [name, setName] = useState('我的签名')
  const [penColor, setPenColor] = useState('#111827')
  const [drawing, setDrawing] = useState(false)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    saveStamps(stamps)
  }, [stamps])

  const clearCanvas = () => {
    const c = canvasRef.current
    if (!c) return
    const ctx = c.getContext('2d')!
    ctx.clearRect(0, 0, c.width, c.height)
  }

  const getPos = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    return {
      x: ((e.clientX - r.left) / r.width) * e.currentTarget.width,
      y: ((e.clientY - r.top) / r.height) * e.currentTarget.height
    }
  }

  const startDraw = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const c = canvasRef.current
    if (!c) return
    const ctx = c.getContext('2d')!
    const p = getPos(e)
    ctx.strokeStyle = penColor
    ctx.lineWidth = 3.2
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.beginPath()
    ctx.moveTo(p.x, p.y)
    setDrawing(true)
  }

  const moveDraw = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!drawing || !canvasRef.current) return
    const ctx = canvasRef.current.getContext('2d')!
    const p = getPos(e)
    ctx.lineTo(p.x, p.y)
    ctx.stroke()
  }

  const endDraw = () => setDrawing(false)

  const saveDrawn = () => {
    const c = canvasRef.current
    if (!c) return
    const dataUrl = c.toDataURL('image/png')
    const item: SavedStamp = {
      id: `st-${Date.now()}`,
      name: name.trim() || '手写签名',
      dataUrl
    }
    setStamps((prev) => [item, ...prev])
    clearCanvas()
    setTab('lib')
  }

  const onImportFile = (file: File | undefined) => {
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      const dataUrl = String(reader.result || '')
      if (!dataUrl.startsWith('data:image/')) return
      const item: SavedStamp = {
        id: `st-${Date.now()}`,
        name: file.name.replace(/\.(png|jpe?g|webp)$/i, '') || '印章图片',
        dataUrl
      }
      setStamps((prev) => [item, ...prev])
    }
    reader.readAsDataURL(file)
  }

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div
        className="modal hub-tool-modal"
        style={{ width: 'min(640px, 92vw)', maxWidth: '92vw' }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
          <h3 style={{ margin: 0 }}>手写签名与印章库</h3>
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              type="button"
              className={tab === 'lib' ? 'primary' : ''}
              onClick={() => setTab('lib')}
            >
              本地印章库 ({stamps.length})
            </button>
            <button
              type="button"
              className={tab === 'draw' ? 'primary' : ''}
              onClick={() => setTab('draw')}
            >
              手写绘制签名
            </button>
          </div>
        </div>

        {tab === 'lib' && (
          <>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <span className="muted" style={{ fontSize: 12 }}>
                保存透明 PNG 签名或印章，点击「盖章」即可一键插入当前页
              </span>
              <button type="button" onClick={() => fileRef.current?.click()}>
                + 导入 PNG/JPG
              </button>
              <input
                ref={fileRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                hidden
                onChange={(e) => {
                  onImportFile(e.target.files?.[0])
                  e.target.value = ''
                }}
              />
            </div>

            {stamps.length === 0 ? (
              <div className="queue-empty">暂无签名或印章，请点击上方「手写绘制签名」或「+ 导入 PNG/JPG」</div>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))', gap: 10, maxHeight: 320, overflowY: 'auto' }}>
                {stamps.map((s) => (
                  <div
                    key={s.id}
                    style={{
                      border: '1px solid var(--border)',
                      borderRadius: 10,
                      padding: 10,
                      background: 'var(--bg-subtle)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 8
                    }}
                  >
                    <div
                      style={{
                        height: 68,
                        borderRadius: 6,
                        background: '#ffffff',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        padding: 4
                      }}
                    >
                      <img src={s.dataUrl} alt={s.name} style={{ maxHeight: '100%', maxWidth: '100%', objectFit: 'contain' }} />
                    </div>
                    <div style={{ fontSize: 12, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {s.name}
                    </div>
                    <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                      <button
                        type="button"
                        className="primary"
                        style={{ flex: 1, fontSize: 12, padding: '5px 10px', borderRadius: 999 }}
                        onClick={() => {
                          onStamp(s.name, dataUrlToBytes(s.dataUrl))
                          onClose()
                        }}
                      >
                        盖章
                      </button>
                      <button
                        type="button"
                        className="stamp-delete-btn"
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          padding: '5px 10px',
                          borderRadius: 999,
                          minWidth: 32
                        }}
                        onClick={() => setStamps((prev) => prev.filter((x) => x.id !== s.id))}
                        title="删除"
                        aria-label={`删除 ${s.name}`}
                      >
                        <TrashIcon size={14} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        {tab === 'draw' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <label style={{ fontSize: 12 }}>
                名称
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  style={{ width: 150 }}
                />
              </label>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span className="muted" style={{ fontSize: 12 }}>墨色</span>
                {['#111827', '#0f4c81', '#dc2626'].map((c) => (
                  <button
                    key={c}
                    type="button"
                    className={'ink-dot' + (penColor === c ? ' active' : '')}
                    style={{ background: c }}
                    onClick={() => setPenColor(c)}
                  />
                ))}
              </div>
              <button type="button" onClick={clearCanvas} style={{ marginLeft: 'auto' }}>
                清空画布
              </button>
            </div>
            <canvas
              ref={canvasRef}
              width={560}
              height={180}
              onMouseDown={startDraw}
              onMouseMove={moveDraw}
              onMouseUp={endDraw}
              onMouseLeave={endDraw}
              style={{
                width: '100%',
                height: 180,
                background: '#ffffff',
                border: '1.5px dashed var(--border-strong)',
                borderRadius: 10,
                cursor: 'crosshair',
                touchAction: 'none'
              }}
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="primary" onClick={saveDrawn}>
                保存到本地印章库
              </button>
            </div>
          </div>
        )}

        <div className="modal-actions" style={{ marginTop: 14 }}>
          <button onClick={onClose}>关闭</button>
        </div>
      </div>
    </div>
  )
}
