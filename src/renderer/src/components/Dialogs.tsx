import { useState } from 'react'
import type { ExportImageFormat, SplitSpec } from '@shared/ipc'
import { parseRanges } from '@shared/ranges'

export type DialogState =
  | null
  | { kind: 'split' }
  | { kind: 'blank' }
  | { kind: 'images' }
  | { kind: 'pages'; title: string }

/** pages: 'selected' 表示使用缩略图中已选页；否则为 0 起始页码数组 */
export type PagesChoice = number[] | 'selected'

export type DialogResult =
  | { kind: 'split'; spec: SplitSpec }
  | { kind: 'blank'; where: 'afterSelection' | 'start' | 'end'; count: number }
  | { kind: 'images'; format: ExportImageFormat; scale: number; pages: PagesChoice }
  | { kind: 'pages'; pages: PagesChoice }

interface Props {
  state: DialogState
  pageCount: number
  selectedCount: number
  onSubmit(r: DialogResult): void
  onCancel(): void
}

export default function Dialogs({ state, pageCount, selectedCount, onSubmit, onCancel }: Props) {
  if (!state) return null
  return (
    <div className="modal-backdrop" onMouseDown={onCancel}>
      <div className="modal" onMouseDown={(e) => e.stopPropagation()}>
        {state.kind === 'split' && <SplitForm pageCount={pageCount} onSubmit={onSubmit} onCancel={onCancel} />}
        {state.kind === 'blank' && (
          <BlankForm selectedCount={selectedCount} onSubmit={onSubmit} onCancel={onCancel} />
        )}
        {state.kind === 'images' && (
          <ImagesForm
            pageCount={pageCount}
            selectedCount={selectedCount}
            onSubmit={onSubmit}
            onCancel={onCancel}
          />
        )}
        {state.kind === 'pages' && (
          <PagesForm
            title={state.title}
            pageCount={pageCount}
            selectedCount={selectedCount}
            onSubmit={onSubmit}
            onCancel={onCancel}
          />
        )}
      </div>
    </div>
  )
}

type FormProps = { onSubmit(r: DialogResult): void; onCancel(): void }

function Buttons({ onCancel }: { onCancel(): void }) {
  return (
    <div className="modal-actions">
      <button type="button" onClick={onCancel}>
        取消
      </button>
      <button type="submit" className="primary">
        确定
      </button>
    </div>
  )
}

function SplitForm({ pageCount, onSubmit, onCancel }: FormProps & { pageCount: number }) {
  const [mode, setMode] = useState<'ranges' | 'every'>('ranges')
  const [ranges, setRanges] = useState('')
  const [n, setN] = useState(1)
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        onSubmit({
          kind: 'split',
          spec: mode === 'ranges' ? { mode, ranges } : { mode, n }
        })
      }}
    >
      <h3>拆分 PDF（共 {pageCount} 页）</h3>
      <label>
        <input type="radio" checked={mode === 'ranges'} onChange={() => setMode('ranges')} />
        按页码范围（每段一个文件）
      </label>
      <input
        type="text"
        placeholder="例如 1-3,5,7-"
        value={ranges}
        disabled={mode !== 'ranges'}
        onChange={(e) => setRanges(e.target.value)}
        autoFocus
      />
      <label>
        <input type="radio" checked={mode === 'every'} onChange={() => setMode('every')} />
        每 N 页一个文件
      </label>
      <input
        type="number"
        min={1}
        max={pageCount}
        value={n}
        disabled={mode !== 'every'}
        onChange={(e) => setN(Number(e.target.value))}
      />
      <Buttons onCancel={onCancel} />
    </form>
  )
}

function BlankForm({ selectedCount, onSubmit, onCancel }: FormProps & { selectedCount: number }) {
  const [where, setWhere] = useState<'afterSelection' | 'start' | 'end'>(
    selectedCount > 0 ? 'afterSelection' : 'end'
  )
  const [count, setCount] = useState(1)
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        onSubmit({ kind: 'blank', where, count })
      }}
    >
      <h3>插入空白页</h3>
      <label>
        位置
        <select value={where} onChange={(e) => setWhere(e.target.value as typeof where)}>
          <option value="afterSelection" disabled={selectedCount === 0}>
            所选最后一页之后
          </option>
          <option value="start">文档开头</option>
          <option value="end">文档末尾</option>
        </select>
      </label>
      <label>
        页数
        <input
          type="number"
          min={1}
          max={100}
          value={count}
          onChange={(e) => setCount(Number(e.target.value))}
        />
      </label>
      <Buttons onCancel={onCancel} />
    </form>
  )
}

