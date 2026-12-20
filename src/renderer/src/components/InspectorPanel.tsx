import { useEffect, useState } from 'react'
import type {
  DocumentFont,
  EditTextRequest,
  ParseTextResult,
  SidecarStatus,
  SystemFont,
  TextSpan
} from '@shared/ipc'
import FontPicker from './FontPicker'
import ColorPicker from './ColorPicker'
import { modKeyLabel } from '../platform'

export interface LastEditInfo {
  strategyUsed: 'strategy_a' | 'strategy_b'
  fallbackUsed: boolean
  fallbackReason: string
  fontUsed: string
}

interface Props {
  sidecar: SidecarStatus | null
  pageIndex: number
  parsed: ParseTextResult | null
  loading: boolean
  editing: boolean
  error: string | null
  selectedSpans: TextSpan[]
  fonts: SystemFont[]
  docFonts: DocumentFont[]
  recentColors: string[]
  lastEdit: LastEditInfo | null
  onReparse(): void
  onRestartSidecar(): void
  onApplyEdit(req: EditTextRequest): void
  onUseColor(color: string): void
  onDistribute(
    spans: TextSpan[],
    targetStep: number | undefined,
    alignMode: 'none' | 'left' | 'center' | 'right',
    distribute: boolean
  ): void
  onNudge(spans: TextSpan[], dx: number, dy: number, eraseOnly?: boolean): void
  highlightFontName?: string | null
  onHighlightFont?(fontName: string | null): void
}

export default function InspectorPanel({
  sidecar,
  pageIndex,
  parsed,
  loading,
  editing,
  error,
  selectedSpans,
  fonts,
  docFonts,
  recentColors,
  lastEdit,
  onReparse,
  onRestartSidecar,
  onApplyEdit,
  onUseColor,
  onDistribute,
  onNudge,
  highlightFontName,
  onHighlightFont
}: Props) {
  return (
    <aside className="inspector">
      <div className="inspector-head">
        <strong>文本属性与原位编辑</strong>
        <button onClick={onReparse} disabled={loading || sidecar?.state !== 'running'}>
          重新解析
        </button>
      </div>

      <div className="inspector-meta">
        <span>第 {pageIndex + 1} 页</span>
        <span>
          {loading
            ? '解析中…'
            : parsed
              ? `共 ${parsed.spans.length} 个文本片段`
              : '未解析'}
        </span>
      </div>

      {lastEdit && (
        <div className={'edit-badge ' + (lastEdit.fallbackUsed ? 'fallback' : 'direct')}>
          <strong>
            {lastEdit.fallbackUsed
              ? '已使用兜底重绘（策略 B）'
              : '原字体直接替换（策略 A）'}
          </strong>
          {lastEdit.fontUsed && <div>字体：{lastEdit.fontUsed}</div>}
          {lastEdit.fallbackReason && <div className="muted">{lastEdit.fallbackReason}</div>}
        </div>
      )}

      {sidecar?.state !== 'running' && (
        <div className="inspector-warn">
          <div>Sidecar 状态：{sidecar?.state ?? '检测中'}</div>
          {sidecar?.message && <div className="muted">{sidecar.message}</div>}
          <button onClick={onRestartSidecar}>重启引擎</button>
        </div>
      )}

      {error && <div className="inspector-error">{error}</div>}

      {highlightFontName && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            padding: '6px 12px',
            margin: '0 10px 6px',
            borderRadius: 8,
            background: 'rgba(168, 85, 247, 0.14)',
            border: '1px solid rgba(147, 51, 234, 0.4)',
            fontSize: 11.5
          }}
        >
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            高亮字体：<strong>{highlightFontName.replace(/^[A-Z]{6}\+/, '')}</strong>
          </span>
          <button
            type="button"
            className="link"
            style={{ padding: 0, fontSize: 11.5, flexShrink: 0 }}
            onClick={() => onHighlightFont?.(null)}
          >
            取消高亮
          </button>
        </div>
      )}

      <div className="inspector-body">
        {selectedSpans.length === 0 ? (
          <p className="muted">
            在左侧页面上点击或拖拽框选文字区域，可查看属性并直接原位修改。
            <br />
            <br />
            修改会压入撤销/重做栈，不会直接覆盖磁盘原文件。
          </p>
        ) : selectedSpans.length === 1 ? (
          <SingleSpanEditor
            key={selectedSpans[0].id}
            pageIndex={pageIndex}
            span={selectedSpans[0]}
            allSpans={parsed?.spans ?? []}
            fonts={fonts}
            docFonts={docFonts}
            recentColors={recentColors}
            disabled={editing || sidecar?.state !== 'running'}
            onApplyEdit={onApplyEdit}
            onUseColor={onUseColor}
            onNudge={onNudge}
            highlightFontName={highlightFontName}
            onHighlightFont={onHighlightFont}
          />
        ) : (
          <MultiSpan
            spans={selectedSpans}
            disabled={editing || sidecar?.state !== 'running'}
            onDistribute={onDistribute}
            onNudge={onNudge}
          />
        )}
      </div>
    </aside>
  )
}

