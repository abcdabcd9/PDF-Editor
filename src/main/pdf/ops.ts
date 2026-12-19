import { PDFDocument, degrees } from 'pdf-lib'
import type { ImageInput, PageOp } from '../../shared/ipc'
import { chunkEvery, parseRanges } from '../../shared/ranges'

async function load(bytes: Uint8Array): Promise<PDFDocument> {
  try {
    return await PDFDocument.load(bytes)
  } catch (e) {
    const msg = (e as Error).message || ''
    if (/encrypted/i.test(msg)) {
      throw new Error('该 PDF 已加密，当前版本暂不支持处理（加密/解密将在 P3 提供）')
    }
    throw new Error(`无法解析 PDF：${msg}`)
  }
}

function checkPages(pages: number[], count: number): number[] {
  const uniq = [...new Set(pages)].sort((a, b) => a - b)
  if (uniq.length === 0) throw new Error('未选择页面')
  for (const p of uniq) {
    if (!Number.isInteger(p) || p < 0 || p >= count) throw new Error(`页码越界：${p + 1}`)
  }
  return uniq
}

async function copyTo(src: PDFDocument, pages: number[]): Promise<PDFDocument> {
  const out = await PDFDocument.create()
  const copied = await out.copyPages(src, pages)
  copied.forEach((p) => out.addPage(p))
  return out
}

export async function applyOp(bytes: Uint8Array, op: PageOp): Promise<Uint8Array> {
  const doc = await load(bytes)
  const count = doc.getPageCount()

  switch (op.type) {
    case 'delete': {
      const pages = checkPages(op.pages, count)
      if (pages.length >= count) throw new Error('不能删除全部页面')
      for (const p of [...pages].reverse()) doc.removePage(p)
      return doc.save()
    }
    case 'rotate': {
      const pages = checkPages(op.pages, count)
      for (const p of pages) {
        const page = doc.getPage(p)
        const next = (((page.getRotation().angle + op.angle) % 360) + 360) % 360
        page.setRotation(degrees(next))
      }
      return doc.save()
    }
    case 'reorder': {
      const order = op.order
      const valid =
        order.length === count && new Set(order).size === count && order.every((i) => i >= 0 && i < count)
      if (!valid) throw new Error('页面顺序无效')
      const pages = doc.getPages()
      for (let i = count - 1; i >= 0; i--) doc.removePage(i)
      for (const i of order) doc.addPage(pages[i])
      return doc.save()
    }
    case 'extract': {
      const pages = checkPages(op.pages, count)
      return (await copyTo(doc, pages)).save()
    }
    case 'insertBlank': {
      if (!Number.isInteger(op.afterIndex) || op.afterIndex < -1 || op.afterIndex >= count) {
        throw new Error('插入位置无效')
      }
      if (!Number.isInteger(op.count) || op.count < 1 || op.count > 100) {
        throw new Error('插入页数需为 1–100')
      }
      const ref = doc.getPage(Math.max(op.afterIndex, 0))
      const { width, height } = ref.getSize()
      for (let i = 0; i < op.count; i++) doc.insertPage(op.afterIndex + 1 + i, [width, height])
      return doc.save()
    }
    case 'merge': {
      if (op.others.length === 0) throw new Error('未选择要合并的文件')
      for (const other of op.others) {
        const src = await load(other)
        const copied = await doc.copyPages(src, src.getPageIndices())
        copied.forEach((p) => doc.addPage(p))
      }
      return doc.save()
    }
  }
}

/** 返回每个分组对应的 PDF 字节 */
export async function splitDoc(
  bytes: Uint8Array,
  spec: { mode: 'ranges'; ranges: string } | { mode: 'every'; n: number }
): Promise<{ pages: number[]; bytes: Uint8Array }[]> {
  const doc = await load(bytes)
  const count = doc.getPageCount()
  const groups =
    spec.mode === 'ranges' ? parseRanges(spec.ranges, count) : chunkEvery(count, spec.n)
  const out: { pages: number[]; bytes: Uint8Array }[] = []
  for (const g of groups) out.push({ pages: g, bytes: await (await copyTo(doc, g)).save() })
  return out
}

export async function imagesToPdf(images: ImageInput[]): Promise<Uint8Array> {
  if (images.length === 0) throw new Error('未选择图片')
  const doc = await PDFDocument.create()
  for (const img of images) {
    let embedded
    if (img.mime === 'image/jpeg') embedded = await doc.embedJpg(img.bytes)
    else if (img.mime === 'image/png') embedded = await doc.embedPng(img.bytes)
    else throw new Error(`不支持的图片格式：${img.name}（${img.mime}）`)
    const page = doc.addPage([embedded.width, embedded.height])
    page.drawImage(embedded, { x: 0, y: 0, width: embedded.width, height: embedded.height })
  }
  return doc.save()
}
