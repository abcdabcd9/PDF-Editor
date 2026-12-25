import * as pdfjs from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { useEffect, useState } from 'react'
import type { PDFDocumentProxy } from 'pdfjs-dist'

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl

export { TextLayer } from 'pdfjs-dist'
export type { PDFDocumentProxy }

/** 加载 PDF 字节为 pdf.js 文档；bytes 变化时自动销毁旧文档 */
export function usePdfDoc(bytes: Uint8Array | null): {
  doc: PDFDocumentProxy | null
  error: string | null
} {
  const [state, setState] = useState<{ doc: PDFDocumentProxy | null; error: string | null }>({
    doc: null,
    error: null
  })

  useEffect(() => {
    if (!bytes) {
      setState({ doc: null, error: null })
      return
    }
    let cancelled = false
    // pdf.js 会转移（detach）传入的 buffer，必须传副本
    const task = pdfjs.getDocument({ data: bytes.slice() })
    task.promise.then(
      (doc) => {
        if (!cancelled) setState({ doc, error: null })
      },
      (err) => {
        if (!cancelled) setState({ doc: null, error: String(err?.message ?? err) })
      }
    )
    return () => {
      cancelled = true
      void task.destroy()
    }
  }, [bytes])

  return state
}

export async function renderPageToBlob(
  doc: PDFDocumentProxy,
  pageIndex: number,
  scale: number,
  mime: 'image/png' | 'image/jpeg' | 'image/webp'
): Promise<Uint8Array> {
  const page = await doc.getPage(pageIndex + 1)
  const viewport = page.getViewport({ scale })
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(viewport.width)
  canvas.height = Math.ceil(viewport.height)
  const ctx = canvas.getContext('2d')!
  if (mime === 'image/jpeg') {
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
  }
  await page.render({ canvas, canvasContext: ctx, viewport }).promise
  const blob = await new Promise<Blob>((res, rej) =>
    canvas.toBlob((b) => (b ? res(b) : rej(new Error('图片编码失败'))), mime, 0.92)
  )
  page.cleanup()
  return new Uint8Array(await blob.arrayBuffer())
}

/** 把任意图片字节转成 PNG（用于 webp → pdf-lib 可嵌入的格式） */
export async function toPngBytes(bytes: Uint8Array, mime: string): Promise<Uint8Array> {
  const bmp = await createImageBitmap(new Blob([bytes.slice()], { type: mime }))
  const canvas = document.createElement('canvas')
  canvas.width = bmp.width
  canvas.height = bmp.height
  canvas.getContext('2d')!.drawImage(bmp, 0, 0)
  bmp.close()
  const blob = await new Promise<Blob>((res, rej) =>
    canvas.toBlob((b) => (b ? res(b) : rej(new Error('图片转换失败'))), 'image/png')
  )
  return new Uint8Array(await blob.arrayBuffer())
}
