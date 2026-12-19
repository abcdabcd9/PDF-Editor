import { useEffect, useState } from 'react'
import { WORK_MODES, type SidecarStatus, type WorkMode } from '@shared/ipc'

const MODE_HINTS: Record<WorkMode, string> = {
  编辑: '原位文本/图像编辑（P2 实现）',
  页面: '合并、拆分、删页、旋转、重排（P1 实现）',
  转换: 'Office/HTML/Markdown ⇄ PDF（P3 实现）',
  OCR与脱敏: '本地 OCR、涂黑脱敏（P3 实现）',
  安全与导出: '加密、权限、压缩与导出（P4 实现）'
}

export default function App() {
  const [mode, setMode] = useState<WorkMode>('编辑')
  const [sidecar, setSidecar] = useState<SidecarStatus | null>(null)

  useEffect(() => {
    window.api.getSidecarStatus().then(setSidecar)
  }, [])

  return (
    <div className="app">
      <header className="tabs" role="tablist">
        {WORK_MODES.map((m) => (
          <button
            key={m}
            role="tab"
            aria-selected={m === mode}
            className={m === mode ? 'tab active' : 'tab'}
            onClick={() => setMode(m)}
          >
            {m}
          </button>
        ))}
      </header>
      <main className="panel">
        <h2>{mode}</h2>
        <p>{MODE_HINTS[mode]}</p>
        <p className="muted">占位页面 · 尚未实现业务逻辑</p>
      </main>
      <footer className="status">Sidecar：{sidecar ? sidecar.state : '检测中…'}</footer>
    </div>
  )
}
