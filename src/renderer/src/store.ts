export const HISTORY_LIMIT = 30

/** 根据单份 PDF 体积动态限制撤销历史上限，降低大文件内存峰值（TD-001） */
export function historyLimitForSize(byteLength: number): number {
  const mb = byteLength / (1024 * 1024)
  if (mb >= 50) return 4
  if (mb >= 20) return 8
  if (mb >= 5) return 15
  return HISTORY_LIMIT
}

export interface DocTab {
  id: string
  name: string
  /** 磁盘路径；未保存的新文档为 null */
  path: string | null
  /** 快照式撤销栈：每个元素为完整 PDF 字节 */
  history: Uint8Array[]
  index: number
  /** 最近一次已保存/导出时的 history 下标；-1 表示从未保存 */
  savedIndex: number
  /** 选中的页（0 起始，升序） */
  selected: number[]
}

export interface State {
  tabs: DocTab[]
  activeId: string | null
}

export type Action =
  | { type: 'open'; tab: DocTab }
  | { type: 'close'; id: string }
  | { type: 'activate'; id: string }
  | { type: 'push'; id: string; bytes: Uint8Array; selected?: number[] }
  | { type: 'undo'; id: string }
  | { type: 'redo'; id: string }
  | { type: 'select'; id: string; selected: number[] }
  | { type: 'saved'; id: string; path?: string; name?: string }

export const initialState: State = { tabs: [], activeId: null }

let counter = 0
export const newId = (): string => `tab-${Date.now()}-${counter++}`

export function makeTab(
  name: string,
  path: string | null,
  bytes: Uint8Array,
  saved: boolean
): DocTab {
  return {
    id: newId(),
    name,
    path,
    history: [bytes],
    index: 0,
    savedIndex: saved ? 0 : -1,
    selected: []
  }
}

export const currentBytes = (t: DocTab): Uint8Array => t.history[t.index]
export const isDirty = (t: DocTab): boolean => t.index !== t.savedIndex

const patch = (s: State, id: string, f: (t: DocTab) => DocTab): State => ({
  ...s,
  tabs: s.tabs.map((t) => (t.id === id ? f(t) : t))
})

export function reducer(s: State, a: Action): State {
  switch (a.type) {
    case 'open':
      return { tabs: [...s.tabs, a.tab], activeId: a.tab.id }
    case 'close': {
      const i = s.tabs.findIndex((t) => t.id === a.id)
      if (i < 0) return s
      const tabs = s.tabs.filter((t) => t.id !== a.id)
      const activeId =
        s.activeId === a.id ? (tabs[Math.min(i, tabs.length - 1)]?.id ?? null) : s.activeId
      return { tabs, activeId }
    }
    case 'activate':
      return { ...s, activeId: a.id }
    case 'push':
      return patch(s, a.id, (t) => {
        let history = [...t.history.slice(0, t.index + 1), a.bytes]
        let savedIndex = t.savedIndex > t.index ? -1 : t.savedIndex // 被截断的已保存点作废
        const limit = historyLimitForSize(a.bytes.byteLength)
        if (history.length > limit) {
          const drop = history.length - limit
          history = history.slice(drop)
          savedIndex = savedIndex - drop >= 0 ? savedIndex - drop : -1
        }
        return { ...t, history, index: history.length - 1, savedIndex, selected: a.selected ?? [] }
      })
    case 'undo':
      return patch(s, a.id, (t) => (t.index > 0 ? { ...t, index: t.index - 1, selected: [] } : t))
    case 'redo':
      return patch(s, a.id, (t) =>
        t.index < t.history.length - 1 ? { ...t, index: t.index + 1, selected: [] } : t
      )
    case 'select':
      return patch(s, a.id, (t) => ({ ...t, selected: a.selected }))
    case 'saved':
      return patch(s, a.id, (t) => ({
        ...t,
        savedIndex: t.index,
        path: a.path !== undefined ? a.path : t.path,
        name: a.name !== undefined ? a.name : t.name
      }))
  }
}
