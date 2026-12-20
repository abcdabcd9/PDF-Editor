import { useState } from 'react'
import { modKeyLabel } from '../platform'
import type { PdfMetadata, PreprocessOptions, SecurityOptions } from '@shared/ipc'

export type P3DialogState =
  | null
  | { kind: 'ocr' }
  | { kind: 'preprocess' }
  | { kind: 'security' }
  | { kind: 'compress' }
  | { kind: 'metadata'; meta: PdfMetadata }

interface Props {
  state: P3DialogState
  pageCount: number
  currentPage: number
  onCancel(): void
  onRunOcr(pages: number[] | 'all', dpi: number): void
  onRunPreprocess(opts: PreprocessOptions): void
  onApplySecurity(opts: SecurityOptions): void
  onCompress(level: 'low' | 'medium' | 'high'): void
  onSaveMetadata(meta: Partial<PdfMetadata>): void
}

export default function P3Dialogs({
  state,
  pageCount,
  currentPage,
  onCancel,
  onRunOcr,
  onRunPreprocess,
  onApplySecurity,
  onCompress,
  onSaveMetadata
}: Props) {
  if (!state) return null
  return (
    <div className="modal-backdrop" onMouseDown={onCancel}>
      <div className="modal" onMouseDown={(e) => e.stopPropagation()}>
        {state.kind === 'ocr' && (
          <OcrForm pageCount={pageCount} currentPage={currentPage} onCancel={onCancel} onSubmit={onRunOcr} />
        )}
        {state.kind === 'preprocess' && (
          <PreprocessForm
            pageCount={pageCount}
            currentPage={currentPage}
            onCancel={onCancel}
            onSubmit={onRunPreprocess}
          />
        )}
        {state.kind === 'security' && (
          <SecurityForm onCancel={onCancel} onSubmit={onApplySecurity} />
        )}
        {state.kind === 'compress' && (
          <CompressForm onCancel={onCancel} onSubmit={onCompress} />
        )}
        {state.kind === 'metadata' && (
          <MetadataForm initial={state.meta} onCancel={onCancel} onSubmit={onSaveMetadata} />
        )}
      </div>
    </div>
  )
}

function Actions({ onCancel, submitText = '确定' }: { onCancel(): void; submitText?: string }) {
  return (
    <div className="modal-actions">
      <button type="button" onClick={onCancel}>
        取消
      </button>
      <button type="submit" className="primary">
        {submitText}
      </button>
    </div>
  )
}

function OcrForm({
  pageCount,
  currentPage,
  onCancel,
  onSubmit
}: {
  pageCount: number
  currentPage: number
  onCancel(): void
  onSubmit(pages: number[] | 'all', dpi: number): void
}) {
  const [scope, setScope] = useState<'current' | 'all'>('current')
  const [dpi, setDpi] = useState(180)
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        onSubmit(scope === 'all' ? 'all' : [currentPage], dpi)
      }}
    >
      <h3>本地 OCR 文字识别（RapidOCR · 离线零成本）</h3>
      <p className="muted" style={{ margin: 0, fontSize: 12 }}>
        识别扫描件文字并叠加不可见可检索/可编辑文本层，识别后可直接用 {modKeyLabel()}F 搜索或切到编辑模式改字。
      </p>
      <label>
        <input type="radio" checked={scope === 'current'} onChange={() => setScope('current')} />
        仅当前页（第 {currentPage + 1} 页）
      </label>
      <label>
        <input type="radio" checked={scope === 'all'} onChange={() => setScope('all')} />
        全部页面（共 {pageCount} 页）
      </label>
      <label>
        渲染清晰度
        <select value={dpi} onChange={(e) => setDpi(Number(e.target.value))}>
          <option value={140}>140 DPI（较快）</option>
          <option value={180}>180 DPI（推荐）</option>
          <option value={240}>240 DPI（更准，较慢）</option>
        </select>
      </label>
      <Actions onCancel={onCancel} submitText="开始识别" />
    </form>
  )
}