/** 按基线分组为行（误差 3pt 内视为同一行），返回升序行信息 */
function groupLines(spans: TextSpan[]): { y: number; top: number; bottom: number }[] {
  const sorted = [...spans].sort((a, b) => a.origin[1] - b.origin[1])
  const lines: { y: number; top: number; bottom: number }[] = []
  for (const s of sorted) {
    const last = lines[lines.length - 1]
    if (last && Math.abs(s.origin[1] - last.y) < 3) {
      last.top = Math.min(last.top, s.bbox[1])
      last.bottom = Math.max(last.bottom, s.bbox[3])
    } else {
      lines.push({ y: s.origin[1], top: s.bbox[1], bottom: s.bbox[3] })
    }
  }
  return lines
}

function measureLineGaps(
  allSpans: TextSpan[],
  target: TextSpan
): { prevStep: number | null; prevGap: number | null; nextStep: number | null; nextGap: number | null; medianStep: number | null } {
  const lines = groupLines(allSpans)
  const idx = lines.findIndex((l) => Math.abs(l.y - target.origin[1]) < 3)
  const steps: number[] = []
  for (let i = 1; i < lines.length; i++) {
    const st = lines[i].y - lines[i - 1].y
    if (st >= 6 && st <= 60) steps.push(st)
  }
  steps.sort((a, b) => a - b)
  const medianStep = steps.length ? Number(steps[Math.floor(steps.length / 2)].toFixed(2)) : null
  const cur = idx >= 0 ? lines[idx] : null
  const prev = idx > 0 ? lines[idx - 1] : null
  const next = idx >= 0 && idx < lines.length - 1 ? lines[idx + 1] : null
  return {
    prevStep: cur && prev ? Number((cur.y - prev.y).toFixed(2)) : null,
    prevGap: cur && prev ? Number((cur.top - prev.bottom).toFixed(2)) : null,
    nextStep: cur && next ? Number((next.y - cur.y).toFixed(2)) : null,
    nextGap: cur && next ? Number((next.top - cur.bottom).toFixed(2)) : null,
    medianStep
  }
}

