/** 解析 "1-3,5,7-" 形式的页码范围（1 起始）→ 0 起始页码组 */
export function parseRanges(spec: string, pageCount: number): number[][] {
  const groups: number[][] = []
  const parts = spec
    .split(/[,，;；]/)
    .map((s) => s.trim())
    .filter(Boolean)
  if (parts.length === 0) throw new Error('页码范围为空')
  for (const part of parts) {
    const m = /^(\d*)\s*-\s*(\d*)$/.exec(part)
    let start: number
    let end: number
    if (m && (m[1] || m[2])) {
      start = m[1] ? parseInt(m[1], 10) : 1
      end = m[2] ? parseInt(m[2], 10) : pageCount
    } else if (/^\d+$/.test(part)) {
      start = end = parseInt(part, 10)
    } else {
      throw new Error(`无法解析页码范围：${part}`)
    }
    if (start < 1 || end > pageCount || start > end) {
      throw new Error(`页码范围越界：${part}（共 ${pageCount} 页）`)
    }
    const g: number[] = []
    for (let i = start; i <= end; i++) g.push(i - 1)
    groups.push(g)
  }
  return groups
}

export function chunkEvery(pageCount: number, n: number): number[][] {
  if (!Number.isInteger(n) || n < 1) throw new Error('每份页数必须为正整数')
  const groups: number[][] = []
  for (let i = 0; i < pageCount; i += n) {
    groups.push(Array.from({ length: Math.min(n, pageCount - i) }, (_, k) => i + k))
  }
  return groups
}
