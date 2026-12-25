import { useEffect, useState } from 'react'

export interface LocalCert {
  subject: string
  issuer: string
  notAfter: string
  thumbprint: string
  hasPrivateKey: boolean
  isSpanishCa: boolean
}

interface PickedFile {
  path: string
  name: string
  size: number
  isPdf: boolean
  isXml: boolean
}

type SigPreset = 'bottom-left' | 'bottom-right' | 'bottom-center' | 'top-left' | 'top-right' | 'custom'

const PRESET_BOX: Record<Exclude<SigPreset, 'custom'>, [number, number, number, number]> = {
  'bottom-left': [40, 40, 250, 110],
  'bottom-right': [345, 40, 555, 110],
  'bottom-center': [192, 40, 402, 110],
  'top-left': [40, 730, 250, 800],
  'top-right': [345, 730, 555, 800]
}

const DEFAULT_LAYER2_TEXT =
  'Firmado digitalmente por $$SUBJECTCN$$\nFecha: $$SIGNDATE=dd/MM/yyyy HH:mm$$'

interface Props {
  bytes?: Uint8Array | null
  fileName?: string
  pageIndex?: number
  standalone?: boolean
  /** 从画幅拖拽框选返回后的精确 PDF 坐标（左下原点 pt）及真实页面尺寸 */
  pickedSigBox?: { pageIndex: number; box: [number, number, number, number]; pageW: number; pageH: number } | null
  /** 点击「在页面上框选位置」时触发，回到画幅进入框选模式 */
  onRequestPickBox?: () => void
  onClose: () => void
  onStampCert?: (
    cert: LocalCert,
    targetPage: number,
    sigBox: [number, number, number, number],
    pageH: number
  ) => void
  onSigned?: (signedBytes: Uint8Array) => void
  onNotify?: (msg: string) => void
}

function cnOf(dn: string): string {
  const m = dn.match(/CN=([^,]+)/i)
  return m ? m[1].trim() : dn
}