function PreprocessForm({
  pageCount,
  currentPage,
  onCancel,
  onSubmit
}: {
  pageCount: number
  currentPage: number
  onCancel(): void
  onSubmit(opts: PreprocessOptions): void
}) {
  const [scope, setScope] = useState<'current' | 'all'>('current')
  const [deskew, setDeskew] = useState(true)
  const [removeShadow, setRemoveShadow] = useState(true)
  const [removeWatermark, setRemoveWatermark] = useState(false)
  const [threshold, setThreshold] = useState(205)
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        onSubmit({
          pages: scope === 'all' ? 'all' : [currentPage],
          deskew,
          removeShadow,
          removeWatermark,
          watermarkThreshold: threshold
        })
      }}
    >
      <h3>扫描件图像预处理</h3>
      <label>
        <input type="radio" checked={scope === 'current'} onChange={() => setScope('current')} />
        仅当前页（第 {currentPage + 1} 页）
      </label>
      <label>
        <input type="radio" checked={scope === 'all'} onChange={() => setScope('all')} />
        全部页面（共 {pageCount} 页）
      </label>
      <label className="field-check">
        <input type="checkbox" checked={deskew} onChange={(e) => setDeskew(e.target.checked)} />
        自动纠偏（检测并校正倾斜扫描件）
      </label>
      <label className="field-check">
        <input
          type="checkbox"
          checked={removeShadow}
          onChange={(e) => setRemoveShadow(e.target.checked)}
        />
        去阴影 / 光照均衡
      </label>
      <label className="field-check">
        <input
          type="checkbox"
          checked={removeWatermark}
          onChange={(e) => setRemoveWatermark(e.target.checked)}
        />
        去浅色水印（阈值 {threshold}）
      </label>
      {removeWatermark && (
        <label>
          水印清理阈值
          <input
            type="range"
            min={160}
            max={240}
            value={threshold}
            onChange={(e) => setThreshold(Number(e.target.value))}
          />
          <span className="muted">{threshold}</span>
        </label>
      )}
      <Actions onCancel={onCancel} submitText="开始处理" />
    </form>
  )
}

function SecurityForm({
  onCancel,
  onSubmit
}: {
  onCancel(): void
  onSubmit(opts: SecurityOptions): void
}) {
  const [mode, setMode] = useState<'encrypt' | 'decrypt'>('encrypt')
  const [userPassword, setUserPassword] = useState('')
  const [ownerPassword, setOwnerPassword] = useState('')
  const [password, setPassword] = useState('')
  const [allowPrint, setAllowPrint] = useState(true)
  const [allowCopy, setAllowCopy] = useState(false)
  const [allowModify, setAllowModify] = useState(false)
  const [allowAnnotate, setAllowAnnotate] = useState(true)
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        if (mode === 'decrypt') {
          onSubmit({ mode: 'decrypt', password })
        } else {
          onSubmit({
            mode: 'encrypt',
            userPassword,
            ownerPassword: ownerPassword || userPassword,
            allowPrint,
            allowCopy,
            allowModify,
            allowAnnotate
          })
        }
      }}
    >
      <h3>PDF 加密 / 解密与权限（AES-256）</h3>
      <div className="field-row">
        <label>
          <input type="radio" checked={mode === 'encrypt'} onChange={() => setMode('encrypt')} />
          加密并设置权限
        </label>
        <label>
          <input type="radio" checked={mode === 'decrypt'} onChange={() => setMode('decrypt')} />
          移除密码（解密）
        </label>
      </div>
      {mode === 'encrypt' ? (
        <>
          <label>
            打开密码
            <input
              type="text"
              placeholder="可选（设置后打开需密码）"
              value={userPassword}
              onChange={(e) => setUserPassword(e.target.value)}
            />
          </label>
          <label>
            权限密码
            <input
              type="text"
              placeholder="可选（默认同打开密码）"
              value={ownerPassword}
              onChange={(e) => setOwnerPassword(e.target.value)}
            />
          </label>
          <div className="field-row">
            <label className="field-check">
              <input type="checkbox" checked={allowPrint} onChange={(e) => setAllowPrint(e.target.checked)} />
              允许打印
            </label>
            <label className="field-check">
              <input type="checkbox" checked={allowCopy} onChange={(e) => setAllowCopy(e.target.checked)} />
              允许复制
            </label>
            <label className="field-check">
              <input type="checkbox" checked={allowModify} onChange={(e) => setAllowModify(e.target.checked)} />
              允许修改
            </label>
            <label className="field-check">
              <input
                type="checkbox"
                checked={allowAnnotate}
                onChange={(e) => setAllowAnnotate(e.target.checked)}
              />
              允许批注
            </label>
          </div>
          <p className="muted" style={{ margin: 0, fontSize: 11 }}>
            加密后将直接弹出“另存为副本”保存加密版本，不会直接覆写原文件。
          </p>
        </>
      ) : (
        <label>
          原文档密码
          <input
            type="text"
            placeholder="输入打开或权限密码"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoFocus
          />
        </label>
      )}
      <Actions onCancel={onCancel} submitText={mode === 'encrypt' ? '加密并导出…' : '解密'} />
    </form>
  )
}

