"use client"

import * as React from "react"

// Each tool's files, settings and last result stay put while moving between tools (in memory) and across
// reloads (in this browser's IndexedDB; nothing is uploaded). "Keep files after reload" in settings turns
// the second part off and deletes what was kept.
const memory = new Map<string, unknown>()
const DB_NAME = "hell-yeah-pdf-tools"
const STORE = "state"
const OFF_KEY = "hell-yeah-pdf-keep-files-off"
const CHANGED = "hell-yeah-pdf-keep-files-changed"

let database: Promise<IDBDatabase> | null = null

function openDatabase() {
  database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
  database.catch(() => { database = null })
  return database
}

async function withStore<T>(mode: IDBTransactionMode, use: (store: IDBObjectStore) => IDBRequest<T>) {
  const store = (await openDatabase()).transaction(STORE, mode).objectStore(STORE)
  return new Promise<T>((resolve, reject) => {
    const request = use(store)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

export function keepsFilesAfterReload() {
  try { return window.localStorage.getItem(OFF_KEY) !== "1" } catch { return false }
}

export function subscribeToKeepFiles(callback: () => void) {
  window.addEventListener(CHANGED, callback)
  window.addEventListener("storage", callback)
  return () => {
    window.removeEventListener(CHANGED, callback)
    window.removeEventListener("storage", callback)
  }
}

/** Switching off also deletes everything already kept; what is open stays until the tab closes. */
export async function setKeepFilesAfterReload(enabled: boolean) {
  try {
    if (enabled) window.localStorage.removeItem(OFF_KEY)
    else window.localStorage.setItem(OFF_KEY, "1")
  } catch { /* storage blocked */ }
  window.dispatchEvent(new Event(CHANGED))
  if (!enabled) await withStore("readwrite", (store) => store.clear()).catch(() => undefined)
}

type MemoryOptions<T> = {
  /** Trims what is remembered, for example dropping a job that was still running when the tool was left. */
  keep?: (value: T) => T
  /** Rebuilds what doesn't survive a reload, such as object URLs for thumbnails. */
  revive?: (value: T) => T
  /**
   * Whether this value is worth writing to IndexedDB now. Tools that update often while working (progress on
   * a batch of large files) save once they settle instead of copying every file on every update.
   */
  persist?: (value: T) => boolean
}

/** `useState` that survives the tool unmounting and, unless switched off, the page reloading. */
export function useToolMemory<T>(key: string, initial: T | (() => T), options: MemoryOptions<T> = {}) {
  const [value, setValue] = React.useState<T>(() => memory.has(key) ? memory.get(key) as T : typeof initial === "function" ? (initial as () => T)() : initial)
  // Nothing is written until the kept value has been read (or the tool is used), so an empty first
  // render can't overwrite what was kept.
  const settled = React.useRef(memory.has(key))
  const touched = React.useRef(false)
  const optionsRef = React.useRef(options)
  React.useEffect(() => { optionsRef.current = options })

  React.useEffect(() => {
    if (settled.current) return
    if (!keepsFilesAfterReload()) { settled.current = true; return }
    let cancelled = false
    withStore<T | undefined>("readonly", (store) => store.get(key)).then((kept) => {
      if (cancelled) return
      settled.current = true
      if (touched.current || kept === undefined) return
      setValue(optionsRef.current.revive ? optionsRef.current.revive(kept) : kept)
    }).catch(() => { if (!cancelled) settled.current = true })
    return () => { cancelled = true }
  }, [key])

  React.useEffect(() => {
    const kept = optionsRef.current.keep ? optionsRef.current.keep(value) : value
    memory.set(key, kept)
    if ((settled.current || touched.current) && keepsFilesAfterReload() && (optionsRef.current.persist?.(kept) ?? true)) {
      void withStore("readwrite", (store) => store.put(kept, key)).catch(() => undefined)
    }
  }, [key, value])

  const set = React.useCallback((next: React.SetStateAction<T>) => {
    touched.current = true
    setValue(next)
  }, [])
  return [value, set] as const
}