function fmtSize(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / (1024 * 1024)).toFixed(2)} MB`
}

export default function CertModal({
  bytes,
  fileName,
  pageIndex = 0,
  standalone = false,
  pickedSigBox = null,
  onRequestPickBox,
  onClose,
  onStampCert,
  onSigned,
  onNotify
}: Props) {
  const [tab, setTab] = useState<'autofirma' | 'pades'>('autofirma')
  const [certs, setCerts] = useState<LocalCert[]>([])
  const [selectedThumb, setSelectedThumb] = useState<string>('')
  const [loading, setLoading] = useState(false)
  const [err, setErr] = useState('')
  const [afStatus, setAfStatus] = useState<{ installed: boolean; downloadUrl: string } | null>(null)
  const [pickedFile, setPickedFile] = useState<PickedFile | null>(null)

  const [certPath, setCertPath] = useState('')
  const [certName, setCertName] = useState('')
  const [password, setPassword] = useState('')
  const [reason, setReason] = useState('')
  const [location, setLocation] = useState('')
  const [visible, setVisible] = useState(true)
  const [targetPage, setTargetPage] = useState(pickedSigBox ? pickedSigBox.pageIndex : pageIndex)
  const [sigPreset, setSigPreset] = useState<SigPreset>(pickedSigBox ? 'custom' : 'bottom-left')
  const [customX, setCustomX] = useState(pickedSigBox ? Math.round(pickedSigBox.box[0]) : 40)
  const [customY, setCustomY] = useState(pickedSigBox ? Math.round(pickedSigBox.box[1]) : 40)
  const [customW, setCustomW] = useState(
    pickedSigBox ? Math.max(40, Math.round(pickedSigBox.box[2] - pickedSigBox.box[0])) : 210
  )
  const [customH, setCustomH] = useState(
    pickedSigBox ? Math.max(24, Math.round(pickedSigBox.box[3] - pickedSigBox.box[1])) : 70
  )
  const [layer2Text, setLayer2Text] = useState(DEFAULT_LAYER2_TEXT)
  const [signing, setSigning] = useState(false)

  // 每次从画幅框选返回后同步更新位置与页码
  useEffect(() => {
    if (!pickedSigBox) return
    setVisible(true)
    setTargetPage(pickedSigBox.pageIndex)
    setSigPreset('custom')
    setCustomX(Math.round(pickedSigBox.box[0]))
    setCustomY(Math.round(pickedSigBox.box[1]))
    setCustomW(Math.max(40, Math.round(pickedSigBox.box[2] - pickedSigBox.box[0])))
    setCustomH(Math.max(24, Math.round(pickedSigBox.box[3] - pickedSigBox.box[1])))
  }, [pickedSigBox])

  const activeFileName = standalone ? pickedFile?.name || '' : fileName || 'document.pdf'
  const isPdfTarget = standalone ? Boolean(pickedFile?.isPdf) : true
  const isXmlTarget = standalone ? Boolean(pickedFile?.isXml) : false
  const targetFormat = isPdfTarget ? 'PAdES (.pdf)' : isXmlTarget ? 'XAdES (.xsig)' : 'CAdES (.csig)'
  const hasTarget = standalone ? Boolean(pickedFile) : Boolean(bytes)

  const activeSigBox: [number, number, number, number] =
    sigPreset === 'custom'
      ? [
          Math.max(0, customX),
          Math.max(0, customY),
          Math.max(10, customX + Math.max(40, customW)),
          Math.max(10, customY + Math.max(24, customH))
        ]
      : PRESET_BOX[sigPreset]

  // 检测 AutoFirma 安装状态（Win/Mac 双端统一）
  useEffect(() => {
    let alive = true
    void (async () => {
      const r = await window.api.getAutoFirmaStatus()
      if (!alive || !r.ok) return
      setAfStatus({ installed: r.data.installed, downloadUrl: r.data.downloadUrl })
    })()
    return () => {
      alive = false
    }
  }, [])

  // 枚举本机证书（Windows 证书存储区 / macOS 钥匙串）
  useEffect(() => {
    if (tab !== 'autofirma') return
    let alive = true
    setLoading(true)
    setErr('')
    void (async () => {
      const res = await window.api.listCertificates()
      if (!alive) return
      if (!res.ok) setErr(res.error)
      else {
        setCerts(res.data)
        const firstEs = res.data.find((c) => c.isSpanishCa) ?? res.data[0]
        if (firstEs) setSelectedThumb((prev) => prev || firstEs.thumbprint)
      }
      setLoading(false)
    })()
    return () => {
      alive = false
    }
  }, [tab])

  const selectedCert = certs.find((c) => c.thumbprint === selectedThumb) ?? null

  const pickFile = async () => {
    setErr('')
    const r = await window.api.pickAnyFileForSign()
    if (!r.ok) {
      setErr(r.error)
      return
    }
    if (r.data) setPickedFile(r.data)
  }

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

  const appendPlaceholder = (token: string) => {
    setLayer2Text((prev) => (prev ? `${prev}${prev.endsWith(' ') || prev.endsWith('\n') ? '' : ' '}${token}` : token))
  }

  const doAutoFirmaSign = async () => {
    if (!hasTarget) return
    setSigning(true)
    setErr('')
    try {
      const r = await window.api.signWithAutoFirma({
        bytes: standalone ? undefined : (bytes ?? undefined),
        filePath: standalone ? pickedFile?.path : undefined,
        fileName: activeFileName,
        certFilter: selectedCert ? cnOf(selectedCert.subject) : undefined,
        visible: isPdfTarget ? visible : false,
        pageIndex: targetPage,
        sigBox: isPdfTarget && visible ? activeSigBox : undefined,
        layer2Text: isPdfTarget && visible ? layer2Text : undefined,
        reason,
        location,
        saveToDisk: standalone
      })
      if (!r.ok) {
        setErr(r.error)
        return
      }
      if (standalone) {
        if (r.data.savedPath) {
          onNotify?.(`已通过 AutoFirma 完成 ${r.data.format.toUpperCase()} 签名并保存：${r.data.outputName}`)
          onClose()
        } else {
          onNotify?.('已取消保存签名文件')
        }
      } else if (r.data.signedBytes) {
        onSigned?.(r.data.signedBytes)
        onNotify?.('已通过 AutoFirma 完成具备法律效力的 PAdES 签名（已自动回传，可撤销）')
        onClose()
      }
    } finally {
      setSigning(false)
    }
  }

  const doSignP12 = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!certPath) return
    setSigning(true)
    setErr('')
    try {
      let srcBytes = bytes ?? null
      if (standalone && pickedFile?.isPdf) {
        const readRes = await window.api.readPdf(pickedFile.path)
        if (!readRes.ok) {
          setErr(readRes.error)
          return
        }
        srcBytes = readRes.data.bytes
      }
      if (!srcBytes) {
        setErr('请先选择一个 PDF 文件（非 PDF 文件请使用左侧「AutoFirma 全文件签名」）')
        return
      }
      const r = await window.api.signPades(srcBytes, {
        certPath,
        password,
        reason,
        location,
        visible,
        pageIndex: targetPage,
        sigBox: visible ? activeSigBox : undefined,
        layer2Text: visible ? layer2Text : undefined
      })
      if (!r.ok) {
        setErr(r.error)
        return
      }
      if (standalone) {
        const base = activeFileName.replace(/\.pdf$/i, '')
        const saveRes = await window.api.saveAs(r.data, `${base}_firmado.pdf`)
        if (saveRes.ok && saveRes.data) {
          const savedName = saveRes.data.path.split(/[\\/]/).pop() || `${base}_firmado.pdf`
          onNotify?.(`已完成 PAdES 数字签名并保存：${savedName}`)
          onClose()
        }
      } else {
        onSigned?.(r.data)
        onNotify?.('已完成具备法律效力的 PAdES 数字签名（可用 Adobe / VALIDe 验签）')
        onClose()
      }
    } finally {
      setSigning(false)
    }
  }

  // 共用：可视签章位置预设 + 自定义坐标 + 签章框文字编辑器
  const renderVisibleSigOptions = () => {
    const [llx, lly, urx, ury] = activeSigBox
    const pageW = pickedSigBox?.pageW || 595
    const pageH = pickedSigBox?.pageH || 842
    const aspect = pageW / Math.max(1, pageH)
    const previewH = aspect >= 1 ? 40 : 56
    const previewW = Math.round(previewH * aspect)
    const previewStyle: React.CSSProperties = {
      position: 'absolute',
      left: `${Math.max(0, Math.min(100, (llx / pageW) * 100))}%`,
      bottom: `${Math.max(0, Math.min(100, (lly / pageH) * 100))}%`,
      width: `${Math.max(2, Math.min(100, ((urx - llx) / pageW) * 100))}%`,
      height: `${Math.max(2, Math.min(100, ((ury - lly) / pageH) * 100))}%`,
      background: 'var(--accent-soft)',
      border: '1px dashed var(--accent)',
      borderRadius: 2,
      boxSizing: 'border-box'
    }

    return (
      <div className="settings-card" style={{ marginBottom: 8 }}>
        <div className="settings-row">
          <div className="settings-row-text">
            <strong>显示可视签章框</strong>
            <span>在指定页写入标准 PAdES 签名外观框</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <label style={{ fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              页码
              <input
                type="number"
                min={1}
                value={targetPage + 1}
                onChange={(e) => setTargetPage(Math.max(0, Number(e.target.value) - 1))}
                style={{ width: 56 }}
              />
            </label>
            <input
              type="checkbox"
              checked={visible}
              onChange={(e) => setVisible(e.target.checked)}
            />
          </div>
        </div>

        {visible && (
          <>
            <div className="settings-row" style={{ alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
              <div className="settings-row-text">
                <strong>签章位置</strong>
                <span>
                  {sigPreset === 'custom'
                    ? `已框选：第 ${targetPage + 1} 页（${Math.round(customW)} × ${Math.round(customH)} pt）`
                    : '选择快捷位置，或直接回到页面上拖动框选'}
                </span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <div
                  title={`页面签章位置示意（${Math.round(pageW)} × ${Math.round(pageH)} pt）`}
                  style={{
                    position: 'relative',
                    width: previewW,
                    height: previewH,
                    background: '#fff',
                    border: '1px solid var(--border-strong)',
                    borderRadius: 3,
                    overflow: 'hidden',
                    flexShrink: 0
                  }}
                >
                  <div style={previewStyle} />
                </div>
                {!standalone && onRequestPickBox && (
                  <button
                    type="button"
                    className="primary"
                    style={{ fontSize: 12, padding: '5px 10px' }}
                    onClick={onRequestPickBox}
                  >
                    在页面上框选位置…
                  </button>
                )}
                <select
                  value={sigPreset}
                  onChange={(e) => setSigPreset(e.target.value as SigPreset)}
                >
                  <option value="bottom-left">左下角（默认）</option>
                  <option value="bottom-right">右下角</option>
                  <option value="bottom-center">底部居中</option>
                  <option value="top-left">左上角</option>
                  <option value="top-right">右上角</option>
                  <option value="custom">已框选位置</option>
                </select>
              </div>
            </div>

            <div className="settings-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 6 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <strong style={{ fontSize: 12.5 }}>签章框内文字（可自改）</strong>
                <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                  <button type="button" style={{ fontSize: 11, padding: '2px 7px' }} onClick={() => appendPlaceholder('$$SUBJECTCN$$')}>
                    + 姓名
                  </button>
                  <button type="button" style={{ fontSize: 11, padding: '2px 7px' }} onClick={() => appendPlaceholder('$$SIGNDATE=dd/MM/yyyy HH:mm$$')}>
                    + 日期
                  </button>
                  <button type="button" style={{ fontSize: 11, padding: '2px 7px' }} onClick={() => appendPlaceholder('$$REASON$$')}>
                    + 原因
                  </button>
                  <button type="button" style={{ fontSize: 11, padding: '2px 7px' }} onClick={() => appendPlaceholder('$$LOCATION$$')}>
                    + 地点
                  </button>
                </div>
              </div>
              <textarea
                rows={2}
                value={layer2Text}
                onChange={(e) => setLayer2Text(e.target.value)}
                placeholder="输入签章框内显示的文字，可自由使用中文/西文/英文及占位符"
                style={{ width: '100%', boxSizing: 'border-box', fontSize: 12, padding: '6px 8px', resize: 'vertical' }}
              />
            </div>
          </>
        )}

        <div className="settings-row">
          <div className="settings-row-text">
            <strong>签名原因 / 地点（可选）</strong>
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            <input
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="原因"
              style={{ width: 120 }}
            />
            <input
              type="text"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder="地点"
              style={{ width: 100 }}
            />
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="modal-backdrop" onMouseDown={() => !signing && onClose()}>
      <div
        className="modal hub-tool-modal"
        style={{ width: 'min(720px, 94vw)', maxWidth: '94vw', maxHeight: '92vh', overflowY: 'auto' }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10, gap: 8, flexWrap: 'wrap' }}>
          <h3 style={{ margin: 0 }}>
            {standalone ? '电子证书签名（全文件通用）' : '电子证书数字签名'}
          </h3>
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              type="button"
              className={tab === 'autofirma' ? 'primary' : ''}
              onClick={() => setTab('autofirma')}
            >
              AutoFirma 真签名（全文件）
            </button>
            <button
              type="button"
              className={tab === 'pades' ? 'primary' : ''}
              onClick={() => setTab('pades')}
            >
              内置 .p12/.pfx（仅 PDF）
            </button>
          </div>
        </div>

        {standalone && (
          <div className="settings-card" style={{ marginBottom: 12 }}>
            <div className="settings-row">
              <div className="settings-row-text">
                <strong>待签名文件（支持所有格式）</strong>
                <span>
                  {pickedFile
                    ? `${pickedFile.name} · ${fmtSize(pickedFile.size)} → 将生成 ${targetFormat}`
                    : '支持 PDF、Word、Excel、PPT、XML、ZIP、图片等任意文件'}
                </span>
              </div>
              <button type="button" onClick={() => void pickFile()} disabled={signing}>
                {pickedFile ? '更换文件…' : '选择文件…'}
              </button>
            </div>
          </div>
        )}

        {tab === 'autofirma' && (
          <>
            <div
              className="settings-card"
              style={{
                marginBottom: 10,
                padding: '8px 12px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                flexWrap: 'wrap',
                fontSize: 12
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span
                  className="status-dot"
                  style={{ background: afStatus?.installed ? '#22c55e' : '#f59e0b' }}
                />
                <span>
                  {afStatus === null
                    ? '正在检测官方 AutoFirma…'
                    : afStatus.installed
                      ? '已检测到官方 AutoFirma（Windows / macOS 双端 CLI 自动回传）'
                      : '未检测到本地 AutoFirma，请先安装免费官方客户端以启用不可导出证书 / DNIe 签名'}
                </span>
              </div>
              {afStatus && !afStatus.installed && (
                <a
                  href={afStatus.downloadUrl}
                  target="_blank"
                  rel="noreferrer"
                  style={{ color: 'var(--accent)', fontSize: 12, fontWeight: 600 }}
                >
                  官方下载
                </a>
              )}
            </div>

            {loading && <div className="queue-empty">正在读取本机证书…</div>}
            {!loading && certs.length === 0 && !err && (
              <div className="queue-empty">未检测到本机证书；你仍可直接点击下方按钮，由 AutoFirma 弹出系统证书选择框</div>
            )}
            {!loading && certs.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 170, overflowY: 'auto', marginBottom: 10 }}>
                {certs.map((c) => {
                  const selected = selectedThumb === c.thumbprint
                  return (
                    <div
                      key={c.thumbprint}
                      onClick={() => setSelectedThumb(c.thumbprint)}
                      style={{
                        border: selected ? '1.5px solid var(--accent)' : '1px solid var(--border)',
                        borderRadius: 10,
                        padding: '8px 12px',
                        background: selected
                          ? 'var(--accent-soft)'
                          : c.isSpanishCa
                            ? 'var(--bg-surface)'
                            : 'var(--bg-subtle)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 10,
                        cursor: 'pointer'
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
                        <div className="muted" style={{ fontSize: 11.5, marginTop: 2 }}>
                          颁发者：{cnOf(c.issuer)} · 有效期至：{c.notAfter}
                        </div>
                      </div>
                      {!standalone && onStampCert && (
                        <button
                          type="button"
                          style={{ flexShrink: 0, fontSize: 11.5, padding: '4px 9px' }}
                          onClick={(e) => {
                            e.stopPropagation()
                            onStampCert(c, targetPage, activeSigBox, pickedSigBox?.pageH || 842)
                            onClose()
                          }}
                          title="仅插入可视外观章（非密码学签名）"
                        >
                          仅贴图章
                        </button>
                      )}
                    </div>
                  )
                })}
              </div>
            )}

            {isPdfTarget && renderVisibleSigOptions()}

            {err && <div className="modal-err" style={{ marginTop: 8 }}>{err}</div>}

            <div className="modal-actions" style={{ marginTop: 14, justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              {!standalone && bytes && (
                <button
                  type="button"
                  onClick={async () => {
                    const r = await window.api.openAutoFirma(bytes, fileName || 'document.pdf')
                    if (!r.ok) setErr(r.error)
                    else if (r.data.launched) {
                      onNotify?.('已打开官方 AutoFirma 外部界面')
                      onClose()
                    } else {
                      setErr(`未检测到本地 AutoFirma：${r.data.downloadUrl}`)
                    }
                  }}
                  disabled={signing}
                >
                  打开外部 AutoFirma 界面…
                </button>
              )}
              <div style={{ display: 'flex', gap: 8, marginLeft: 'auto' }}>
                <button type="button" onClick={onClose} disabled={signing}>
                  取消
                </button>
                <button
                  type="button"
                  className="primary"
                  disabled={!hasTarget || signing || afStatus?.installed === false}
                  onClick={() => void doAutoFirmaSign()}
                >
                  {signing ? '正在调用 AutoFirma 签名…' : `用 AutoFirma 签名 (${targetFormat})`}
                </button>
              </div>
            </div>
          </>
        )}

        {tab === 'pades' && (
          <form onSubmit={(e) => void doSignP12(e)}>
            <p className="muted" style={{ margin: '0 0 12px', fontSize: 12, lineHeight: 1.5 }}>
              内置 <strong>pyHanko</strong> 离线引擎，免装 AutoFirma，直接使用个人证书文件（<code>.p12</code> / <code>.pfx</code>）对 PDF 生成<strong>标准 PAdES 密码学签名</strong>。证书与密码仅在内存中一次性使用，绝不落盘。
            </p>
            <div className="settings-card" style={{ marginBottom: 8 }}>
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
            </div>

            {isPdfTarget && renderVisibleSigOptions()}

            {err && <div className="modal-err" style={{ marginTop: 8 }}>{err}</div>}

            <div className="modal-actions" style={{ marginTop: 14 }}>
              <button type="button" onClick={onClose} disabled={signing}>
                取消
              </button>
              <button
                type="submit"
                className="primary"
                disabled={!hasTarget || !isPdfTarget || !certPath || signing}
              >
                {signing ? '正在签名…' : '立即执行 PAdES 数字签名'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  )
}
