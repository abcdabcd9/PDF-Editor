import { useEffect, useRef, useState } from 'react'
import type {
  CompareResult,
  FormField,
  LibreOfficeStatus,
  OpenedFile,
  RawImageFile,
  SidecarStatus,
  SummarizeResult
} from '@shared/ipc'
import { renderPageToBlob, toPngBytes } from '../pdf'
import type { HubToolId } from './HomeHub'
import * as pdfjsLib from 'pdfjs-dist'

interface Props {
  toolId: HubToolId
  sidecar: SidecarStatus | null
  loStatus: LibreOfficeStatus | null
  defaultImageFormat?: 'jpeg' | 'png' | 'webp'
  defaultCompressLevel?: 'low' | 'medium' | 'high'
  onLoStatusChange?: (s: LibreOfficeStatus) => void
  onClose: () => void
  onOpenInEditor: (file: OpenedFile) => void
}

function parsePageSpec(spec: string, maxPages: number): number[] {
  const s = spec.trim().toLowerCase()
  if (!s || s === 'all' || s === '全部') return Array.from({ length: maxPages }, (_, i) => i)
  const out: number[] = []
  const seen = new Set<number>()
  for (const part of s.split(/[,，\s]+/)) {
    if (!part) continue
    const m = part.match(/^(\d+)-(\d*)$/)
    if (m) {
      const a = Math.max(1, Number(m[1]))
      const b = m[2] ? Math.min(maxPages, Number(m[2])) : maxPages
      for (let i = a; i <= b; i++) {
        if (i >= 1 && i <= maxPages && !seen.has(i - 1)) {
          seen.add(i - 1)
          out.push(i - 1)
        }
      }
    } else if (/^\d+$/.test(part)) {
      const n = Number(part)
      if (n >= 1 && n <= maxPages && !seen.has(n - 1)) {
        seen.add(n - 1)
        out.push(n - 1)
      }
    }
  }
  return out
}

const TOOL_TITLES: Partial<Record<HubToolId, string>> = {
  merge: '合并 PDF',
  split: '拆分 PDF',
  'delete-pages': '删除页面',
  'extract-pages': '提取页面',
  'scan-to-pdf': '扫描为 PDF（可叠加纠偏与 OCR）',
  compress: '压缩 PDF',
  repair: '修复 PDF',
  ocr: '本地 OCR 识别',
  'img-to-pdf': '图片转 PDF',
  'word-to-pdf': 'Word 转 PDF',
  'ppt-to-pdf': 'PPT 转 PDF',
  'excel-to-pdf': 'Excel 转 PDF',
  'html-to-pdf': 'HTML / Markdown 转 PDF',
  'pdf-to-img': 'PDF 转图片',
  'pdf-to-word': 'PDF 转 Word (.docx)',
  'pdf-to-ppt': 'PDF 转 PowerPoint (.pptx)',
  'pdf-to-excel': 'PDF 转 Excel (.xlsx)',
  'pdf-to-pdfa': '转换为 PDF/A',
  rotate: '旋转 PDF',
  'page-numbers': '添加页码',
  watermark: '添加水印',
  crop: '裁剪 PDF',
  forms: 'PDF 表单填写（AcroForm）',
  unlock: 'PDF 解锁',
  encrypt: 'PDF 加密',
  sign: 'PDF 签名',
  compare: '比较 PDF',
  summarize: '本地文档摘要',
  'pdf-to-md': 'PDF 转 Markdown'
}

const OFFICE_EXT_MAP: Record<string, string[]> = {
  'word-to-pdf': ['doc', 'docx', 'odt', 'rtf'],
  'ppt-to-pdf': ['ppt', 'pptx', 'odp'],
  'excel-to-pdf': ['xls', 'xlsx', 'ods', 'csv'],
  'html-to-pdf': ['html', 'htm', 'md', 'txt']
}

type MergeItem = { id: string; file: OpenedFile; pageCount: number }
type ImageItem = { id: string; image: RawImageFile }

