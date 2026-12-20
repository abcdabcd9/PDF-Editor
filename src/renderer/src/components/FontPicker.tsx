import { useMemo, useRef, useState } from 'react'
import type { DocumentFont, SystemFont } from '@shared/ipc'

interface Props {
  label: string
  value: string
  fonts: SystemFont[]
  docFonts: DocumentFont[]
  autoHint?: string
  highlightFontName?: string | null
  onChange(path: string): void
  onHighlightFont?(fontName: string | null): void
}

export default function FontPicker({
  label,
  value,
  fonts,
  docFonts,
  autoHint,
  highlightFontName,
  onChange,
  onHighlightFont
}: Props) {
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [localActiveRawName, setLocalActiveRawName] = useState<string>('')
  const activeRawName = highlightFontName !== undefined ? highlightFontName || '' : localActiveRawName
  const wrapRef = useRef<HTMLDivElement>(null)

  const selectedName = useMemo(() => {
    if (!value) return autoHint || '自动匹配原字体'
    return fonts.find((f) => f.path === value)?.name || value.split(/[\\/]/).pop() || value
  }, [value, fonts, autoHint])

  const q = query.trim().toLowerCase()

  const usableDocFonts = useMemo(
    () => docFonts.filter((f) => f.matchedPath),
    [docFonts]
  )

  const matchedFonts = useMemo(() => {
    if (!q) return fonts
    return fonts.filter((f) => {
      const fname = f.path.split(/[\\/]/).pop()?.toLowerCase() || ''
      return f.name.toLowerCase().includes(q) || fname.includes(q)
    })
  }, [fonts, q])

  const pick = (path: string, rawName = ''): void => {
    setLocalActiveRawName(rawName)
    onChange(path)
    onHighlightFont?.(rawName || null)
    setQuery('')
    setOpen(false)
  }

  const toggleDocFont = (matchedPath: string, rawName: string): void => {
    if (activeRawName === rawName) {
      pick('', '')
    } else {
      pick(matchedPath, rawName)
    }
  }

  return (
    <div className="field-col font-picker" ref={wrapRef}>
      <div className="font-picker-head">
        <span>{label}</span>
        <span className="font-current" title={selectedName}>
          当前：{selectedName}
        </span>
      </div>

      {usableDocFonts.length > 0 && (
        <div className="doc-font-group">
          <div className="doc-font-label" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span>本文件使用（再次点击可取消高亮）</span>
            {activeRawName && (
              <button
                type="button"
                className="link"
                style={{ fontSize: 11, padding: 0 }}
                onClick={() => pick('', '')}
              >
                取消高亮
              </button>
            )}
          </div>
          <div className="doc-font-chips">
          <button
            type="button"
            className={'font-chip' + (!value && !activeRawName ? ' active' : '')}
            onClick={() => pick('', '')}
            title="自动匹配原字体并取消高亮"
          >
            自动
          </button>
          {usableDocFonts.map((f) => (
            <button
              key={f.rawName}
              type="button"
              className={
                'font-chip' +
                (activeRawName
                  ? activeRawName === f.rawName
                    ? ' active'
                    : ''
                  : value && value === f.matchedPath && usableDocFonts.filter((x) => x.matchedPath === f.matchedPath).length === 1
                    ? ' active'
                    : '')
              }
              onClick={() => toggleDocFont(f.matchedPath, f.rawName)}
              title={`点击高亮 / 再次点击取消高亮 · 原字体 ${f.name}（${f.pageCount} 页${f.subset ? '·子集' : ''}）→ ${f.matchedName}`}
            >
              {f.name}
              <span className="chip-meta">({f.pageCount}页)</span>
            </button>
          ))}
          </div>
        </div>
      )}

      <div className="font-combo">
        <input
          type="text"
          className="font-combo-input"
          placeholder={`输入字母搜索全部 ${fonts.length} 种字体…`}
          value={query}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 160)}
          onChange={(e) => {
            setQuery(e.target.value)
            setOpen(true)
          }}
        />
        {value && (
          <button
            type="button"
            className="font-clear"
            title="恢复自动匹配"
            onMouseDown={(e) => {
              e.preventDefault()
              pick('')
            }}
          >
            ×
          </button>
        )}
        {open && (
          <div className="font-suggest">
            <button
              type="button"
              className={'font-suggest-item' + (!value ? ' active' : '')}
              onMouseDown={(e) => {
                e.preventDefault()
                pick('')
              }}
            >
              {autoHint || '自动匹配原字体（找不到时自动兜底）'}
            </button>
            {matchedFonts.length === 0 ? (
              <div className="muted" style={{ padding: '6px 8px', fontSize: 12 }}>
                未找到包含“{query}”的字体
              </div>
            ) : (
              matchedFonts.slice(0, 250).map((f) => (
                <button
                  key={f.path}
                  type="button"
                  className={'font-suggest-item' + (value === f.path ? ' active' : '')}
                  onMouseDown={(e) => {
                    e.preventDefault()
                    pick(f.path)
                  }}
                >
                  <span>{f.name}</span>
                  <span className="muted" style={{ fontSize: 10 }}>
                    {f.family === 'cjk' ? '中文' : f.family === 'mono' ? '等宽' : '西文'}
                  </span>
                </button>
              ))
            )}
            {matchedFonts.length > 250 && (
              <div className="muted" style={{ padding: '4px 8px', fontSize: 11 }}>
                共 {matchedFonts.length} 种，已显示前 250 条，请输入字母快速筛选
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
