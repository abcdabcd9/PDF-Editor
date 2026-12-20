import { useEffect, useState } from 'react'

export interface LocalCert {
  subject: string
  issuer: string
  notAfter: string
  thumbprint: string
  hasPrivateKey: boolean
  isSpanishCa: boolean
}

interface Props {
  bytes?: Uint8Array | null
  fileName?: string
  pageIndex?: number
  onClose: () => void
  onStampCert?: (cert: LocalCert) => void
  onSigned?: (signedBytes: Uint8Array) => void
  onNotify?: (msg: string) => void
}

function cnOf(dn: string): string {
  const m = dn.match(/CN=([^,]+)/i)
  return m ? m[1].trim() : dn
}

export default function CertModal({
  bytes,
  fileName,
  pageIndex = 0,
  onClose,
  onStampCert,
  onSigned,
  onNotify
}: Props) {
  const [tab, setTab] = useState<'pades' | 'system'>('pades')
  const [certs, setCerts] = useState<LocalCert[]>([])
  const [loading, setLoading] = useState(false)
  const [err, setErr] = useState('')
  const [certPath, setCertPath] = useState('')
  const [certName, setCertName] = useState('')
  const [password, setPassword] = useState('')
  const [reason, setReason] = useState('')
  const [location, setLocation] = useState('')
  const [visible, setVisible] = useState(true)
  const [signing, setSigning] = useState(false)
  const [afHint, setAfHint] = useState('')

  useEffect(() => {
    if (tab !== 'system') return
    let alive = true
    setLoading(true)
    setErr('')
    void (async () => {
      const res = await window.api.listCertificates()
      if (!alive) return
      if (!res.ok) setErr(res.error)
      else setCerts(res.data)
      setLoading(false)
    })()
    return () => {
      alive = false
    }
  }, [tab])

  const pickCert = async () => {
    const r = await window.api.pickP12Cert()
    if (!r.ok) {
      setErr(r.error)
      return
    }
    if (r.data) {
      setCertPath(r.data.path)
      setCertName(r.data.name)
      setErr('')
    }
  }

  const doSign = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!bytes || !certPath) return
    setSigning(true)
    setErr('')
    try {
      const r = await window.api.signPades(bytes, {
        certPath,
        password,
        reason,
        location,
        visible,
        pageIndex
      })
      if (!r.ok) {
        setErr(r.error)
        return
      }
      onSigned?.(r.data)
      onNotify?.('已完成具备法律效力的 PAdES 数字签名（可用 Adobe / 政府网站验签）')
      onClose()
    } finally {
      setSigning(false)
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={() => !signing && onClose()}>
      <div
        className="modal hub-tool-modal"
        style={{ width: 'min(680px, 92vw)', maxWidth: '92vw' }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
          <h3 style={{ margin: 0 }}>电子证书数字签名</h3>
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              type="button"
              className={tab === 'pades' ? 'primary' : ''}
              onClick={() => setTab('pades')}
            >
              PAdES 真签名 (.p12/.pfx)
            </button>
            <button
              type="button"
              className={tab === 'system' ? 'primary' : ''}
              onClick={() => setTab('system')}
            >
              本机证书 / AutoFirma
            </button>
          </div>
        </div>

        {tab === 'pades' && (
          <form onSubmit={(e) => void doSign(e)}>
            <p className="muted" style={{ margin: '0 0 12px', fontSize: 12, lineHeight: 1.5 }}>
              内置 <strong>pyHanko</strong> 离线引擎，无需安装 AutoFirma，直接使用你的西班牙 <strong>FNMT / ACCV</strong> 个人证书文件（<code>.p12</code> / <code>.pfx</code>）生成<strong>标准 PAdES 密码学签名</strong>。证书与密码仅在内存中一次性使用，绝不保存到磁盘。
            </p>
            <div className="settings-card">
              <div className="settings-row">
                <div className="settings-row-text">
                  <strong>个人证书文件（.p12 / .pfx）</strong>
                  <span>{certName || '尚未选择证书文件'}</span>
                </div>
                <button type="button" onClick={() => void pickCert()}>
                  {certName ? '更换证书…' : '选择证书…'}
                </button>
              </div>
              <div className="settings-row">
                <div className="settings-row-text">
                  <strong>证书密码</strong>
                  <span>导出或安装 FNMT / ACCV 证书时设置的保护密码</span>
                </div>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="输入证书密码"
                  style={{ width: 200 }}
                />
              </div>
              <div className="settings-row">
                <div className="settings-row-text">
                  <strong>签名原因（可选）</strong>
                </div>
                <input
                  type="text"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="如：本人确认签署"
                  style={{ width: 200 }}
                />
              </div>
              <div className="settings-row">
                <div className="settings-row-text">
                  <strong>签名地点（可选）</strong>
                </div>
                <input
                  type="text"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="如：Madrid"
                  style={{ width: 200 }}
                />
              </div>
              <div className="settings-row">
                <div className="settings-row-text">
                  <strong>在第 {pageIndex + 1} 页显示可视签章框</strong>
                  <span>左下角写入标准 PDF 签名域</span>
                </div>
                <input
                  type="checkbox"
                  checked={visible}
                  onChange={(e) => setVisible(e.target.checked)}
                />
              </div>
            </div>

            {err && <div className="modal-err" style={{ marginTop: 8 }}>{err}</div>}

            <div className="modal-actions" style={{ marginTop: 14 }}>
              <button type="button" onClick={onClose} disabled={signing}>
                取消
              </button>
              <button
                type="submit"
                className="primary"
                disabled={!bytes || !certPath || signing}
                title={!fileName ? undefined : `签署 ${fileName}`}
              >
                {signing ? '正在签名…' : '立即执行 PAdES 数字签名'}
              </button>
            </div>
          </form>
        )}

        {tab === 'system' && (
          <>
            <p className="muted" style={{ margin: '0 0 10px', fontSize: 12, lineHeight: 1.5 }}>
              自动扫描当前系统证书存储区（Windows <code>Cert:\CurrentUser\My</code> / macOS 钥匙串），高亮西班牙 <strong>FNMT / ACCV / DNIe</strong> 证书，可快速插入可视签章。
            </p>
            {loading && <div className="queue-empty">正在读取本机证书…</div>}
            {err && <div className="modal-err">{err}</div>}
            {!loading && !err && certs.length === 0 && (
              <div className="queue-empty">未检测到本机西班牙个人证书</div>
            )}
            {!loading && !err && certs.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 320, overflowY: 'auto' }}>
                {certs.map((c) => (
                  <div
                    key={c.thumbprint}
                    style={{
                      border: '1px solid var(--border)',
                      borderRadius: 10,
                      padding: '10px 12px',
                      background: c.isSpanishCa ? 'var(--accent-soft)' : 'var(--bg-subtle)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 12
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 13, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <span>{cnOf(c.subject)}</span>
                        {c.isSpanishCa && (
                          <span className="flow-meta-pill" style={{ fontSize: 10.5, padding: '1px 7px' }}>
                            西班牙 CA
                          </span>
                        )}
                      </div>
                      <div className="muted" style={{ fontSize: 11.5, marginTop: 3 }}>
                        颁发者：{cnOf(c.issuer)} · 有效期至：{c.notAfter}
                      </div>
                    </div>
                    {onStampCert && (
                      <button
                        type="button"
                        className="primary"
                        style={{ flexShrink: 0, fontSize: 12, padding: '5px 10px' }}
                        onClick={() => {
                          onStampCert(c)
                          onClose()
                        }}
                      >
                        插入签章
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
            <div className="modal-actions" style={{ marginTop: 14, justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              {bytes && (
                <button
                  type="button"
                  onClick={async () => {
                    setAfHint('')
                    const r = await window.api.openAutoFirma(bytes, fileName || 'document.pdf')
                    if (!r.ok) {
                      setErr(r.error)
                    } else if (r.data.launched) {
                      onNotify?.('已启动 AutoFirma，请在其中完成法律效力 PAdES 签名')
                      onClose()
                    } else {
                      setAfHint(`未检测到本地 AutoFirma，可前往官网免费下载：${r.data.downloadUrl}`)
                    }
                  }}
                  title="调用西班牙政府官方 AutoFirma 直接使用本机不可导出证书/智能卡完成 PAdES 签名"
                >
                  用 AutoFirma 签名 (PAdES)…
                </button>
              )}
              <button onClick={onClose}>关闭</button>
            </div>
            {afHint && (
              <div className="muted" style={{ fontSize: 11.5, marginTop: 8, wordBreak: 'break-all' }}>
                {afHint}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}