export default function StandaloneToolModal({
  toolId,
  sidecar,
  loStatus,
  defaultImageFormat = 'jpeg',
  defaultCompressLevel = 'medium',
  onLoStatusChange,
  onClose,
  onOpenInEditor
}: Props) {
  const [fileA, setFileA] = useState<OpenedFile | null>(null)
  const [fileB, setFileB] = useState<OpenedFile | null>(null)
  const [pageCountA, setPageCountA] = useState(0)
  const [mergeList, setMergeList] = useState<MergeItem[]>([])
  const [imageList, setImageList] = useState<ImageItem[]>([])

  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [doneMsg, setDoneMsg] = useState('')
  const [savedPath, setSavedPath] = useState('')
  const [resultFile, setResultFile] = useState<OpenedFile | null>(null)
  const [compareRes, setCompareRes] = useState<CompareResult | null>(null)
  const [summaryRes, setSummaryRes] = useState<SummarizeResult | null>(null)
  const [formFields, setFormFields] = useState<FormField[]>([])
  const [formValues, setFormValues] = useState<Record<string, string | boolean>>({})

  // 通用参数
  const [pagesSpec, setPagesSpec] = useState('1-')
  const [splitEvery, setSplitEvery] = useState(1)
  const [splitMode, setSplitMode] = useState<'ranges' | 'every'>('ranges')
  const [rotateDeg, setRotateDeg] = useState<90 | -90 | 180>(90)
  const [compressLevel, setCompressLevel] = useState<'low' | 'medium' | 'high'>(defaultCompressLevel)
  const [ocrDpi, setOcrDpi] = useState(200)
  const [imgFormat, setImgFormat] = useState<'jpeg' | 'png' | 'webp'>(defaultImageFormat)
  const [imgDpi, setImgDpi] = useState(150)
  const [wmText, setWmText] = useState('机密文件')
  const [wmOpacity, setWmOpacity] = useState(0.25)
  const [wmAngle, setWmAngle] = useState(35)
  const [pnPos, setPnPos] = useState<'footerCenter' | 'footerRight' | 'headerRight'>('footerCenter')
  const [pnFormat, setPnFormat] = useState('第 {page} 页 / 共 {total} 页')
  const [cropTop, setCropTop] = useState(20)
  const [cropBottom, setCropBottom] = useState(20)
  const [cropLeft, setCropLeft] = useState(20)
  const [cropRight, setCropRight] = useState(20)
  const [password, setPassword] = useState('')
  const [allowPrint, setAllowPrint] = useState(true)
  const [allowCopy, setAllowCopy] = useState(false)
  const [scanPreprocess, setScanPreprocess] = useState(true)
  const [scanOcr, setScanOcr] = useState(false)

  // 签名板
  const sigCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const drawingRef = useRef(false)
  const [sigPage, setSigPage] = useState(1)
  const [sigX, setSigX] = useState(380)
  const [sigY, setSigY] = useState(680)
  const [sigW, setSigW] = useState(140)
  const [hasDrawnSig, setHasDrawnSig] = useState(false)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [busy, onClose])

  const loadPdfCount = async (bytes: Uint8Array) => {
    try {
      const task = pdfjsLib.getDocument({ data: bytes.slice() })
      const d = await task.promise
      const n = d.numPages
      void task.destroy()
      return n
    } catch {
      return 0
    }
  }

  const pickPdf = async (slot: 'A' | 'B') => {
    setErr('')
    const r = await window.api.openPdfDialog()
    if (!r.ok) {
      setErr(r.error)
      return
    }
    const f = r.data[0]
    if (!f) return
    if (slot === 'A') {
      setFileA(f)
      const n = await loadPdfCount(f.bytes)
      setPageCountA(n)
      if (n > 0) setPagesSpec(`1-${n}`)
      if (toolId === 'forms') {
        const fr = await window.api.listFormFields(f.bytes)
        if (!fr.ok) {
          setErr(fr.error)
          setFormFields([])
          return
        }
        setFormFields(fr.data)
        const initVals: Record<string, string | boolean> = {}
        for (const fld of fr.data) {
          if (fld.type.includes('check')) initVals[fld.name] = fld.value === 'true' || fld.value === 'Yes' || fld.value === 'On'
          else initVals[fld.name] = fld.value
        }
        setFormValues(initVals)
        if (fr.data.length === 0) setErr('该 PDF 未检测到可填写的 AcroForm 表单字段')
      }
    } else {
      setFileB(f)
    }
  }

  const addMergeFiles = async () => {
    setErr('')
    const r = await window.api.openPdfDialog()
    if (!r.ok) {
      setErr(r.error)
      return
    }
    if (r.data.length === 0) return
    const items: MergeItem[] = []
    for (const f of r.data) {
      const pageCount = await loadPdfCount(f.bytes)
      items.push({ id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, file: f, pageCount })
    }
    setMergeList((prev) => [...prev, ...items])
  }

  const moveMerge = (idx: number, dir: -1 | 1) => {
    setMergeList((prev) => {
      const next = [...prev]
      const target = idx + dir
      if (target < 0 || target >= next.length) return prev
      ;[next[idx], next[target]] = [next[target], next[idx]]
      return next
    })
  }

  const removeMerge = (id: string) => {
    setMergeList((prev) => prev.filter((it) => it.id !== id))
  }

  const addImages = async () => {
    setErr('')
    const picked = await window.api.pickImages()
    if (!picked.ok) {
      setErr(picked.error)
      return
    }
    if (picked.data.length === 0) return
    const items: ImageItem[] = picked.data.map((image) => ({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      image
    }))
    setImageList((prev) => [...prev, ...items])
  }

  const moveImage = (idx: number, dir: -1 | 1) => {
    setImageList((prev) => {
      const next = [...prev]
      const target = idx + dir
      if (target < 0 || target >= next.length) return prev
      ;[next[idx], next[target]] = [next[target], next[idx]]
      return next
    })
  }

  const removeImage = (id: string) => {
    setImageList((prev) => prev.filter((it) => it.id !== id))
  }

  const handleDownloadResult = async () => {
    if (!resultFile) return
    setErr('')
    const saved = await window.api.saveAs(resultFile.bytes, resultFile.name)
    if (!saved.ok) {
      setErr(saved.error)
      return
    }
    if (saved.data) {
      setSavedPath(saved.data.path)
      setDoneMsg(`已下载保存至：${saved.data.path}`)
    }
  }

  const isOfficeToPdf = toolId in OFFICE_EXT_MAP
  const needsSinglePdf = !['merge', 'img-to-pdf', 'scan-to-pdf'].includes(toolId) && !isOfficeToPdf
  const needsLibreOffice = toolId === 'pdf-to-pdfa' || isOfficeToPdf

  const runExecute = async () => {
    setErr('')
    setDoneMsg('')
    setSavedPath('')
    setResultFile(null)

    if (toolId === 'merge') {
      if (mergeList.length < 2) {
        setErr('请至少添加 2 份 PDF 文件后再合并')
        return
      }
      setBusy(true)
      try {
        const base = mergeList[0].file
        const others = mergeList.slice(1).map((m) => m.file.bytes)
        const res = await window.api.applyOp(base.bytes, { type: 'merge', others })
        if (!res.ok) throw new Error(res.error)
        const outName = `合并结果_${mergeList.length}份.pdf`
        setResultFile({ path: '', name: outName, bytes: res.data })
        const totalPages = mergeList.reduce((acc, m) => acc + m.pageCount, 0)
        setDoneMsg(`已按当前顺序合并 ${mergeList.length} 份 PDF${totalPages ? `（共 ${totalPages} 页）` : ''}，请点击「下载 / 另存为…」保存`)
      } catch (e) {
        setErr((e as Error).message || String(e))
      } finally {
        setBusy(false)
      }
      return
    }

    if (toolId === 'img-to-pdf' || toolId === 'scan-to-pdf') {
      if (imageList.length === 0) {
        setErr('请先添加至少 1 张图片')
        return
      }
      setBusy(true)
      try {
        const isScan = toolId === 'scan-to-pdf'
        const prepared = await Promise.all(
          imageList.map(async ({ image: img }) => {
            if (img.mime === 'image/jpeg' || img.mime === 'image/png') return img
            return { name: img.name, mime: 'image/png', bytes: await toPngBytes(img.bytes, img.mime) }
          })
        )
        const pdfRes = await window.api.imagesToPdf(prepared)
        if (!pdfRes.ok) throw new Error(pdfRes.error)
        let bytes = pdfRes.data
        if (isScan && sidecar?.state === 'running') {
          if (scanPreprocess && sidecar.cv2Available) {
            const pp = await window.api.preprocessPdf(bytes, {
              pages: 'all',
              deskew: true,
              removeShadow: true,
              removeWatermark: false,
              dpi: 180
            })
            if (pp.ok) bytes = pp.data
          }
          if (scanOcr && sidecar.ocrAvailable) {
            const oc = await window.api.runOcr(bytes, 'all', 200)
            if (oc.ok) bytes = oc.data.bytes
          }
        }
        const outName = isScan ? '扫描文档.pdf' : '图片合并.pdf'
        setResultFile({ path: '', name: outName, bytes })
        setDoneMsg(`已按当前顺序生成 ${outName}（${imageList.length} 张图片），请点击「下载 / 另存为…」保存`)
      } catch (e) {
        setErr((e as Error).message || String(e))
      } finally {
        setBusy(false)
      }
      return
    }

    if (isOfficeToPdf) {
      setBusy(true)
      try {
        const r = await window.api.convertOfficeToPdf(OFFICE_EXT_MAP[toolId])
        if (!r.ok) throw new Error(r.error)
        if (r.data) {
          setResultFile(r.data)
          setDoneMsg(`转换完成：${r.data.name}，请点击「下载 / 另存为…」保存`)
        }
      } catch (e) {
        setErr((e as Error).message || String(e))
      } finally {
        setBusy(false)
      }
      return
    }

    if (!fileA) {
      setErr('请先选择一个 PDF 文件')
      return
    }
    setBusy(true)
    const stem = fileA.name.replace(/\.pdf$/i, '') || 'document'
    try {
      if (toolId === 'split') {
        const spec = splitMode === 'ranges' ? { mode: 'ranges' as const, ranges: pagesSpec } : { mode: 'every' as const, n: splitEvery }
        const r = await window.api.splitPdf(fileA.bytes, spec, stem)
        if (!r.ok) throw new Error(r.error)
        if (r.data) setDoneMsg(`已拆分为 ${r.data.files.length} 个文件，保存在：${r.data.dir}`)
        return
      }
      if (toolId === 'delete-pages' || toolId === 'extract-pages') {
        const pages = parsePageSpec(pagesSpec, pageCountA || 9999)
        if (pages.length === 0) throw new Error('请输入有效的页码范围（例如 1-3,5）')
        const op =
          toolId === 'delete-pages'
            ? { type: 'delete' as const, pages }
            : { type: 'extract' as const, pages }
        const r = await window.api.applyOp(fileA.bytes, op)
        if (!r.ok) throw new Error(r.error)
        const outName = `${stem}_${toolId === 'delete-pages' ? '已删页' : '已提取'}.pdf`
        setResultFile({ path: '', name: outName, bytes: r.data })
        setDoneMsg(`处理完成：${outName}，请点击「下载 / 另存为…」保存`)
        return
      }
      if (toolId === 'rotate') {
        const pages = parsePageSpec(pagesSpec, pageCountA || 9999)
        if (pages.length === 0) throw new Error('请输入有效的页码范围')
        const r = await window.api.applyOp(fileA.bytes, { type: 'rotate', pages, angle: rotateDeg })
        if (!r.ok) throw new Error(r.error)
        const outName = `${stem}_已旋转.pdf`
        setResultFile({ path: '', name: outName, bytes: r.data })
        setDoneMsg(`旋转完成：${outName}，请点击「下载 / 另存为…」保存`)
        return
      }
      if (toolId === 'compress') {
        const r = await window.api.compressPdf(fileA.bytes, compressLevel)
        if (!r.ok) throw new Error(r.error)
        const outName = `${stem}_压缩.pdf`
        setResultFile({ path: '', name: outName, bytes: r.data.bytes })
        const ratio = r.data.origSize > 0 ? Math.round((1 - r.data.newSize / r.data.origSize) * 100) : 0
        setDoneMsg(`压缩完成：${(r.data.origSize / 1024).toFixed(1)} KB → ${(r.data.newSize / 1024).toFixed(1)} KB（减少 ${ratio}%）`)
        return
      }
      if (toolId === 'repair') {
        const r = await window.api.repairPdf(fileA.bytes)
        if (!r.ok) throw new Error(r.error)
        const outName = `${stem}_已修复.pdf`
        setResultFile({ path: '', name: outName, bytes: r.data.bytes })
        setDoneMsg(`修复并校验通过：${r.data.verifiedPages}/${r.data.pageCount} 页`)
        return
      }
      if (toolId === 'ocr') {
        const pages = parsePageSpec(pagesSpec, pageCountA || 9999)
        const r = await window.api.runOcr(fileA.bytes, pages.length === pageCountA ? 'all' : pages, ocrDpi)
        if (!r.ok) throw new Error(r.error)
        const outName = `${stem}_OCR.pdf`
        setResultFile({ path: '', name: outName, bytes: r.data.bytes })
        setDoneMsg(`OCR 完成：识别 ${r.data.pagesProcessed} 页、${r.data.linesDetected} 行（置信度 ${Math.round(r.data.avgConfidence * 100)}%）`)
        return
      }
      if (toolId === 'pdf-to-img') {
        const pages = parsePageSpec(pagesSpec, pageCountA || 9999)
        const task = pdfjsLib.getDocument({ data: fileA.bytes.slice() })
        const doc = await task.promise
        const files: { name: string; bytes: Uint8Array }[] = []
        const ext = imgFormat === 'jpeg' ? 'jpg' : imgFormat
        const mime = imgFormat === 'jpeg' ? 'image/jpeg' : imgFormat === 'png' ? 'image/png' : 'image/webp'
        const scale = Math.max(1, imgDpi / 72)
        for (const p of pages) {
          const outBytes = await renderPageToBlob(doc, p, scale, mime)
          files.push({ name: `${stem}_p${p + 1}.${ext}`, bytes: outBytes })
        }
        void task.destroy()
        const saved = await window.api.exportImages({ baseName: stem, format: imgFormat, files })
        if (!saved.ok) throw new Error(saved.error)
        if (saved.data) setDoneMsg(`已导出 ${saved.data.count} 张图片至：${saved.data.dir}`)
        return
      }
      if (toolId === 'pdf-to-word') {
        const r = await window.api.convertPdfToDocx(fileA.bytes, fileA.name)
        if (!r.ok) throw new Error(r.error)
        if (r.data) setDoneMsg(`已导出 Word：${r.data.path}`)
        return
      }
      if (toolId === 'pdf-to-ppt') {
        const r = await window.api.convertPdfToPptx(fileA.bytes, fileA.name, imgDpi)
        if (!r.ok) throw new Error(r.error)
        if (r.data) setDoneMsg(`已导出 PPTX：${r.data.path}`)
        return
      }
      if (toolId === 'pdf-to-excel') {
        const r = await window.api.convertPdfToXlsx(fileA.bytes, fileA.name)
        if (!r.ok) throw new Error(r.error)
        if (r.data) setDoneMsg(`已导出 Excel（检测到 ${r.data.tablesFound} 张表格）：${r.data.path}`)
        return
      }
      if (toolId === 'pdf-to-pdfa') {
        const r = await window.api.convertPdfToPdfA(fileA.bytes, fileA.name)
        if (!r.ok) throw new Error(r.error)
        if (r.data) setDoneMsg(`已导出 PDF/A：${r.data.path}`)
        return
      }
      if (toolId === 'pdf-to-md') {
        const r = await window.api.exportText(fileA.bytes, 'md', stem)
        if (!r.ok) throw new Error(r.error)
        if (r.data) setDoneMsg(`已导出 Markdown：${r.data.path}`)
        return
      }
      if (toolId === 'watermark') {
        const r = await window.api.addElement(fileA.bytes, {
          type: 'watermark',
          text: wmText,
          pages: 'all',
          size: 42,
          color: '#64748b',
          opacity: wmOpacity,
          rotation: wmAngle
        })
        if (!r.ok) throw new Error(r.error)
        const outName = `${stem}_水印.pdf`
        setResultFile({ path: '', name: outName, bytes: r.data })
        setDoneMsg(`水印添加完成：${outName}`)
        return
      }
      if (toolId === 'page-numbers') {
        const r = await window.api.addElement(fileA.bytes, {
          type: 'headerFooter',
          pages: 'all',
          size: 9,
          color: '#475569',
          margin: 24,
          [pnPos]: pnFormat
        })
        if (!r.ok) throw new Error(r.error)
        const outName = `${stem}_页码.pdf`
        setResultFile({ path: '', name: outName, bytes: r.data })
        setDoneMsg(`页码添加完成：${outName}`)
        return
      }
      if (toolId === 'crop') {
        const pages = parsePageSpec(pagesSpec, pageCountA || 9999)
        const r = await window.api.cropPdf(fileA.bytes, {
          top: cropTop,
          right: cropRight,
          bottom: cropBottom,
          left: cropLeft,
          pages: pages.length === pageCountA ? 'all' : pages
        })
        if (!r.ok) throw new Error(r.error)
        const outName = `${stem}_裁剪.pdf`
        setResultFile({ path: '', name: outName, bytes: r.data })
        setDoneMsg(`裁剪完成：${outName}`)
        return
      }
      if (toolId === 'unlock' || toolId === 'encrypt') {
        if (!password) throw new Error('请输入密码')
        const opts =
          toolId === 'unlock'
            ? { mode: 'decrypt' as const, password, currentPassword: password }
            : {
                mode: 'encrypt' as const,
                userPassword: password,
                ownerPassword: password,
                allowPrint,
                allowCopy,
                allowModify: false,
                allowAnnotate: true
              }
        const r = await window.api.applySecurity(fileA.bytes, opts)
        if (!r.ok) throw new Error(r.error)
        const outName = `${stem}_${toolId === 'unlock' ? '已解锁' : '已加密'}.pdf`
        setResultFile({ path: '', name: outName, bytes: r.data })
        setDoneMsg(`${toolId === 'unlock' ? '解锁' : '加密'}完成：${outName}`)
        return
      }
      if (toolId === 'sign') {
        const canvas = sigCanvasRef.current
        if (!canvas || !hasDrawnSig) throw new Error('请先在下方签名板手写签名')
        const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
        if (!blob) throw new Error('生成签名图片失败')
        const imgBytes = new Uint8Array(await blob.arrayBuffer())
        const pIdx = Math.max(0, Math.min((pageCountA || 1) - 1, sigPage - 1))
        const sigH = Math.round((sigW / canvas.width) * canvas.height)
        const r = await window.api.addElement(
          fileA.bytes,
          { type: 'image', pageIndex: pIdx, x: sigX, y: sigY, width: sigW, height: sigH, keepAspect: true },
          { name: 'signature.png', mime: 'image/png', bytes: imgBytes }
        )
        if (!r.ok) throw new Error(r.error)
        const outName = `${stem}_已签名.pdf`
        setResultFile({ path: '', name: outName, bytes: r.data })
        setDoneMsg(`签名已嵌入：${outName}`)
        return
      }
      if (toolId === 'compare') {
        if (!fileB) throw new Error('请选择第二份要比较的 PDF 文件')
        const r = await window.api.comparePdfs(fileA.bytes, fileB.bytes)
        if (!r.ok) throw new Error(r.error)
        setCompareRes(r.data)
        setDoneMsg(`比较完成：差异页 ${r.data.changedPages}，新增 ${r.data.totalAdded} 行，删除 ${r.data.totalRemoved} 行`)
        return
      }
      if (toolId === 'forms') {
        if (formFields.length === 0) throw new Error('该 PDF 没有可填写的表单字段')
        const r = await window.api.fillFormFields(fileA.bytes, formValues)
        if (!r.ok) throw new Error(r.error)
        const outName = `${stem}_已填表.pdf`
        setResultFile({ path: '', name: outName, bytes: r.data.bytes })
        setDoneMsg(`已更新 ${r.data.updated} 个表单字段，请点击「下载 / 另存为…」保存`)
        return
      }
      if (toolId === 'summarize') {
        const r = await window.api.summarizePdf(fileA.bytes, 8, 12)
        if (!r.ok) throw new Error(r.error)
        setSummaryRes(r.data)
        setDoneMsg(`已提取 ${r.data.sentences.length} 条关键要点与 ${r.data.keywords.length} 个关键词`)
        return
      }
    } catch (e) {
      setErr((e as Error).message || String(e))
    } finally {
      setBusy(false)
    }
  }

  const startDraw = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const c = sigCanvasRef.current
    if (!c) return
    const ctx = c.getContext('2d')
    if (!ctx) return
    const r = c.getBoundingClientRect()
    drawingRef.current = true
    setHasDrawnSig(true)
    ctx.strokeStyle = '#1b2430'
    ctx.lineWidth = 2.6
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.beginPath()
    ctx.moveTo(((e.clientX - r.left) / r.width) * c.width, ((e.clientY - r.top) / r.height) * c.height)
  }

  const moveDraw = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return
    const c = sigCanvasRef.current
    if (!c) return
    const ctx = c.getContext('2d')
    if (!ctx) return
    const r = c.getBoundingClientRect()
    ctx.lineTo(((e.clientX - r.left) / r.width) * c.width, ((e.clientY - r.top) / r.height) * c.height)
    ctx.stroke()
  }

  const clearSig = () => {
    const c = sigCanvasRef.current
    if (!c) return
    c.getContext('2d')?.clearRect(0, 0, c.width, c.height)
    setHasDrawnSig(false)
  }

  return (
    <div className="modal-backdrop" onMouseDown={() => !busy && onClose()}>
      <div className="modal hub-tool-modal" onMouseDown={(e) => e.stopPropagation()}>
        <h3>{TOOL_TITLES[toolId] ?? toolId}</h3>

        {/* 合并 PDF：支持多批次添加、上下调整顺序、删除 */}
        {toolId === 'merge' && (
          <div className="queue-section">
            <div className="queue-head">
              <span className="muted">合并顺序（由上至下拼接，已选 {mergeList.length} 份）：</span>
              <button type="button" onClick={() => void addMergeFiles()} disabled={busy}>
                + 添加 PDF…
              </button>
            </div>
            {mergeList.length === 0 ? (
              <div className="queue-empty">点击右上角「+ 添加 PDF…」选择至少 2 份文件，可自由调整先后顺序</div>
            ) : (
              <div className="queue-list">
                {mergeList.map((item, idx) => (
                  <div key={item.id} className="queue-item">
                    <span className="queue-index">{idx + 1}</span>
                    <span className="queue-name" title={item.file.path || item.file.name}>
                      {item.file.name}
                    </span>
                    <span className="queue-meta">{item.pageCount} 页</span>
                    <button type="button" className="queue-btn" disabled={idx === 0 || busy} onClick={() => moveMerge(idx, -1)} title="上移">↑</button>
                    <button type="button" className="queue-btn" disabled={idx === mergeList.length - 1 || busy} onClick={() => moveMerge(idx, 1)} title="下移">↓</button>
                    <button type="button" className="queue-btn danger" disabled={busy} onClick={() => removeMerge(item.id)} title="移除">×</button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* 图片转 PDF / 扫描为 PDF：支持排序队列 */}
        {(toolId === 'img-to-pdf' || toolId === 'scan-to-pdf') && (
          <div className="queue-section">
            <div className="queue-head">
              <span className="muted">图片顺序（已选 {imageList.length} 张）：</span>
              <button type="button" onClick={() => void addImages()} disabled={busy}>
                + 添加图片…
              </button>
            </div>
            {imageList.length === 0 ? (
              <div className="queue-empty">支持 JPG / PNG / WebP，添加后可上下调整页面顺序</div>
            ) : (
              <div className="queue-list">
                {imageList.map((item, idx) => (
                  <div key={item.id} className="queue-item">
                    <span className="queue-index">{idx + 1}</span>
                    <span className="queue-name" title={item.image.name}>{item.image.name}</span>
                    <button type="button" className="queue-btn" disabled={idx === 0 || busy} onClick={() => moveImage(idx, -1)} title="上移">↑</button>
                    <button type="button" className="queue-btn" disabled={idx === imageList.length - 1 || busy} onClick={() => moveImage(idx, 1)} title="下移">↓</button>
                    <button type="button" className="queue-btn danger" disabled={busy} onClick={() => removeImage(item.id)} title="移除">×</button>
                  </div>
                ))}
              </div>
            )}
            {toolId === 'scan-to-pdf' && (
              <div className="tool-fields" style={{ marginTop: 8 }}>
                <label className="field-check">
                  <input type="checkbox" checked={scanPreprocess} onChange={(e) => setScanPreprocess(e.target.checked)} />
                  自动纠偏与去阴影（需 OpenCV）
                </label>
                <label className="field-check">
                  <input type="checkbox" checked={scanOcr} onChange={(e) => setScanOcr(e.target.checked)} />
                  叠加本地 RapidOCR 可检索文本层
                </label>
              </div>
            )}
          </div>
        )}

        {isOfficeToPdf && (
          <p className="muted" style={{ margin: '4px 0 12px', fontSize: 12.5 }}>
            点击下方「选择文件并转换」，将在本地通过 LibreOffice 静默转为 PDF；完成后可直接点击「下载 / 另存为…」保存，无需进入编辑器。
          </p>
        )}

        {needsSinglePdf && (
          <div className="tool-file-row">
            <button onClick={() => void pickPdf('A')} disabled={busy}>
              选择 PDF…
            </button>
            <span className="tool-file-name" title={fileA?.path || fileA?.name}>
              {fileA ? `${fileA.name}${pageCountA ? `（${pageCountA} 页）` : ''}` : '尚未选择文件'}
            </span>
          </div>
        )}

        {toolId === 'compare' && (
          <div className="tool-file-row">
            <button onClick={() => void pickPdf('B')} disabled={busy}>
              选择对比 PDF…
            </button>
            <span className="tool-file-name" title={fileB?.path || fileB?.name}>
              {fileB ? fileB.name : '尚未选择第二个文件'}
            </span>
          </div>
        )}

        {toolId === 'split' && (
          <div className="tool-fields">
            <label className="field-check">
              <input type="radio" checked={splitMode === 'ranges'} onChange={() => setSplitMode('ranges')} />
              按页码范围拆分（如 1-3,4-6）
            </label>
            {splitMode === 'ranges' && (
              <input value={pagesSpec} onChange={(e) => setPagesSpec(e.target.value)} placeholder="1-3,4-" />
            )}
            <label className="field-check">
              <input type="radio" checked={splitMode === 'every'} onChange={() => setSplitMode('every')} />
              每隔固定页数拆分为一份
            </label>
            {splitMode === 'every' && (
              <input type="number" min={1} value={splitEvery} onChange={(e) => setSplitEvery(Math.max(1, Number(e.target.value) || 1))} />
            )}
          </div>
        )}

        {['delete-pages', 'extract-pages', 'rotate', 'ocr', 'pdf-to-img', 'crop'].includes(toolId) && (
          <label className="field">
            <span>页码范围（例如 1-3,5）</span>
            <input value={pagesSpec} onChange={(e) => setPagesSpec(e.target.value)} placeholder="all 或 1-3" />
          </label>
        )}

        {toolId === 'rotate' && (
          <label className="field">
            <span>旋转角度</span>
            <select value={rotateDeg} onChange={(e) => setRotateDeg(Number(e.target.value) as 90 | -90 | 180)}>
              <option value={90}>顺时针 90°</option>
              <option value={-90}>逆时针 90°</option>
              <option value={180}>旋转 180°</option>
            </select>
          </label>
        )}

        {toolId === 'compress' && (
          <label className="field">
            <span>压缩强度</span>
            <select value={compressLevel} onChange={(e) => setCompressLevel(e.target.value as 'low' | 'medium' | 'high')}>
              <option value="low">轻度压缩（画质优先）</option>
              <option value="medium">均衡压缩（推荐）</option>
              <option value="high">强力压缩（体积优先）</option>
            </select>
          </label>
        )}

        {toolId === 'ocr' && (
          <label className="field">
            <span>渲染 DPI</span>
            <select value={ocrDpi} onChange={(e) => setOcrDpi(Number(e.target.value))}>
              <option value={150}>150 DPI（较快）</option>
              <option value={200}>200 DPI（推荐）</option>
              <option value={300}>300 DPI（高精度）</option>
            </select>
          </label>
        )}

        {(toolId === 'pdf-to-img' || toolId === 'pdf-to-ppt') && (
          <div className="tool-fields-row">
            {toolId === 'pdf-to-img' && (
              <label className="field">
                <span>输出格式</span>
                <select value={imgFormat} onChange={(e) => setImgFormat(e.target.value as 'jpeg' | 'png' | 'webp')}>
                  <option value="jpeg">JPG</option>
                  <option value="png">PNG</option>
                  <option value="webp">WebP</option>
                </select>
              </label>
            )}
            <label className="field">
              <span>清晰度 DPI</span>
              <input type="number" min={72} max={300} value={imgDpi} onChange={(e) => setImgDpi(Number(e.target.value) || 150)} />
            </label>
          </div>
        )}

        {toolId === 'watermark' && (
          <div className="tool-fields">
            <label className="field">
              <span>水印文字</span>
              <input value={wmText} onChange={(e) => setWmText(e.target.value)} />
            </label>
            <div className="tool-fields-row">
              <label className="field">
                <span>透明度（0.05–1）</span>
                <input type="number" step="0.05" min={0.05} max={1} value={wmOpacity} onChange={(e) => setWmOpacity(Number(e.target.value) || 0.25)} />
              </label>
              <label className="field">
                <span>倾斜角度（°）</span>
                <input type="number" value={wmAngle} onChange={(e) => setWmAngle(Number(e.target.value) || 0)} />
              </label>
            </div>
          </div>
        )}

        {toolId === 'page-numbers' && (
          <div className="tool-fields">
            <label className="field">
              <span>页码位置</span>
              <select value={pnPos} onChange={(e) => setPnPos(e.target.value as typeof pnPos)}>
                <option value="footerCenter">页脚居中</option>
                <option value="footerRight">页脚靠右</option>
                <option value="headerRight">页眉靠右</option>
              </select>
            </label>
            <label className="field">
              <span>格式模板（支持 {'{page}'} / {'{total}'}）</span>
              <input value={pnFormat} onChange={(e) => setPnFormat(e.target.value)} />
            </label>
          </div>
        )}

        {toolId === 'crop' && (
          <div className="tool-fields-row" style={{ flexWrap: 'wrap' }}>
            <label className="field"><span>上边距 (pt)</span><input type="number" min={0} value={cropTop} onChange={(e) => setCropTop(Number(e.target.value) || 0)} /></label>
            <label className="field"><span>下边距 (pt)</span><input type="number" min={0} value={cropBottom} onChange={(e) => setCropBottom(Number(e.target.value) || 0)} /></label>
            <label className="field"><span>左边距 (pt)</span><input type="number" min={0} value={cropLeft} onChange={(e) => setCropLeft(Number(e.target.value) || 0)} /></label>
            <label className="field"><span>右边距 (pt)</span><input type="number" min={0} value={cropRight} onChange={(e) => setCropRight(Number(e.target.value) || 0)} /></label>
          </div>
        )}

        {(toolId === 'unlock' || toolId === 'encrypt') && (
          <div className="tool-fields">
            <label className="field">
              <span>{toolId === 'unlock' ? '原打开密码' : '设置新密码'}</span>
              <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
            </label>
            {toolId === 'encrypt' && (
              <div className="tool-fields-row">
                <label className="field-check"><input type="checkbox" checked={allowPrint} onChange={(e) => setAllowPrint(e.target.checked)} />允许打印</label>
                <label className="field-check"><input type="checkbox" checked={allowCopy} onChange={(e) => setAllowCopy(e.target.checked)} />允许复制文本</label>
              </div>
            )}
          </div>
        )}

        {toolId === 'sign' && (
          <div className="tool-fields">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="muted" style={{ fontSize: 12 }}>请在下方区域手写签名：</span>
              <button className="link" onClick={clearSig}>重写</button>
            </div>
            <canvas
              ref={sigCanvasRef}
              width={420}
              height={130}
              className="sig-pad"
              onPointerDown={startDraw}
              onPointerMove={moveDraw}
              onPointerUp={() => { drawingRef.current = false }}
              onPointerLeave={() => { drawingRef.current = false }}
            />
            <div className="tool-fields-row">
              <label className="field"><span>目标页码</span><input type="number" min={1} max={Math.max(1, pageCountA)} value={sigPage} onChange={(e) => setSigPage(Number(e.target.value) || 1)} /></label>
              <label className="field"><span>左 X (pt)</span><input type="number" value={sigX} onChange={(e) => setSigX(Number(e.target.value) || 0)} /></label>
              <label className="field"><span>上 Y (pt)</span><input type="number" value={sigY} onChange={(e) => setSigY(Number(e.target.value) || 0)} /></label>
              <label className="field"><span>宽度 (pt)</span><input type="number" min={30} value={sigW} onChange={(e) => setSigW(Number(e.target.value) || 120)} /></label>
            </div>
          </div>
        )}

        {toolId === 'forms' && formFields.length > 0 && (
          <div className="tool-fields" style={{ maxHeight: 260, overflowY: 'auto', paddingRight: 4 }}>
            {formFields.map((fld) => (
              <div key={`${fld.page}-${fld.name}`} className="field">
                <span>
                  {fld.name} <span className="muted">（第 {fld.page} 页 · {fld.type}）</span>
                </span>
                {fld.type.includes('check') ? (
                  <label className="field-check">
                    <input
                      type="checkbox"
                      disabled={fld.readonly || busy}
                      checked={Boolean(formValues[fld.name])}
                      onChange={(e) => setFormValues((prev) => ({ ...prev, [fld.name]: e.target.checked }))}
                    />
                    勾选
                  </label>
                ) : fld.choices.length > 0 ? (
                  <select
                    disabled={fld.readonly || busy}
                    value={String(formValues[fld.name] ?? '')}
                    onChange={(e) => setFormValues((prev) => ({ ...prev, [fld.name]: e.target.value }))}
                  >
                    <option value="">（请选择）</option>
                    {fld.choices.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                ) : (
                  <input
                    disabled={fld.readonly || busy}
                    value={String(formValues[fld.name] ?? '')}
                    onChange={(e) => setFormValues((prev) => ({ ...prev, [fld.name]: e.target.value }))}
                  />
                )}
              </div>
            ))}
          </div>
        )}

        {needsLibreOffice && !loStatus?.available && (
          <div className="tool-warn" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
            <span>未检测到本机 LibreOffice，无法执行此格式转换。</span>
            <button
              type="button"
              className="primary"
              disabled={busy}
              style={{ padding: '4px 10px', fontSize: 12, whiteSpace: 'nowrap' }}
              onClick={() => {
                void (async () => {
                  setBusy(true)
                  setErr('')
                  setDoneMsg('正在通过 Windows 官方 winget 安装 LibreOffice，请稍候（约 1–3 分钟）…')
                  try {
                    const res = await window.api.installLibreOffice()
                    onLoStatusChange?.(res.status)
                    if (res.ok) setDoneMsg(res.message)
                    else {
                      setDoneMsg('')
                      setErr(res.message)
                    }
                  } finally {
                    setBusy(false)
                  }
                })()
              }}
            >
              一键安装 LibreOffice
            </button>
          </div>
        )}

        {compareRes && (
          <div className="tool-result-box">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong>差异：{compareRes.changedPages} 页（+{compareRes.totalAdded} / -{compareRes.totalRemoved}）</strong>
              <button
                className="primary"
                style={{ padding: '4px 12px', fontSize: 12 }}
                onClick={() => void window.api.saveTextFile(compareRes.htmlReport, 'PDF比较报告', 'html')}
              >
                下载 HTML 报告…
              </button>
            </div>
            {compareRes.diffs.slice(0, 2).map((d) => (
              <pre key={d.page} className="tool-diff-pre">{d.diff.slice(0, 600)}</pre>
            ))}
          </div>
        )}

        {summaryRes && (
          <div className="tool-result-box">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong>关键词：{summaryRes.keywords.join('、') || '无'}</strong>
              <button
                className="primary"
                style={{ padding: '4px 12px', fontSize: 12 }}
                onClick={() => void window.api.saveTextFile(summaryRes.markdown, '文档摘要', 'md')}
              >
                下载 Markdown…
              </button>
            </div>
            <ol style={{ margin: '6px 0 0', paddingLeft: 18, fontSize: 12 }}>
              {summaryRes.sentences.map((s, i) => <li key={i} style={{ marginBottom: 4 }}>{s}</li>)}
            </ol>
          </div>
        )}

        {err && <div className="modal-err">{err}</div>}
        {doneMsg && <div className="tool-ok">{doneMsg}</div>}

        {/* 显眼的结果下载条 */}
        {resultFile && (
          <div className="result-download-bar">
            <div className="result-download-info">
              <strong>{resultFile.name}</strong>
              <span>{(resultFile.bytes.length / 1024).toFixed(1)} KB{savedPath ? ' · 已保存' : ' · 待下载'}</span>
            </div>
            <div className="result-download-actions">
              <button className="primary" onClick={() => void handleDownloadResult()}>
                下载 / 另存为…
              </button>
              <button
                onClick={() => {
                  onOpenInEditor(resultFile)
                  onClose()
                }}
              >
                在编辑器打开
              </button>
            </div>
          </div>
        )}

        <div className="modal-actions">
          <button onClick={onClose} disabled={busy}>
            关闭
          </button>
          <button
            className={resultFile ? '' : 'primary'}
            onClick={() => void runExecute()}
            disabled={busy || (needsLibreOffice && !loStatus?.available)}
          >
            {busy
              ? '处理中…'
              : toolId === 'merge'
                ? '开始合并'
                : toolId === 'img-to-pdf' || toolId === 'scan-to-pdf'
                  ? '生成 PDF'
                  : isOfficeToPdf
                    ? '选择文件并转换'
                    : resultFile
                      ? '重新执行'
                      : '开始执行'}
          </button>
        </div>
      </div>
    </div>
  )
}