function SingleSpanEditor({
  pageIndex,
  span,
  allSpans,
  fonts,
  docFonts,
  recentColors,
  disabled,
  onApplyEdit,
  onUseColor,
  onNudge,
  highlightFontName,
  onHighlightFont
}: {
  pageIndex: number
  span: TextSpan
  allSpans: TextSpan[]
  fonts: SystemFont[]
  docFonts: DocumentFont[]
  recentColors: string[]
  disabled: boolean
  onApplyEdit(req: EditTextRequest): void
  onUseColor(c: string): void
  onNudge(spans: TextSpan[], dx: number, dy: number, eraseOnly?: boolean): void
  highlightFontName?: string | null
  onHighlightFont?(fontName: string | null): void
}) {
  const stripBoldFromFontName = (name: string): string => {
    const base = name.replace(/^[A-Z]{6}\+/, '')
    if (/^hebo$/i.test(base)) return 'Helvetica'
    if (/^hebi$/i.test(base)) return 'Helvetica-Oblique'
    if (/^tibo$/i.test(base)) return 'Times-Roman'
    if (/^tibi$/i.test(base)) return 'Times-Italic'
    if (/^cobo$/i.test(base)) return 'Courier'
    if (/^cobi$/i.test(base)) return 'Courier-Oblique'
    if (/bold/i.test(base) && /mt$/i.test(base)) {
      return base.replace(/[-_, ]?(Bold|SemiBold|DemiBold|ExtraBold|Black|Heavy)/gi, '')
    }
    const stripped = base
      .replace(/[-_, ]?(Bold|SemiBold|DemiBold|ExtraBold|Demi|Black|Heavy|Bd)(?=$|Italic|Oblique)/gi, '')
      .replace(/[-_, ]$/, '')
    return stripped || 'Helvetica'
  }

  const addBoldToFontName = (name: string): string => {
    const base = name.replace(/^[A-Z]{6}\+/, '')
    if (/^helv$/i.test(base) || /^helvetica$/i.test(base)) return 'Helvetica-Bold'
    if (/^tiro$/i.test(base) || /^times-roman$/i.test(base)) return 'Times-Bold'
    if (/^cour$/i.test(base) || /^courier$/i.test(base)) return 'Courier-Bold'
    if (/bold|black|heavy|semibold|demi|hebo|tibo|cobo/i.test(base)) return base
    return `${base}-Bold`
  }

  const isFontBold = (name: string): boolean =>
    /bold|black|heavy|semibold|demi|hebo|tibo|cobo|hebi|tibi|cobi|\bbd\b/i.test(name)

  const initBold = Boolean(span.flags & 16) || isFontBold(span.font)
  const [text, setText] = useState(span.text)
  const [size, setSize] = useState(span.size)
  const [color, setColor] = useState(span.color)
  const [bold, setBold] = useState(initBold)
  const [preferredFontPath, setPreferredFontPath] = useState('')
  const [forceFallback, setForceFallback] = useState(false)
  const lineInfo = measureLineGaps(allSpans, span)

  useEffect(() => {
    setText(span.text)
    setSize(span.size)
    setColor(span.color)
    setBold(Boolean(span.flags & 16) || isFontBold(span.font))
  }, [span.id, span.text, span.size, span.color, span.flags, span.font])

  return (
    <div className="span-editor">
      <form
        onSubmit={(e) => {
          e.preventDefault()
          const targetFont = bold ? addBoldToFontName(span.font) : stripBoldFromFontName(span.font)
          const boldChanged = bold !== initBold
          onApplyEdit({
            pageIndex,
            bbox: span.bbox,
            origin: span.origin,
            originalText: span.text,
            newText: text,
            font: targetFont,
            size,
            color,
            rotation: span.rotation,
            preferredFontPath: preferredFontPath || null,
            forceFallback: forceFallback || (boldChanged && !preferredFontPath)
          })
        }}
      >
        <div className="field-label">新文本（留空可擦除 · {modKeyLabel()}B 加粗）</div>
        <textarea
          className="span-textarea"
          rows={3}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
              e.preventDefault()
              setBold((v) => !v)
            }
          }}
        />
        <div className="span-style-card">
          <div className="span-style-row">
            <span className="span-style-label">字号</span>
            <input
              type="number"
              step="any"
              min={1}
              max={200}
              value={size}
              onChange={(e) => setSize(Number(e.target.value))}
              className="span-size-input"
            />
            <span className="muted" style={{ fontSize: 11 }}>pt</span>
            <button
              type="button"
              className={'flow-toggle' + (bold ? ' active' : '')}
              style={{ marginLeft: 'auto', width: 28, height: 24 }}
              title={`加粗（${modKeyLabel()}B）`}
              onClick={() => setBold((v) => !v)}
            >
              <strong>B</strong>
            </button>
          </div>
          <div className="span-style-row span-color-line">
            <span className="span-style-label">颜色</span>
            <ColorPicker
              value={color}
              recentColors={recentColors}
              onChange={(c) => {
                setColor(c)
                onUseColor(c)
              }}
            />
          </div>
        </div>
        {(fonts.length > 0 || docFonts.length > 0) && (
          <FontPicker
            label={`字体（系统 ${fonts.length} 种）`}
            value={preferredFontPath}
            fonts={fonts}
            docFonts={docFonts}
            highlightFontName={highlightFontName}
            onChange={setPreferredFontPath}
            onHighlightFont={onHighlightFont}
          />
        )}
        <label className="field-check">
          <input
            type="checkbox"
            checked={forceFallback}
            onChange={(e) => setForceFallback(e.target.checked)}
          />
          强制使用系统字体兜底重绘（策略 B）
        </label>
        <div className="field-row">
          <button type="submit" className="primary" style={{ flex: 1 }} disabled={disabled}>
            应用原位修改
          </button>
          <button
            type="button"
            disabled={disabled}
            title="删除选中文本（快捷键 Delete）"
            onClick={() => onNudge([span], 0, 0, true)}
          >
            擦除
          </button>
        </div>
        <div className="muted" style={{ fontSize: 11, lineHeight: 1.5 }}>
          将使用字体：<strong>{preferredFontPath ? (fonts.find((f) => f.path === preferredFontPath)?.name || preferredFontPath.split(/[\\/]/).pop()) : (bold ? addBoldToFontName(span.font) : stripBoldFromFontName(span.font))}</strong>
          <br />
          快捷键：方向键微调 ±1pt（Shift ±5pt），选中后可直接拖拽磁吸移动，Delete 擦除
        </div>
      </form>

      <hr className="sep" />

      <dl className="prop-list">
        <dt>原字体</dt>
        <dd>{span.font || '—'}</dd>
        <dt>旋转</dt>
        <dd>{span.rotation}°</dd>
        <dt>bbox</dt>
        <dd>
          <code>[{span.bbox.join(', ')}]</code>
        </dd>
        <dt>origin</dt>
        <dd>
          <code>[{span.origin.join(', ')}]</code>
        </dd>
        <dt>索引</dt>
        <dd>
          <code>
            B{span.blockIndex} · L{span.lineIndex} · S{span.spanIndex}
          </code>
        </dd>
        <dt>距上行</dt>
        <dd>
          {lineInfo.prevStep !== null
            ? `基线 ${lineInfo.prevStep}pt（空隙 ${lineInfo.prevGap}pt）`
            : '首行'}
        </dd>
        <dt>距下行</dt>
        <dd>
          {lineInfo.nextStep !== null
            ? `基线 ${lineInfo.nextStep}pt（空隙 ${lineInfo.nextGap}pt）`
            : '末行'}
        </dd>
        <dt>中位行距</dt>
        <dd>{lineInfo.medianStep !== null ? `${lineInfo.medianStep}pt` : '—'}</dd>
      </dl>
    </div>
  )
}

