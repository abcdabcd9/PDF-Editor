import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { PDFDocumentProxy } from '../pdf'

interface Props {
  doc: PDFDocumentProxy
  pageIndex: number
  /** 固定缩放比例 */
  scale?: number
  /** 或按目标宽度（CSS px）自适应 */
  fitWidth?: number
  /** 未渲染前占位尺寸 */
  placeholder: { w: number; h: number }
  className?: string
  /** 叠加在页面上的交互层（如编辑模式文字高亮框） */
  overlay?: ReactNode
}

/** 懒渲染单页：进入视口附近才渲染，参数变化时取消旧任务重绘 */
export default function PageCanvas({
  doc,
  pageIndex,
  scale,
  fitWidth,
  placeholder,
  className,
  overlay
}: Props) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [visible, setVisible] = useState(false)
  const [size, setSize] = useState<{ w: number; h: number } | null>(null)

  useEffect(() => {
    const el = wrapRef.current
    if (!el) return
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), {
      rootMargin: '600px 0px'
    })
    io.observe(el)
    return () => io.disconnect()
  }, [])

  useEffect(() => {
    // 文档切换（如撤销/重做）时先清空旧像素，避免离屏页面残留水印或旧内容
    if (!visible) {
      const c = canvasRef.current
      if (c && c.width > 0) {
        c.width = 0
        c.height = 0
      }
      return
    }
    let cancelled = false
    let task: { cancel(): void; promise: Promise<unknown> } | null = null
    ;(async () => {
      const page = await doc.getPage(pageIndex + 1)
      if (cancelled) return
      const base = page.getViewport({ scale: 1 })
      const s = fitWidth ? fitWidth / base.width : (scale ?? 1)
      const viewport = page.getViewport({ scale: s })
      const dpr = window.devicePixelRatio || 1
      // 使用适度超采样（最低 1.5×），避免低缩放下发糊（雾化），同时防止过采样导致缩小时文字过于锐利/锯齿
      const desiredRatio = fitWidth ? Math.max(dpr, 2) : Math.max(dpr, 1.5)
      const maxRatio = 4096 / Math.max(viewport.width, viewport.height, 1)
      const pixelRatio = Math.max(1, Math.min(desiredRatio, 2.5, maxRatio))
      const targetW = Math.floor(viewport.width * pixelRatio)
      const targetH = Math.floor(viewport.height * pixelRatio)
      // 双缓冲离屏渲染：新帧完全绘制完毕后再一次性贴到可见 canvas 上，彻底消除每次编辑/缩放/撤销的闪白
      const offscreen = document.createElement('canvas')
      offscreen.width = targetW
      offscreen.height = targetH
      const offCtx = offscreen.getContext('2d')!
      task = page.render({
        canvas: offscreen,
        canvasContext: offCtx,
        viewport,
        transform: pixelRatio !== 1 ? [pixelRatio, 0, 0, pixelRatio, 0, 0] : undefined
      })
      try {
        await task.promise
      } catch {
        /* 取消渲染会抛 RenderingCancelledException，忽略 */
        return
      }
      if (cancelled) return
      const canvas = canvasRef.current
      if (!canvas) return
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW
        canvas.height = targetH
      }
      canvas.style.width = `${viewport.width}px`
      canvas.style.height = `${viewport.height}px`
      const ctx = canvas.getContext('2d')!
      ctx.clearRect(0, 0, targetW, targetH)
      ctx.drawImage(offscreen, 0, 0)
      setSize({ w: viewport.width, h: viewport.height })
    })()
    return () => {
      cancelled = true
      task?.cancel()
    }
  }, [visible, doc, pageIndex, scale, fitWidth])

  const w = size?.w ?? placeholder.w
  const h = size?.h ?? placeholder.h
  return (
    <div ref={wrapRef} className={className} style={{ width: w, height: h, position: 'relative' }}>
      <canvas ref={canvasRef} />
      {overlay}
    </div>
  )
}
