"use client"

import * as React from "react"

import { canRedo, canUndo, createHistory, push, redo as redoStep, undo as undoStep, type History } from "@/lib/editing/history"
import type { ProjectStore } from "@/lib/projects/blob-store"
import type { MotionDocument } from "@/lib/motion/project"
import { keepsFilesAfterReload, subscribeToKeepFiles } from "@/lib/workspace/tool-memory"

import { MediaLibrary } from "../lib/media-library"

export type SaveState = "idle" | "saving" | "saved" | "failed" | "off"

const AUTOSAVE_DELAY = 400

/**
 * An editor's state: the document with undo and redo (lib/editing/history.ts), its media, and autosave to IndexedDB
 * so a reload brings the project back. Shared by Launch Video and Animated Typography.
 */
export function useMotionEditor<D extends MotionDocument>(store: ProjectStore<D>, create: () => D) {
  const [library] = React.useState(() => new MediaLibrary())
  const [history, setHistory] = React.useState<History<D> | null>(null)
  const [lastSave, setLastSave] = React.useState<{ doc: D; ok: boolean } | null>(null)
  const keepFiles = React.useSyncExternalStore(subscribeToKeepFiles, keepsFilesAfterReload, () => true)
  const mediaVersion = React.useSyncExternalStore(library.subscribe, () => library.version, () => 0)
  const present = history?.present ?? null
  const createRef = React.useRef(create)

  React.useEffect(() => {
    let cancelled = false
    void (async () => {
      const saved = keepsFilesAfterReload() ? await store.load() : null
      if (cancelled) return
      if (saved) {
        await library.load(saved.blobs, saved.doc.media)
        if (cancelled) return
        setHistory(createHistory(saved.doc))
        setLastSave({ doc: saved.doc, ok: true })
      } else setHistory(createHistory(createRef.current()))
    })()
    return () => { cancelled = true }
  }, [library, store])

  React.useEffect(() => {
    if (!present || !keepFiles) return
    const timer = window.setTimeout(() => {
      store.save(present, library.all()).then(() => setLastSave({ doc: present, ok: true }), () => setLastSave({ doc: present, ok: false }))
    }, AUTOSAVE_DELAY)
    return () => window.clearTimeout(timer)
  }, [present, keepFiles, library, store, mediaVersion])

  React.useEffect(() => {
    if (!keepFiles) void store.clear().catch(() => undefined)
  }, [keepFiles, store])

  /** Records a change as one undo step; changes with the same `key` in quick succession merge (a slider drag). */
  const commit = React.useCallback((next: D | ((doc: D) => D), key?: string) => {
    setHistory((current) => {
      if (!current) return current
      const value = typeof next === "function" ? (next as (doc: D) => D)(current.present) : next
      return push(current, value, { key })
    })
  }, [])

  const undo = React.useCallback(() => setHistory((current) => (current ? undoStep(current) : current)), [])
  const redo = React.useCallback(() => setHistory((current) => (current ? redoStep(current) : current)), [])

  /** Replaces the project (new or opened) and its media. */
  const start = React.useCallback(async (next: D, blobs: Map<string, Blob> = new Map()) => {
    library.clear()
    await library.load(blobs, next.media)
    setHistory(createHistory(next))
  }, [library])

  return {
    doc: present,
    library,
    commit,
    undo,
    redo,
    start,
    canUndo: history ? canUndo(history) : false,
    canRedo: history ? canRedo(history) : false,
    saveState: (!keepFiles ? "off" : !present ? "idle" : lastSave?.doc !== present ? "saving" : lastSave.ok ? "saved" : "failed") as SaveState,
  }
}

export type MotionEditor<D extends MotionDocument> = ReturnType<typeof useMotionEditor<D>>
