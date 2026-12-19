import { describe, expect, it } from 'vitest'
import { PDFDocument } from 'pdf-lib'
import { applyOp, imagesToPdf, splitDoc } from './ops'
import { chunkEvery, parseRanges } from '../../shared/ranges'

async function makePdf(n: number): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  // 用不同页高标记每一页，便于验证顺序
  for (let i = 0; i < n; i++) doc.addPage([200, 300 + i])
  return doc.save()
}

async function heights(bytes: Uint8Array): Promise<number[]> {
  const doc = await PDFDocument.load(bytes)
  return doc.getPages().map((p) => p.getSize().height)
}

describe('ranges', () => {
  it('parses ranges', () => {
    expect(parseRanges('1-2,4,5-', 6)).toEqual([[0, 1], [3], [4, 5]])
    expect(parseRanges('-2', 6)).toEqual([[0, 1]])
  })
  it('rejects invalid', () => {
    expect(() => parseRanges('0', 5)).toThrow()
    expect(() => parseRanges('3-9', 5)).toThrow()
    expect(() => parseRanges('a', 5)).toThrow()
    expect(() => parseRanges('', 5)).toThrow()
  })
  it('chunks', () => {
    expect(chunkEvery(5, 2)).toEqual([[0, 1], [2, 3], [4]])
  })
})

describe('applyOp', () => {
  it('delete', async () => {
    const out = await applyOp(await makePdf(4), { type: 'delete', pages: [1, 2] })
    expect(await heights(out)).toEqual([300, 303])
  })
  it('refuses to delete all pages', async () => {
    await expect(applyOp(await makePdf(2), { type: 'delete', pages: [0, 1] })).rejects.toThrow()
  })
  it('rotate accumulates', async () => {
    let out = await applyOp(await makePdf(2), { type: 'rotate', pages: [0], angle: 90 })
    out = await applyOp(out, { type: 'rotate', pages: [0], angle: 180 })
    const doc = await PDFDocument.load(out)
    expect(doc.getPage(0).getRotation().angle).toBe(270)
    expect(doc.getPage(1).getRotation().angle).toBe(0)
  })
  it('reorder', async () => {
    const out = await applyOp(await makePdf(3), { type: 'reorder', order: [2, 0, 1] })
    expect(await heights(out)).toEqual([302, 300, 301])
  })
  it('reorder rejects bad order', async () => {
    await expect(applyOp(await makePdf(3), { type: 'reorder', order: [0, 0, 1] })).rejects.toThrow()
  })
  it('extract', async () => {
    const out = await applyOp(await makePdf(4), { type: 'extract', pages: [3, 1] })
    expect(await heights(out)).toEqual([301, 303])
  })
  it('insertBlank', async () => {
    const out = await applyOp(await makePdf(2), { type: 'insertBlank', afterIndex: 0, count: 2 })
    expect(await heights(out)).toEqual([300, 300, 300, 301])
    const start = await applyOp(await makePdf(2), { type: 'insertBlank', afterIndex: -1, count: 1 })
    expect((await heights(start)).length).toBe(3)
  })
  it('merge', async () => {
    const out = await applyOp(await makePdf(2), { type: 'merge', others: [await makePdf(3)] })
    expect(await heights(out)).toEqual([300, 301, 300, 301, 302])
  })
  it('rejects non-pdf', async () => {
    await expect(applyOp(new Uint8Array([1, 2, 3]), { type: 'delete', pages: [0] })).rejects.toThrow()
  })
})

describe('split & images', () => {
  it('splits by ranges and by every', async () => {
    const src = await makePdf(5)
    const a = await splitDoc(src, { mode: 'ranges', ranges: '1-2,5' })
    expect(a.length).toBe(2)
    expect(await heights(a[0].bytes)).toEqual([300, 301])
    const b = await splitDoc(src, { mode: 'every', n: 2 })
    expect(b.map((x) => x.pages.length)).toEqual([2, 2, 1])
  })
  it('images to pdf (png)', async () => {
    // 1x1 PNG
    const png = Uint8Array.from(
      Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
        'base64'
      )
    )
    const out = await imagesToPdf([{ name: 'a.png', mime: 'image/png', bytes: png }])
    expect((await PDFDocument.load(out)).getPageCount()).toBe(1)
    await expect(imagesToPdf([{ name: 'a.webp', mime: 'image/webp', bytes: png }])).rejects.toThrow()
  })
})
