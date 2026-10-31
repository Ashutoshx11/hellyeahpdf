import { getWorkspaceRoute } from "../navigation/workspace-routes.ts"

// Starred tools and the recent-downloads list live only in this browser's localStorage.
const STARRED_KEY = "hell-yeah-pdf-starred"
const HISTORY_KEY = "hell-yeah-pdf-history"
const HISTORY_OFF_KEY = "hell-yeah-pdf-history-off"
const CHANGED = "hell-yeah-pdf-library-changed"
export const HISTORY_LIMIT = 50

export type HistoryEntry = { fileName: string; path: string; title: string; at: string }

function read(key: string) {
  try { return window.localStorage.getItem(key) } catch { return null }
}

function write(key: string, value: string | null) {
  try {
    if (value === null) window.localStorage.removeItem(key)
    else window.localStorage.setItem(key, value)
    window.dispatchEvent(new Event(CHANGED))
  } catch { /* storage blocked: the change lasts until reload */ }
}

export function parseStarred(raw: string | null): string[] {
  try {
    const value = JSON.parse(raw ?? "[]")
    // Only tools that still exist; unknown paths from older versions are dropped.
    return Array.isArray(value) ? [...new Set(value.filter((path): path is string => typeof path === "string" && Boolean(getWorkspaceRoute(path))))] : []
  } catch {
    return []
  }
}

export function parseHistory(raw: string | null): HistoryEntry[] {
  try {
    const value = JSON.parse(raw ?? "[]")
    if (!Array.isArray(value)) return []
    return value.filter((entry): entry is HistoryEntry => typeof entry?.fileName === "string" && typeof entry?.path === "string"
      && typeof entry?.title === "string" && typeof entry?.at === "string" && !Number.isNaN(Date.parse(entry.at))).slice(0, HISTORY_LIMIT)
  } catch {
    return []
  }
}

/** Newest first, capped; downloading the same file from the same tool again moves it to the top. */
export function addToHistory(entries: HistoryEntry[], entry: HistoryEntry) {
  return [entry, ...entries.filter((other) => !(other.fileName === entry.fileName && other.path === entry.path))].slice(0, HISTORY_LIMIT)
}

export function subscribeToLibrary(callback: () => void) {
  window.addEventListener(CHANGED, callback)
  window.addEventListener("storage", callback)
  return () => {
    window.removeEventListener(CHANGED, callback)
    window.removeEventListener("storage", callback)
  }
}

export const starredSnapshot = () => read(STARRED_KEY) ?? "[]"
export const historySnapshot = () => read(HISTORY_KEY) ?? "[]"
export const historyEnabledSnapshot = () => read(HISTORY_OFF_KEY) !== "1"

export function toggleStarred(path: string) {
  const starred = parseStarred(starredSnapshot())
  write(STARRED_KEY, JSON.stringify(starred.includes(path) ? starred.filter((item) => item !== path) : [...starred, path]))
}

export function setHistoryEnabled(enabled: boolean) {
  write(HISTORY_OFF_KEY, enabled ? null : "1")
  if (!enabled) write(HISTORY_KEY, null)
}

export function clearHistory() {
  write(HISTORY_KEY, null)
}

/** Remembers the name of a file just downloaded, and the tool it came from. The file itself is never kept. */
export function recordDownload(fileName: string) {
  if (typeof window === "undefined" || !historyEnabledSnapshot()) return
  const path = window.location.pathname
  const route = getWorkspaceRoute(path)
  if (!route) return
  write(HISTORY_KEY, JSON.stringify(addToHistory(parseHistory(historySnapshot()), { fileName, path, title: route.title, at: new Date().toISOString() })))
}
