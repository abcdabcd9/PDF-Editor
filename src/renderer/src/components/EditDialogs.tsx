import { useRef, useState } from 'react'
import type { DocumentFont, ElementPayload, ParseTextResult, SystemFont, TextSpan } from '@shared/ipc'
import FontPicker from './FontPicker'
import { ChevronDownIcon } from './Icons'
import { modKeyLabel } from '../platform'

export type EditDialogState =
  | null
  | { kind: 'text'; pageIndex: number; x: number; y: number }
  | { kind: 'note'; pageIndex: number; x: number; y: number }
  | { kind: 'watermark'; offsetX?: number; offsetY?: number }
  | { kind: 'headerFooter' }
  | { kind: 'image'; pageIndex: number }
  | { kind: 'shift'; pageIndex: number; splitY: number }

interface Props {
  state: EditDialogState
  fonts: SystemFont[]
  docFonts: DocumentFont[]
  pageCount: number
  parsed?: ParseTextResult | null
  onCancel(): void
  onSubmit(payload: ElementPayload): void
}

export default function EditDialogs({
  state,
  fonts,
  docFonts,
  pageCount,
  parsed,
  onCancel,
  onSubmit
}: Props) {
  if (!state) return null
  return (
    <div className="modal-backdrop" onMouseDown={onCancel}>
      <div className="modal" onMouseDown={(e) => e.stopPropagation()}>
        {state.kind === 'text' && (
          <AddTextForm
            pageIndex={state.pageIndex}
            x={state.x}
            y={state.y}
            parsed={parsed ?? null}
            fonts={fonts}
            docFonts={docFonts}
            onCancel={onCancel}
            onSubmit={onSubmit}
          />
        )}
        {state.kind === 'note' && (
          <NoteForm
            pageIndex={state.pageIndex}
            x={state.x}
            y={state.y}
            onCancel={onCancel}
            onSubmit={onSubmit}
          />
        )}
        {state.kind === 'watermark' && (
          <WatermarkForm
            fonts={fonts}
            pageCount={pageCount}
            initialOffsetX={state.offsetX}
            initialOffsetY={state.offsetY}
            onCancel={onCancel}
            onSubmit={onSubmit}
          />
        )}
        {state.kind === 'headerFooter' && (
          <HeaderFooterForm
            fonts={fonts}
            pageCount={pageCount}
            onCancel={onCancel}
            onSubmit={onSubmit}
          />
        )}
        {state.kind === 'shift' && (
          <ShiftContentForm
            pageIndex={state.pageIndex}
            initialSplitY={state.splitY}
            parsed={parsed ?? null}
            fonts={fonts}
            docFonts={docFonts}
            onCancel={onCancel}
            onSubmit={onSubmit}
          />
        )}
      </div>
    </div>
  )
}