function CompressForm({
  onCancel,
  onSubmit
}: {
  onCancel(): void
  onSubmit(level: 'low' | 'medium' | 'high'): void
}) {
  const [level, setLevel] = useState<'low' | 'medium' | 'high'>('medium')
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        onSubmit(level)
      }}
    >
      <h3>PDF 体积压缩</h3>
      <p className="muted" style={{ margin: 0, fontSize: 12 }}>
        对大图重采样并清理无用对象/流（可撤销）。
      </p>
      <label>
        <input type="radio" checked={level === 'high'} onChange={() => setLevel('high')} />
        轻度压缩（画质优先，2000px / Q86）
      </label>
      <label>
        <input type="radio" checked={level === 'medium'} onChange={() => setLevel('medium')} />
        均衡压缩（推荐，1400px / Q74）
      </label>
      <label>
        <input type="radio" checked={level === 'low'} onChange={() => setLevel('low')} />
        强力压缩（体积最小，900px / Q58）
      </label>
      <Actions onCancel={onCancel} submitText="开始压缩" />
    </form>
  )
}

function MetadataForm({
  initial,
  onCancel,
  onSubmit
}: {
  initial: PdfMetadata
  onCancel(): void
  onSubmit(meta: Partial<PdfMetadata>): void
}) {
  const [title, setTitle] = useState(initial.title)
  const [author, setAuthor] = useState(initial.author)
  const [subject, setSubject] = useState(initial.subject)
  const [keywords, setKeywords] = useState(initial.keywords)
  const [clearXmp, setClearXmp] = useState(false)
  const [clearAnnots, setClearAnnots] = useState(false)
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        onSubmit({ title, author, subject, keywords, clearXmp, clearAnnots })
      }}
    >
      <h3>元数据与隐藏信息</h3>
      <label>
        标题
        <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} style={{ flex: 1 }} />
      </label>
      <label>
        作者
        <input type="text" value={author} onChange={(e) => setAuthor(e.target.value)} style={{ flex: 1 }} />
      </label>
      <label>
        主题
        <input type="text" value={subject} onChange={(e) => setSubject(e.target.value)} style={{ flex: 1 }} />
      </label>
      <label>
        关键词
        <input
          type="text"
          value={keywords}
          onChange={(e) => setKeywords(e.target.value)}
          style={{ flex: 1 }}
        />
      </label>
      <label className="field-check">
        <input type="checkbox" checked={clearXmp} onChange={(e) => setClearXmp(e.target.checked)} />
        同时清除 XMP XML 隐藏元数据（{initial.hasXmp ? '检测到 XMP' : '无'}）
      </label>
      <label className="field-check">
        <input
          type="checkbox"
          checked={clearAnnots}
          onChange={(e) => setClearAnnots(e.target.checked)}
        />
        同时清除全部批注/隐藏注释
      </label>
      <div className="modal-actions">
        <button
          type="button"
          onClick={() => onSubmit({ clearAll: true, clearXmp: true, clearAnnots })}
        >
          一键清空元数据
        </button>
        <button type="button" onClick={onCancel}>
          取消
        </button>
        <button type="submit" className="primary">
          保存修改
        </button>
      </div>
    </form>
  )
}
