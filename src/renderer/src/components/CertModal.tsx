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
  onClose: () => void
  onStampCert?: (cert: LocalCert) => void
  onNotify?: (msg: string) => void
}

function cnOf(dn: string): string {
  const m = dn.match(/CN=([^,]+)/i)
  return m ? m[1].trim() : dn
}

export default function CertModal({ bytes, fileName, onClose, onStampCert, onNotify }: Props) {
  const [certs, setCerts] = useState<LocalCert[]>([])
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState('')
  const [afHint, setAfHint] = useState('')

  useEffect(() => {
    let alive = true
    void (async () => {
      setLoading(true)
      setErr('')
      const res = await window.api.listCertificates()
      if (!alive) return
      if (!res.ok) setErr(res.error)
      else setCerts(res.data)
      setLoading(false)
    })()
    return () => {
      alive = false
    }
  }, [])

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div className="modal hub-tool-modal" style={{ width: 'min(720px, 92vw)', maxWidth: '92vw' }} onMouseDown={(e) => e.stopPropagation()}>
        <h3>本地电子证书（Windows 个人证书存储区）</h3>
        <p className="muted" style={{ margin: '0 0 10px', fontSize: 12, lineHeight: 1.5 }}>
          自动读取本机 <code>Cert:\CurrentUser\My</code> 中已安装的个人证书（自动识别西班牙 <strong>FNMT / ACCV / DNIe / CERES / Camerfirma</strong>）。
          <br />
          说明：当前版本支持直接插入带证书信息的<strong>可视签章</strong>；具备法律效力的底层 PAdES/RFC3161 密码学签名（不导出私钥）建议配合官方 AutoFirma 或后续接入 CNG 签名后端。
        </p>

        {loading && <div className="queue-empty">正在读取本机证书…</div>}
        {err && <div className="modal-err">{err}</div>}
        {!loading && !err && certs.length === 0 && (
          <div className="queue-empty">未在当前 Windows 用户证书存储区中检测到个人证书</div>
        )}

        {!loading && !err && certs.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 360, overflowY: 'auto' }}>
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
                    <span
                      style={{
                        fontSize: 10.5,
                        padding: '1px 6px',
                        borderRadius: 999,
                        border: '1px solid var(--border)',
                        color: c.hasPrivateKey ? '#16a34a' : 'var(--text-muted)'
                      }}
                    >
                      {c.hasPrivateKey ? '含私钥' : '无私钥'}
                    </span>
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
              title="调用西班牙政府官方 AutoFirma 完成具备法律效力的 PAdES 密码学签名"
            >
              用 AutoFirma 法律效力签名 (PAdES)…
            </button>
          )}
          <button onClick={onClose}>关闭</button>
        </div>
        {afHint && (
          <div className="muted" style={{ fontSize: 11.5, marginTop: 8, wordBreak: 'break-all' }}>
            {afHint}
          </div>
        )}
      </div>
    </div>
  )
}