function Actions({ onCancel }: { onCancel(): void }) {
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

function findNearestSpan(parsed: ParseTextResult | null, x: number, y: number): TextSpan | null {
  if (!parsed || parsed.spans.length === 0) return null
  let best: TextSpan | null = null
  let bestDist = Infinity
  for (const s of parsed.spans) {
    if (!s.text.trim()) continue
    const cx = (s.bbox[0] + s.bbox[2]) / 2
    const cy = (s.bbox[1] + s.bbox[3]) / 2
    // 略微加重垂直距离，优先匹配同一行/上下相邻行文字
    const dx = cx - x
    const dy = (cy - y) * 1.6
    const d = Math.hypot(dx, dy)
    if (d < bestDist) {
      bestDist = d
      best = s
    }
  }
  return bestDist <= 180 ? best : null
}

function AddTextForm({
  pageIndex,
  x,
  y,
  parsed,
  fonts,
  docFonts,
  onCancel,
  onSubmit
}: {
  pageIndex: number
  x: number
  y: number
  parsed: ParseTextResult | null
  fonts: SystemFont[]
  docFonts: DocumentFont[]
  onCancel(): void
  onSubmit(p: ElementPayload): void
}) {
  const nearest = findNearestSpan(parsed, x, y)
  const isNearBold = nearest
    ? Boolean(nearest.flags & 16) || /bold|black|heavy|semibold|demi|\bbd\b/i.test(nearest.font)
    : false
  const nearDocFont = nearest
    ? docFonts.find((df) => df.rawName === nearest.font || df.name === nearest.font)
    : undefined

  const [text, setText] = useState('')
  const [size, setSize] = useState(nearest ? Number(nearest.size.toFixed(1)) : 12)
  const [color, setColor] = useState(nearest?.color || '#1f2328')
  const [bold, setBold] = useState(isNearBold)
  const [width, setWidth] = useState(220)
  const [fontPath, setFontPath] = useState(nearDocFont?.matchedPath || '')
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        if (!text.trim()) return
        onSubmit({
          type: 'text',
          pageIndex,
          x,
          y,
          width,
          height: Math.max(40, size * 3),
          text,
          size,
          color,
          bold,
          fontPath: fontPath || undefined
        })
      }}
    >
      <h3>新增文本框（第 {pageIndex + 1} 页）</h3>
      {nearest && (
        <div className="muted" style={{ fontSize: 11.5, marginBottom: 6 }}>
          已自动识别附近文字样式：{size}pt · {color} · {bold ? '加粗' : '常规'}
          {nearest.font ? ` · ${nearest.font}` : ''}
        </div>
      )}
      <textarea
        rows={3}
        placeholder="输入要插入的文字…"
        value={text}
        onChange={(e) => setText(e.target.value)}
        autoFocus
      />
      <label>
        字号(pt)
        <input type="number" step="any" min={6} max={96} value={size} onChange={(e) => setSize(Number(e.target.value))} />
        颜色
        <input type="color" value={color} onChange={(e) => setColor(e.target.value)} />
        <input type="checkbox" checked={bold} onChange={(e) => setBold(e.target.checked)} />
        加粗/加深
      </label>
      <label>
        宽度(pt)
        <input type="number" min={40} max={800} value={width} onChange={(e) => setWidth(Number(e.target.value))} />
      </label>
      {(fonts.length > 0 || docFonts.length > 0) && (
        <FontPicker
          label="字体"
          value={fontPath}
          fonts={fonts}
          docFonts={docFonts}
          autoHint="自动选择"
          onChange={setFontPath}
        />
      )}
      <Actions onCancel={onCancel} />
    </form>
  )
}

function NoteForm({
  pageIndex,
  x,
  y,
  onCancel,
  onSubmit
}: {
  pageIndex: number
  x: number
  y: number
  onCancel(): void
  onSubmit(p: ElementPayload): void
}) {
  const [title, setTitle] = useState('批注')
  const [content, setContent] = useState('')
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        if (!content.trim()) return
        onSubmit({ type: 'note', pageIndex, x, y, title, content })
      }}
    >
      <h3>添加便签批注（第 {pageIndex + 1} 页）</h3>
      <label>
        标题
        <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} />
      </label>
      <textarea
        rows={3}
        placeholder="输入批注内容…"
        value={content}
        onChange={(e) => setContent(e.target.value)}
        autoFocus
      />
      <Actions onCancel={onCancel} />
    </form>
  )
}