type Scope = 'selected' | 'all' | 'range'

/** 页面范围选择：所选页 / 全部 / 自定义页码范围 */
function useScope(pageCount: number, selectedCount: number) {
  const [scope, setScope] = useState<Scope>(selectedCount > 0 ? 'selected' : 'all')
  const [ranges, setRanges] = useState('')
  const [error, setError] = useState<string | null>(null)
  const resolve = (): PagesChoice | null => {
    setError(null)
    if (scope === 'selected') return 'selected'
    if (scope === 'all') return Array.from({ length: pageCount }, (_, i) => i)
    try {
      const set = new Set(parseRanges(ranges, pageCount).flat())
      return [...set].sort((a, b) => a - b)
    } catch (e) {
      setError((e as Error).message)
      return null
    }
  }
  return { scope, setScope, ranges, setRanges, error, resolve }
}

function ScopeFields({
  s,
  pageCount,
  selectedCount
}: {
  s: ReturnType<typeof useScope>
  pageCount: number
  selectedCount: number
}) {
  return (
    <>
      <label>
        <input
          type="radio"
          checked={s.scope === 'selected'}
          disabled={selectedCount === 0}
          onChange={() => s.setScope('selected')}
        />
        缩略图中已选的页（{selectedCount} 页）
      </label>
      <label>
        <input type="radio" checked={s.scope === 'all'} onChange={() => s.setScope('all')} />
        全部页面（{pageCount} 页）
      </label>
      <label>
        <input type="radio" checked={s.scope === 'range'} onChange={() => s.setScope('range')} />
        指定页码
      </label>
      <input
        type="text"
        placeholder={`例如 1-3,5,7-（共 ${pageCount} 页）`}
        value={s.ranges}
        disabled={s.scope !== 'range'}
        onChange={(e) => s.setRanges(e.target.value)}
      />
      {s.error && <p className="form-error">{s.error}</p>}
    </>
  )
}

function PagesForm({
  title,
  pageCount,
  selectedCount,
  onSubmit,
  onCancel
}: FormProps & { title: string; pageCount: number; selectedCount: number }) {
  const s = useScope(pageCount, selectedCount)
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        const pages = s.resolve()
        if (pages) onSubmit({ kind: 'pages', pages })
      }}
    >
      <h3>{title}</h3>
      <ScopeFields s={s} pageCount={pageCount} selectedCount={selectedCount} />
      <Buttons onCancel={onCancel} />
    </form>
  )
}

function ImagesForm({
  pageCount,
  selectedCount,
  onSubmit,
  onCancel
}: FormProps & { pageCount: number; selectedCount: number }) {
  const [format, setFormat] = useState<ExportImageFormat>('png')
  const [scale, setScale] = useState(2)
  const s = useScope(pageCount, selectedCount)
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        const pages = s.resolve()
        if (pages) onSubmit({ kind: 'images', format, scale, pages })
      }}
    >
      <h3>导出为图片</h3>
      <ScopeFields s={s} pageCount={pageCount} selectedCount={selectedCount} />
      <label>
        格式
        <select value={format} onChange={(e) => setFormat(e.target.value as ExportImageFormat)}>
          <option value="png">PNG</option>
          <option value="jpeg">JPG</option>
          <option value="webp">WebP</option>
        </select>
      </label>
      <label>
        清晰度
        <select value={scale} onChange={(e) => setScale(Number(e.target.value))}>
          <option value={1}>1×（72 dpi）</option>
          <option value={2}>2×（144 dpi）</option>
          <option value={3}>3×（216 dpi）</option>
        </select>
      </label>
      <Buttons onCancel={onCancel} />
    </form>
  )
}
