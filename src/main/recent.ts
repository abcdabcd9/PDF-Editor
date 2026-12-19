import { app } from 'electron'
import { join } from 'path'
import { promises as fs } from 'fs'

const MAX_RECENT = 10
const file = (): string => join(app.getPath('userData'), 'recent-files.json')

export async function listRecent(): Promise<string[]> {
  try {
    const arr = JSON.parse(await fs.readFile(file(), 'utf-8'))
    return Array.isArray(arr) ? arr.filter((x) => typeof x === 'string') : []
  } catch {
    return []
  }
}

export async function addRecent(path: string): Promise<void> {
  const list = (await listRecent()).filter((p) => p.toLowerCase() !== path.toLowerCase())
  list.unshift(path)
  await fs.writeFile(file(), JSON.stringify(list.slice(0, MAX_RECENT)), 'utf-8')
}

export async function clearRecent(): Promise<void> {
  await fs.writeFile(file(), '[]', 'utf-8')
}