function WatermarkForm({
  fonts,
  pageCount,
  initialOffsetX = 0,
  initialOffsetY = 0,
  onCancel,
  onSubmit
}: {
  fonts: SystemFont[]
  pageCount: number
  initialOffsetX?: number
  initialOffsetY?: number
  onCancel(): void
  onSubmit(p: ElementPayload): void
}) {
  const [text, setText] = useState('内部资料')
  const [size, setSize] = useState(42)
  const [opacity, setOpacity] = useState(0.25)
  const [rotation, setRotation] = useState(45)
  const [color, setColor] = useState('#888888')
  const [offsetX, setOffsetX] = useState(initialOffsetX)
  const [offsetY, setOffsetY] = useState(initialOffsetY)
  const [fontPath, setFontPath] = useState('')
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        if (!text.trim()) return
        onSubmit({
          type: 'watermark',
          pages: 'all',
          text,
          size,
          color,
          opacity,
          rotation,
          offsetX,
          offsetY,
          fontPath: fontPath || undefined
        })
      }}
    >
      <h3>添加水印（全部 {pageCount} 页）</h3>
      <p className="muted">
        提示：PDF 水印写入后为静态页面内容；如需调整位置可先撤销，或直接设置下方中心偏移（pt）。
      </p>
      <label>
        文字
        <input type="text" value={text} onChange={(e) => setText(e.target.value)} autoFocus />
      </label>
      <label>
        字号
        <input type="number" min={10} max={160} value={size} onChange={(e) => setSize(Number(e.target.value))} />
        颜色
        <input type="color" value={color} onChange={(e) => setColor(e.target.value)} />
      </label>
      <label>
        透明度
        <input
          type="number"
          step={0.05}
          min={0.05}
          max={1}
          value={opacity}
          onChange={(e) => setOpacity(Number(e.target.value))}
        />
        旋转角(°)
        <input type="number" min={-180} max={180} value={rotation} onChange={(e) => setRotation(Number(e.target.value))} />
      </label>
      <label>
        水平偏移(pt)
        <input
          type="number"
          step={10}
          value={offsetX}
          onChange={(e) => setOffsetX(Number(e.target.value))}
          style={{ width: 70 }}
        />
        垂直偏移(pt)
        <input
          type="number"
          step={10}
          value={offsetY}
          onChange={(e) => setOffsetY(Number(e.target.value))}
          style={{ width: 70 }}
        />
      </label>
      {fonts.length > 0 && (
        <label>
          字体
          <select value={fontPath} onChange={(e) => setFontPath(e.target.value)}>
            <option value="">自动选择</option>
            {fonts.map((f) => (
              <option key={f.path} value={f.path}>
                {f.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <Actions onCancel={onCancel} />
    </form>
  )
}

function detectSurroundingStyle(
  parsed: ParseTextResult | null,
  splitY: number
): {
  lineHeight: number
  currentGap: number | null
  suggestedSplitY: number
  x: number
  y: number
  size: number
  color: string
  font: string
  detected: boolean
} {
  const spans = parsed?.spans ?? []
  if (spans.length === 0) {
    return {
      lineHeight: 18,
      currentGap: null,
      suggestedSplitY: Math.round(splitY),
      x: 72,
      y: splitY + 14,
      size: 12,
      color: '#1f2328',
      font: '',
      detected: false
    }
  }
  let above: TextSpan | null = null
  let below: TextSpan | null = null
  for (const s of spans) {
    const midY = (s.bbox[1] + s.bbox[3]) / 2
    if (midY <= splitY) {
      if (!above || s.bbox[3] > above.bbox[3]) above = s
    } else {
      if (!below || s.bbox[1] < below.bbox[1]) below = s
    }
  }
  const ref = above ?? below ?? spans[0]
  const size = ref.size || 12

  // 统计当前页所有相邻行的基线间距中位数，作为正文行高（避免把段间距误当成行高）
  const lineYs = [...new Set(spans.map((s) => Math.round(s.origin[1])))].sort((a, b) => a - b)
  const steps: number[] = []
  for (let i = 1; i < lineYs.length; i++) {
    const step = lineYs[i] - lineYs[i - 1]
    if (step >= size * 0.9 && step <= size * 2.5) steps.push(step)
  }
  steps.sort((a, b) => a - b)
  const lineHeight = steps.length > 0 ? steps[Math.floor(steps.length / 2)] : Math.round(size * 1.4)

  const currentGap = above && below ? Math.round(below.origin[1] - above.origin[1]) : null
  const suggestedSplitY =
    above && below ? Number(((above.bbox[3] + below.bbox[1]) / 2).toFixed(1)) : Math.round(splitY)

  const baselineY = above ? above.origin[1] + lineHeight : splitY + size
  const lineSpans = spans.filter((s) => Math.abs(s.origin[1] - ref.origin[1]) < 3)
  const leftX = Math.min(...lineSpans.map((s) => s.bbox[0]))
  return {
    lineHeight: Math.max(8, lineHeight),
    currentGap,
    suggestedSplitY,
    x: Number(leftX.toFixed(1)),
    y: Number(baselineY.toFixed(1)),
    size,
    color: ref.color || '#1f2328',
    font: ref.font || '',
    detected: true
  }
}

/** 统计整页出现最多的正文字号、左边距 X 与颜色 */
function detectBodyDefaults(parsed: ParseTextResult | null): {
  size: number
  x: number
  color: string
  font: string
} | null {
  const spans = parsed?.spans ?? []
  if (spans.length === 0) return null
  const sizeCount = new Map<number, number>()
  const colorCount = new Map<string, number>()
  const fontCount = new Map<string, number>()
  const xCount = new Map<number, number>()
  for (const s of spans) {
    const w = Math.max(1, s.text.length)
    const sz = Math.round(s.size * 10) / 10
    sizeCount.set(sz, (sizeCount.get(sz) ?? 0) + w)
    colorCount.set(s.color, (colorCount.get(s.color) ?? 0) + w)
    fontCount.set(s.font, (fontCount.get(s.font) ?? 0) + w)
  }
  const lineBuckets = new Map<number, number>()
  for (const s of spans) {
    const ly = Math.round(s.origin[1] / 3) * 3
    const prev = lineBuckets.get(ly)
    const x = Math.round(s.bbox[0])
    if (prev === undefined || x < prev) lineBuckets.set(ly, x)
  }
  for (const x of lineBuckets.values()) {
    xCount.set(x, (xCount.get(x) ?? 0) + 1)
  }
  const topKey = <T,>(m: Map<T, number>, fallback: T): T => {
    let best = fallback
    let bestN = -1
    for (const [k, n] of m.entries()) {
      if (n > bestN) {
        best = k
        bestN = n
      }
    }
    return best
  }
  return {
    size: topKey(sizeCount, spans[0].size || 12),
    x: topKey(xCount, Math.round(spans[0].bbox[0])),
    color: topKey(colorCount, '#1f2328'),
    font: topKey(fontCount, '')
  }
}

function ShiftContentForm({
  pageIndex,
  initialSplitY,
  parsed,
  fonts,
  docFonts,
  onCancel,
  onSubmit
}: {
  pageIndex: number
  initialSplitY: number
  parsed: ParseTextResult | null
  fonts: SystemFont[]
  docFonts: DocumentFont[]
  onCancel(): void
  onSubmit(p: ElementPayload): void
}) {
  const [splitY, setSplitY] = useState(Math.round(initialSplitY))
  const auto = detectSurroundingStyle(parsed, splitY)
  const body = detectBodyDefaults(parsed)
  const [deltaY, setDeltaY] = useState(auto.lineHeight)
  const [deltaEdited, setDeltaEdited] = useState(false)
  const [overflowMode, setOverflowMode] = useState<'flow' | 'extend' | 'clip'>('flow')
  const [newText, setNewText] = useState('')
  const [size, setSize] = useState(auto.size)
  const [color, setColor] = useState(auto.color)
  const [bold, setBold] = useState(false)
  const [posX, setPosX] = useState(auto.x)
  const [fontPath, setFontPath] = useState('')
  const [menuOpen, setMenuOpen] = useState(false)
  const textRef = useRef<HTMLTextAreaElement>(null)

  const lineCount = newText.trim() ? newText.split(/\r?\n/).length : 1
  const effectiveDeltaY = deltaEdited ? deltaY : lineCount * auto.lineHeight

  const focusInput = (): void => {
    setMenuOpen(false)
    setTimeout(() => textRef.current?.focus(), 0)
  }

  const applyBody = (): void => {
    if (!body) return
    setSize(body.size)
    setColor(body.color)
    setPosX(body.x)
    setDeltaEdited(false)
    setDeltaY(lineCount * auto.lineHeight)
    focusInput()
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        if (Math.abs(effectiveDeltaY) < 1 && !newText.trim()) return
        onSubmit({
          type: 'shiftContent',
          pageIndex,
          splitY,
          deltaY: effectiveDeltaY,
          extendPage: overflowMode === 'extend',
          overflowMode,
          topMargin: 36,
          bottomMargin: 36,
          insertText: newText.trim()
            ? {
                text: newText,
                x: posX,
                y: splitY,
                size,
                color,
                bold,
                font: auto.font || undefined,
                fontPath: fontPath || undefined
              }
            : undefined
        })
      }}
    >
      <h3>局部内容平移并插行（第 {pageIndex + 1} 页）</h3>
      {auto.detected && (
        <div className="edit-badge direct" style={{ margin: '0 0 6px 0' }}>
          <span>
            已识别：{auto.font || '未知字体'} · {auto.size}pt · 正文行距 {auto.lineHeight}pt
            {auto.currentGap !== null ? `（此处当前间距 ${auto.currentGap}pt）` : ''}
            · 左边距 {auto.x}pt
          </span>
        </div>
      )}
      <p className="muted" style={{ margin: '0 0 6px 0', fontSize: 12 }}>
        跨页自动流式分页属重排版引擎能力（建议 P3 走 LibreOffice 转 Word 重排后再转回 PDF）。此处默认增高页面以避免裁切底部，可随时 {modKeyLabel()}Z 撤销。
      </p>
      <div className="field-row">
        <label>
          分割线 Y(pt)
          <input
            type="number"
            min={1}
            step="any"
            value={splitY}
            onChange={(e) => setSplitY(Number(e.target.value))}
            style={{ width: 68 }}
          />
        </label>
        <label>
          下方平移 ΔY(pt)
          <input
            type="number"
            step={1}
            value={effectiveDeltaY}
            onChange={(e) => {
              setDeltaEdited(true)
              setDeltaY(Number(e.target.value))
            }}
            style={{ width: 68 }}
          />
        </label>
        {deltaEdited && (
          <button
            type="button"
            className="link"
            onClick={() => {
              setDeltaEdited(false)
              setDeltaY(lineCount * auto.lineHeight)
            }}
          >
            恢复自动
          </button>
        )}
      </div>
      <div className="field-label">
        同时在腾出的位置插入新行（可选，留空仅移位；{lineCount} 行自动平移 {lineCount * auto.lineHeight}pt）
      </div>
      <div className="autofit-wrap">
        <textarea
          ref={textRef}
          rows={2}
          placeholder="直接输入新行内容，点右侧箭头可自动适配字号/左X/分割线/平移…"
          value={newText}
          onChange={(e) => setNewText(e.target.value)}
          style={{ flex: 1 }}
          autoFocus
        />
        <button
          type="button"
          className="autofit-btn"
          title="自动适配正文样式与位置"
          onClick={() => setMenuOpen((v) => !v)}
          disabled={!auto.detected}
        >
          <ChevronDownIcon size={14} />
        </button>
        {menuOpen && (
          <div className="autofit-menu">
            <button
              type="button"
              onClick={() => {
                setDeltaEdited(false)
                setDeltaY(lineCount * auto.lineHeight)
                focusInput()
              }}
            >
              适配平移 ΔY（{lineCount} 行 × {auto.lineHeight}pt = {lineCount * auto.lineHeight}pt）
            </button>
            <button
              type="button"
              onClick={() => {
                setSize(auto.size)
                setColor(auto.color)
                setFontPath('')
                focusInput()
              }}
            >
              适配邻近行字号与颜色（{auto.size}pt）
            </button>
            <button
              type="button"
              onClick={() => {
                setPosX(auto.x)
                focusInput()
              }}
            >
              适配邻近行左 X（{auto.x}pt）
            </button>
            {body && (
              <button type="button" onClick={applyBody}>
                参考整页正文众数（{body.size}pt · X={body.x}）
              </button>
            )}
          </div>
        )}
      </div>
      <div className="field-row">
        <label>
          字号
          <input
            type="number"
            step="any"
            min={1}
            max={200}
            value={size}
            onChange={(e) => setSize(Number(e.target.value))}
            style={{ width: 62 }}
          />
        </label>
        <label>
          左 X(pt)
          <input
            type="number"
            step={1}
            value={posX}
            onChange={(e) => setPosX(Number(e.target.value))}
            style={{ width: 62 }}
          />
        </label>
        <label>
          颜色
          <input type="color" value={color} onChange={(e) => setColor(e.target.value)} />
        </label>
        <label className="field-check">
          <input type="checkbox" checked={bold} onChange={(e) => setBold(e.target.checked)} />
          加粗/加深
        </label>
      </div>
      {(fonts.length > 0 || docFonts.length > 0) && (
        <FontPicker
          label={`字体（默认 ${auto.font || '自动匹配'}）`}
          value={fontPath}
          fonts={fonts}
          docFonts={docFonts}
          autoHint={`自动匹配原字体（${auto.font || '默认'}）`}
          onChange={setFontPath}
        />
      )}
      <div className="field-col">
        <span>页底溢出处理方式</span>
        <div className="field-row" style={{ gap: 10 }}>
          <label className="field-check">
            <input
              type="radio"
              checked={overflowMode === 'flow'}
              onChange={() => setOverflowMode('flow')}
            />
            流式顺延到下一页（保持原页高）
          </label>
          <label className="field-check">
            <input
              type="radio"
              checked={overflowMode === 'extend'}
              onChange={() => setOverflowMode('extend')}
            />
            增高当前页
          </label>
          <label className="field-check">
            <input
              type="radio"
              checked={overflowMode === 'clip'}
              onChange={() => setOverflowMode('clip')}
            />
            直接裁切
          </label>
        </div>
      </div>
      <Actions onCancel={onCancel} />
    </form>
  )
}

function HeaderFooterForm({
  fonts,
  pageCount,
  onCancel,
  onSubmit
}: {
  fonts: SystemFont[]
  pageCount: number
  onCancel(): void
  onSubmit(p: ElementPayload): void
}) {
  const [headerCenter, setHeaderCenter] = useState('')
  const [footerCenter, setFooterCenter] = useState('第 {page} / {total} 页')
  const [size, setSize] = useState(10)
  const [margin, setMargin] = useState(24)
  const [color, setColor] = useState('#57606a')
  const [fontPath, setFontPath] = useState('')
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        if (!headerCenter.trim() && !footerCenter.trim()) return
        onSubmit({
          type: 'headerFooter',
          pages: 'all',
          headerCenter,
          footerCenter,
          size,
          color,
          margin,
          fontPath: fontPath || undefined
        })
      }}
    >
      <h3>页眉与页脚（全部 {pageCount} 页）</h3>
      <p className="muted">支持变量 <code>{'{page}'}</code>（当前页）与 <code>{'{total}'}</code>（总页数）</p>
      <label>
        页眉居中
        <input
          type="text"
          placeholder="可选"
          value={headerCenter}
          onChange={(e) => setHeaderCenter(e.target.value)}
        />
      </label>
      <label>
        页脚居中
        <input
          type="text"
          placeholder="例如 第 {page} / {total} 页"
          value={footerCenter}
          onChange={(e) => setFooterCenter(e.target.value)}
        />
      </label>
      <label>
        字号
        <input type="number" min={6} max={36} value={size} onChange={(e) => setSize(Number(e.target.value))} />
        边距(pt)
        <input type="number" min={8} max={100} value={margin} onChange={(e) => setMargin(Number(e.target.value))} />
        <input type="color" value={color} onChange={(e) => setColor(e.target.value)} />
      </label>
      {fonts.length > 0 && (
        <label>
          字体
          <select value={fontPath} onChange={(e) => setFontPath(e.target.value)}>
            <option value="">自动选择</option>
            {fonts.map((f) => (
              <option key={f.path} value={f.path}>
                {f.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <Actions onCancel={onCancel} />
    </form>
  )
}
