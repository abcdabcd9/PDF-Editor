import { useEffect, useState } from 'react'

interface PrinterItem {
  name: string
  displayName: string
  isDefault: boolean
}

interface Props {
  fileName: string
  pageCount: number
  onClose: () => void
  onPrint: (opts: {
    deviceName?: string
    copies: number
    color: boolean
    duplexMode: 'simplex' | 'longEdge' | 'shortEdge'
    landscape: boolean
  }) => Promise<void>
}

export default function PrintModal({ fileName, pageCount, onClose, onPrint }: Props) {
  const [printers, setPrinters] = useState<PrinterItem[]>([])
  const [deviceName, setDeviceName] = useState('')
  const [copies, setCopies] = useState(1)
  const [duplexMode, setDuplexMode] = useState<'simplex' | 'longEdge' | 'shortEdge'>('simplex')
  const [color, setColor] = useState(true)
  const [landscape, setLandscape] = useState(false)
  const [printing, setPrinting] = useState(false)
  const [err, setErr] = useState('')

  useEffect(() => {
    let alive = true
    void (async () => {
      const res = await window.api.listPrinters()
      if (!alive) return
      if (!res.ok) setErr(res.error)
      else {
        setPrinters(res.data)
        const def = res.data.find((p) => p.isDefault) || res.data[0]
        if (def) setDeviceName(def.name)
      }
    })()
    return () => {
      alive = false
    }
  }, [])

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setPrinting(true)
    setErr('')
    try {
      await onPrint({
        deviceName: deviceName || undefined,
        copies: Math.max(1, copies),
        color,
        duplexMode,
        landscape
      })
      onClose()
    } catch (ex) {
      setErr((ex as Error).message || String(ex))
    } finally {
      setPrinting(false)
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={() => !printing && onClose()}>
      <div
        className="modal hub-tool-modal"
        style={{ width: 'min(520px, 92vw)', maxWidth: '92vw' }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <h3>打印文档</h3>
        <p className="muted" style={{ margin: '0 0 12px', fontSize: 12 }}>
          {fileName} · 共 {pageCount} 页（支持单面 / 双面长边 / 双面短边翻转打印）
        </p>
        <form onSubmit={(e) => void submit(e)}>
          <div className="settings-card">
            <div className="settings-row">
              <div className="settings-row-text">
                <strong>目标打印机</strong>
              </div>
              <select
                value={deviceName}
                onChange={(e) => setDeviceName(e.target.value)}
                style={{ maxWidth: 260 }}
              >
                {printers.length === 0 ? (
                  <option value="">系统默认打印对话框</option>
                ) : (
                  printers.map((p) => (
                    <option key={p.name} value={p.name}>
                      {p.displayName}
                      {p.isDefault ? '（默认）' : ''}
                    </option>
                  ))
                )}
              </select>
            </div>
            <div className="settings-row">
              <div className="settings-row-text">
                <strong>双面打印</strong>
                <span>选择单面或双面自动翻转方式</span>
              </div>
              <select
                value={duplexMode}
                onChange={(e) => setDuplexMode(e.target.value as 'simplex' | 'longEdge' | 'shortEdge')}
              >
                <option value="simplex">单面打印</option>
                <option value="longEdge">双面打印（长边翻转）</option>
                <option value="shortEdge">双面打印（短边翻转）</option>
              </select>
            </div>
            <div className="settings-row">
              <div className="settings-row-text">
                <strong>打印份数</strong>
              </div>
              <input
                type="number"
                min={1}
                max={99}
                value={copies}
                onChange={(e) => setCopies(Math.max(1, Number(e.target.value) || 1))}
                style={{ width: 72 }}
              />
            </div>
            <div className="settings-row">
              <div className="settings-row-text">
                <strong>色彩模式</strong>
              </div>
              <select value={color ? 'color' : 'bw'} onChange={(e) => setColor(e.target.value === 'color')}>
                <option value="color">彩色</option>
                <option value="bw">黑白（省墨）</option>
              </select>
            </div>
            <div className="settings-row">
              <div className="settings-row-text">
                <strong>页面方向</strong>
              </div>
              <select value={landscape ? 'land' : 'port'} onChange={(e) => setLandscape(e.target.value === 'land')}>
                <option value="port">纵向（推荐）</option>
                <option value="land">横向</option>
              </select>
            </div>
          </div>

          {err && <div className="modal-err" style={{ marginTop: 8 }}>{err}</div>}

          <div className="modal-actions" style={{ marginTop: 14 }}>
            <button type="button" onClick={onClose} disabled={printing}>
              取消
            </button>
            <button type="submit" className="primary" disabled={printing}>
              {printing ? '正在发送…' : '开始打印'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
