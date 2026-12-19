interface Props {
  value: string
  recentColors: string[]
  onChange(color: string): void
}

declare global {
  interface Window {
    EyeDropper?: new () => { open(): Promise<{ sRGBHex: string }> }
  }
}

export default function ColorPicker({ value, recentColors, onChange }: Props) {
  const canDrop = typeof window !== 'undefined' && typeof window.EyeDropper === 'function'

  const pickFromScreen = async (): Promise<void> => {
    if (!window.EyeDropper) return
    try {
      const res = await new window.EyeDropper().open()
      if (res?.sRGBHex) onChange(res.sRGBHex.toLowerCase())
    } catch {
      /* 用户按 Esc 取消吸管 */
    }
  }

  return (
    <div className="color-picker">
      <div className="color-picker-row">
        <input type="color" value={value} onChange={(e) => onChange(e.target.value)} />
        {canDrop && (
          <button
            type="button"
            className="eyedrop-btn"
            onClick={() => void pickFromScreen()}
            title="从页面吸取颜色"
          >
            吸管
          </button>
        )}
      </div>
      <div className="color-swatches">
        {recentColors.map((c) => (
          <button
            key={c}
            type="button"
            className={'color-swatch' + (c.toLowerCase() === value.toLowerCase() ? ' active' : '')}
            style={{ background: c }}
            title={c}
            onClick={() => onChange(c)}
          />
        ))}
      </div>
    </div>
  )
}