function MultiSpan({
  spans,
  disabled,
  onDistribute,
  onNudge
}: {
  spans: TextSpan[]
  disabled: boolean
  onDistribute(
    spans: TextSpan[],
    targetStep: number | undefined,
    alignMode: 'none' | 'left' | 'center' | 'right',
    distribute: boolean
  ): void
  onNudge(spans: TextSpan[], dx: number, dy: number, eraseOnly?: boolean): void
}) {
  const sorted = [...spans].sort((a, b) => a.origin[1] - b.origin[1])
  const selectedLines = groupLines(sorted)
  const pairwiseGaps: string[] = []
  for (let i = 1; i < selectedLines.length; i++) {
    const dy = (selectedLines[i].y - selectedLines[i - 1].y).toFixed(2)
    pairwiseGaps.push(`${i}→${i + 1}: ${dy}pt`)
  }
  const avgStep =
    selectedLines.length >= 2
      ? Number(
          (
            (selectedLines[selectedLines.length - 1].y - selectedLines[0].y) /
            (selectedLines.length - 1)
          ).toFixed(2)
        )
      : 14
  const [step, setStep] = useState(avgStep > 1 ? avgStep : 14)
  const [alignLeft, setAlignLeft] = useState(true)

  useEffect(() => {
    if (avgStep > 1) setStep(avgStep)
  }, [avgStep, spans.length])

  return (
    <div>
      <div className="muted" style={{ marginBottom: 8 }}>
        已选中 {spans.length} 个文本片段
      </div>
      <div className="edit-badge direct" style={{ margin: '0 0 10px 0' }}>
        <strong>一键等距排布 / 统一行距</strong>
        {pairwiseGaps.length > 0 && (
          <div className="muted" style={{ fontSize: 11, lineHeight: 1.5 }}>
            各行基线间距：{pairwiseGaps.join(' · ')}
          </div>
        )}
        <div className="field-row" style={{ marginTop: 4 }}>
          <label>
            统一行距(pt)
            <input
              type="number"
              step="any"
              min={1}
              value={step}
              onChange={(e) => setStep(Number(e.target.value))}
              style={{ width: 64 }}
            />
          </label>
        </div>
        <label className="field-check" style={{ marginTop: 4 }}>
          <input
            type="checkbox"
            checked={alignLeft}
            onChange={(e) => setAlignLeft(e.target.checked)}
          />
          同时左对齐到最左侧 X
        </label>
        <button
          type="button"
          className="primary"
          disabled={disabled}
          style={{ marginTop: 6 }}
          onClick={() => onDistribute(sorted, step, alignLeft ? 'left' : 'none', true)}
        >
          一键统一行距
        </button>
        <div className="field-row" style={{ marginTop: 6, gap: 4 }}>
          <button
            type="button"
            disabled={disabled}
            onClick={() => onDistribute(sorted, undefined, 'left', false)}
          >
            左对齐
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => onDistribute(sorted, undefined, 'center', false)}
          >
            居中
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => onDistribute(sorted, undefined, 'right', false)}
          >
            右对齐
          </button>
          <button
            type="button"
            disabled={disabled}
            title="删除所选文字（快捷键 Delete）"
            onClick={() => onNudge(sorted, 0, 0, true)}
          >
            擦除
          </button>
        </div>
        <div className="muted" style={{ fontSize: 11, marginTop: 4 }}>
          方向键微调 ±1pt（Shift ±5pt），Delete 擦除
        </div>
      </div>
      <div className="prop-text" style={{ marginBottom: 10 }}>
        {spans.map((s) => s.text).join(' ')}
      </div>
      <div className="multi-list">
        {spans.slice(0, 40).map((s) => (
          <div key={s.id} className="multi-item">
            <span className="swatch" style={{ background: s.color }} />
            <span className="multi-text">{s.text}</span>
            <span className="muted">{s.size}pt</span>
          </div>
        ))}
        {spans.length > 40 && <div className="muted">其余 {spans.length - 40} 项已省略</div>}
      </div>
    </div>
  )
}
