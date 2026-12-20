import { useEffect, useState } from 'react'

type BackstageSection = 'info' | 'open' | 'print'

interface Props {
  fileName: string
  filePath?: string | null
  pageCount: number
  fileSizeBytes: number
  dirty: boolean
  recent: string[]
  onClose: () => void
  onOpenDialog: () => void
  onOpenRecent: (path: string) => void
  onSave: () => void
  onSaveCopy: () => void
  onOverwrite: () => void
  onPrint: () => void
  onCompress: () => void
  onSecurity: () => void
  onMetadata: () => void
  onCertSign: () => void
  onGoHome: () => void
}

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / 1024 / 1024).toFixed(2)} MB`
}

export default function FileBackstage({
  fileName,
  filePath,
  pageCount,
  fileSizeBytes,
  dirty,
  recent,
  onClose,
  onOpenDialog,
  onOpenRecent,
  onSave,
  onSaveCopy,
  onOverwrite,
  onPrint,
  onCompress,
  onSecurity,
  onMetadata,
  onCertSign,
  onGoHome
}: Props) {
  const [section, setSection] = useState<BackstageSection>('info')

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div className="backstage-overlay" role="dialog" aria-label="文件">
      <aside className="backstage-rail">
        <button type="button" className="backstage-back" onClick={onClose}>
          ← 返回文档
        </button>

        <div className="backstage-nav-group">
          <button
            type="button"
            className={'backstage-nav-item' + (section === 'info' ? ' active' : '')}
            onClick={() => setSection('info')}
          >
            信息
          </button>
          <button
            type="button"
            className={'backstage-nav-item' + (section === 'open' ? ' active' : '')}
            onClick={() => setSection('open')}
          >
            打开
          </button>
          <button
            type="button"
            className="backstage-nav-item"
            onClick={() => {
              onSave()
              onClose()
            }}
          >
            保存 {dirty ? '●' : ''}
          </button>
          <button
            type="button"
            className="backstage-nav-item"
            onClick={() => {
              onSaveCopy()
              onClose()
            }}
          >
            另存为副本
          </button>
          <button
            type="button"
            className="backstage-nav-item"
            disabled={!filePath}
            onClick={() => {
              onOverwrite()
              onClose()
            }}
          >
            覆盖原文件…
          </button>
          <button
            type="button"
            className={'backstage-nav-item' + (section === 'print' ? ' active' : '')}
            onClick={() => setSection('print')}
          >
            打印
          </button>
        </div>

        <div className="backstage-sep" />

        <div className="backstage-nav-group">
          <button
            type="button"
            className="backstage-nav-item"
            onClick={() => {
              onClose()
              onGoHome()
            }}
          >
            返回工具首页
          </button>
        </div>
      </aside>

      <main className="backstage-main">
        {section === 'info' && (
          <div className="backstage-pane">
            <h2>{fileName || '未命名文档'}</h2>
            <p className="muted" style={{ margin: '2px 0 20px', fontSize: 13 }}>
              {filePath || '尚未保存到磁盘'}
            </p>

            <div className="backstage-stats">
              <div className="backstage-stat-card">
                <span className="muted">页数</span>
                <strong>{pageCount} 页</strong>
              </div>
              <div className="backstage-stat-card">
                <span className="muted">文件大小</span>
                <strong>{formatBytes(fileSizeBytes)}</strong>
              </div>
              <div className="backstage-stat-card">
                <span className="muted">保存状态</span>
                <strong>{dirty ? '有未保存更改' : '已同步'}</strong>
              </div>
            </div>

            <div className="backstage-actions-grid">
              <button
                type="button"
                className="backstage-action-card"
                onClick={() => {
                  onClose()
                  onCompress()
                }}
              >
                <strong>体积压缩</strong>
                <span>优化图片与对象，显著减小 PDF 体积</span>
              </button>
              <button
                type="button"
                className="backstage-action-card"
                onClick={() => {
                  onClose()
                  onSecurity()
                }}
              >
                <strong>保护与权限</strong>
                <span>加密、解密或设置打印/复制权限</span>
              </button>
              <button
                type="button"
                className="backstage-action-card"
                onClick={() => {
                  onClose()
                  onMetadata()
                }}
              >
                <strong>元数据与隐藏信息</strong>
                <span>查看、修改或一键清理作者/属性</span>
              </button>
              <button
                type="button"
                className="backstage-action-card"
                onClick={() => {
                  onClose()
                  onCertSign()
                }}
              >
                <strong>电子证书签名</strong>
                <span>读取本机 FNMT / ACCV / DNIe 证书并插入签章</span>
              </button>
            </div>
          </div>
        )}

        {section === 'open' && (
          <div className="backstage-pane">
            <h2>打开 PDF 文档</h2>
            <button
              type="button"
              className="primary"
              style={{ marginBottom: 20, padding: '9px 18px', fontSize: 13.5 }}
              onClick={() => {
                onClose()
                onOpenDialog()
              }}
            >
              浏览本地文件…
            </button>
            <h3 style={{ fontSize: 14, margin: '0 0 10px' }}>最近打开</h3>
            {recent.length === 0 ? (
              <div className="muted" style={{ fontSize: 13 }}>暂无最近打开记录</div>
            ) : (
              <div className="backstage-recent-list">
                {recent.map((p) => (
                  <button
                    key={p}
                    type="button"
                    className="backstage-recent-item"
                    onClick={() => {
                      onClose()
                      onOpenRecent(p)
                    }}
                  >
                    <strong>{p.split(/[\\/]/).pop()}</strong>
                    <span>{p}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {section === 'print' && (
          <div className="backstage-pane">
            <h2>打印</h2>
            <p className="muted" style={{ margin: '2px 0 18px', fontSize: 13 }}>
              将通过系统打印预览打开「{fileName}」（共 {pageCount} 页），可选择打印机、纸张方向、份数与双面打印。
            </p>
            <button
              type="button"
              className="primary"
              style={{ padding: '10px 24px', fontSize: 14 }}
              onClick={() => {
                onPrint()
                onClose()
              }}
            >
              打开系统打印对话框（Ctrl+P）
            </button>
          </div>
        )}
      </main>
    </div>
  )
}
