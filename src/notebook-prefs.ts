import type { Notebook } from './App'

const HIDDEN_KEY = 'parauta.hidden'
const ADDED_KEY = 'parauta.added'

// Kept in memory too, so a browser that blocks storage still works until reload.
const memory = new Map<string, string>()

function read<T>(key: string): T[] {
  let raw: string | null
  try {
    raw = localStorage.getItem(key)
  } catch {
    raw = memory.get(key) ?? null
  }
  try {
    const value: unknown = raw ? JSON.parse(raw) : []
    return Array.isArray(value) ? (value as T[]) : []
  } catch {
    return []
  }
}

function write(key: string, value: unknown[]) {
  const raw = JSON.stringify(value)
  memory.set(key, raw)
  try {
    localStorage.setItem(key, raw)
  } catch {
    // Storage is blocked: the in-memory copy is used instead.
  }
}

export const readHidden = () => read<string>(HIDDEN_KEY).filter((id) => typeof id === 'string')
export const writeHidden = (ids: string[]) => write(HIDDEN_KEY, ids)
export const readAdded = () =>
  read<Notebook>(ADDED_KEY).filter((item) => item && typeof item.id === 'string')
export const writeAdded = (notebooks: Notebook[]) => write(ADDED_KEY, notebooks)

// Accepts a GitHub repository URL (any page under it) or `owner/repo`.
export function parseRepositoryReference(input: string): string | null {
  const text = input.trim()
  const name = '[A-Za-z0-9_.-]+'
  const short = new RegExp(`^(${name})/(${name})$`).exec(text)
  const full = new RegExp(`^(?:https?://)?(?:www\\.)?github\\.com/(${name})/(${name})(?:[/?#].*)?$`, 'i').exec(
    text,
  )
  const match = full ?? short
  if (!match) return null
  const owner = match[1]
  const repo = match[2].replace(/\.git$/i, '')
  if (/^\.+$/.test(owner) || /^\.+$/.test(repo) || !repo) return null
  return `${owner}/${repo}`
}

// Merges the server's notebooks with the ones added by URL, then drops hidden ones.
export function visibleNotebooks(listed: Notebook[], added: Notebook[], hidden: string[]) {
  const known = new Set(listed.map((notebook) => notebook.id.toLowerCase()))
  const all = [...listed, ...added.filter((notebook) => !known.has(notebook.id.toLowerCase()))]
  const hiddenIds = new Set(hidden.map((id) => id.toLowerCase()))
  return {
    shown: all.filter((notebook) => !hiddenIds.has(notebook.id.toLowerCase())),
    hidden: all.filter((notebook) => hiddenIds.has(notebook.id.toLowerCase())),
  }
}
