import type { ParseTextResult, SidecarStatus, TextSpan } from '@shared/ipc'

interface Props {
  sidecar: SidecarStatus | null
  pageIndex: number
  parsed: ParseTextResult | null
  loading: boolean
  error: string | null
  selectedSpans: TextSpan[]
  onReparse(): void
  onRestartSidecar(): void
}

export default function InspectorPanel({
  sidecar,
  pageIndex,
  parsed,
  loading,
  error,
  selectedSpans,
  onReparse,
  onRestartSidecar
}: Props) {
  return (
    <aside className="inspector">
      <div className="inspector-head">
        <strong>文本属性（只读）</strong>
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

      {sidecar?.state !== 'running' && (
        <div className="inspector-warn">
          <div>Sidecar 状态：{sidecar?.state ?? '检测中'}</div>
          {sidecar?.message && <div className="muted">{sidecar.message}</div>}
          <button onClick={onRestartSidecar}>重启引擎</button>
        </div>
      )}

      {error && <div className="inspector-error">{error}</div>}

      <div className="inspector-body">
        {selectedSpans.length === 0 ? (
          <p className="muted">
            在左侧页面上点击或拖拽框选文字区域，可查看其坐标、字体、字号、颜色与旋转角度。
            <br />
            <br />
            当前为 P2.1–P2.2 只读解析阶段，暂不写回 PDF。
          </p>
        ) : selectedSpans.length === 1 ? (
          <SingleSpan span={selectedSpans[0]} />
        ) : (
          <MultiSpan spans={selectedSpans} />
        )}
      </div>
    </aside>
  )
}

function SingleSpan({ span }: { span: TextSpan }) {
  return (
    <dl className="prop-list">
      <dt>文本</dt>
      <dd className="prop-text">{span.text}</dd>
      <dt>字体</dt>
      <dd>{span.font || '—'}</dd>
      <dt>字号</dt>
      <dd>{span.size} pt</dd>
      <dt>颜色</dt>
      <dd className="prop-color">
        <span className="swatch" style={{ background: span.color }} />
        <code>{span.color}</code>
      </dd>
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
      <dt>flags</dt>
      <dd>
        <code>{span.flags}</code>
      </dd>
    </dl>
  )
}

function MultiSpan({ spans }: { spans: TextSpan[] }) {
  return (
    <div>
      <div className="muted" style={{ marginBottom: 8 }}>
        已选中 {spans.length} 个文本片段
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
        {spans.length > 40 && (
          <div className="muted">其余 {spans.length - 40} 项已省略</div>
        )}
      </div>
    </div>
  )
}
