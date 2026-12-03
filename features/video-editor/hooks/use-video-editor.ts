"use client"

import * as React from "react"

import { canRedo, canUndo, createHistory, push, redo, undo, type History } from "@/lib/editing/history"
import { MediaEngine } from "@/lib/media/engine"
import { keepsFilesAfterReload, subscribeToKeepFiles } from "@/lib/workspace/tool-memory"

import { createProject, findClip, findZoom, type VideoProject } from "../model/document"
import { importFiles, videoThumbnail, type Imported } from "../lib/import"
import { MediaStore } from "../lib/media-store"
import { clearSaved, loadSaved, save } from "../lib/storage"

export type SaveState = "idle" | "saving" | "saved" | "failed" | "off"
const AUTOSAVE_DELAY = 500

/** Thumbnails for media restored from autosave or a project file (they aren't saved), in a worker of their own. */
async function makeThumbnails(doc: VideoProject, store: MediaStore) {
  const engine = new MediaEngine()
  try {
    for (const asset of Object.values(doc.assets)) {
    if (store.thumbnail(asset.id)) continue
    const blob = store.get(asset.id)
    if (!blob) continue
    if (asset.kind === "video") {
      const thumbnail = await videoThumbnail(engine, blob, asset.duration).catch(() => null)
      if (thumbnail) store.setThumbnail(asset.id, thumbnail)
    } else if (asset.kind === "image") {
      store.setThumbnail(asset.id, blob)
    }
  }
  } finally {
    engine.dispose()
  }
}

/**
 * The editor's state: the project with its undo history, a draft shown while a drag is in progress (one undo step
 * when it ends), the selection, the media files, importing, and autosave to IndexedDB.
 */
export function useVideoEditor() {
  const [media] = React.useState(() => new MediaStore())
  const [history, setHistory] = React.useState<History<VideoProject> | null>(null)
  const [draft, setDraft] = React.useState<VideoProject | null>(null)
  const [selectedId, setSelectedId] = React.useState<string | null>(null)
  const [importing, setImporting] = React.useState(0)
  const [restoreError, setRestoreError] = React.useState<string | null>(null)
  const [lastSave, setLastSave] = React.useState<{ doc: VideoProject; ok: boolean } | null>(null)
  const engine = React.useRef<MediaEngine | null>(null)
  const queue = React.useRef<Promise<unknown>>(Promise.resolve())
  const keepFiles = React.useSyncExternalStore(subscribeToKeepFiles, keepsFilesAfterReload, () => true)
  const mediaVersion = React.useSyncExternalStore(media.subscribe.bind(media), () => media.version, () => 0)

  const present = history?.present ?? null
  const doc = draft ?? present
  const selected = doc && selectedId ? findClip(doc, selectedId) : null
  /** The selected zoom region (selection holds a clip or a zoom region). */
  const selectedZoom = doc && !selected ? findZoom(doc, selectedId) : null

  const getEngine = React.useCallback(() => (engine.current ??= new MediaEngine()), [])

  // Restore the kept project, if any; otherwise start a fresh one.
  React.useEffect(() => {
    let cancelled = false
    void (async () => {
      const saved = keepsFilesAfterReload() ? await loadSaved() : null
      if (cancelled) return
      if (saved && "doc" in saved) {
        for (const [id, blob] of saved.blobs) media.put(id, blob)
        setHistory(createHistory(saved.doc))
        setLastSave({ doc: saved.doc, ok: true })
        void makeThumbnails(saved.doc, media)
      } else {
        if (saved && "error" in saved) setRestoreError(saved.error)
        setHistory(createHistory(createProject()))
      }
    })()
    return () => { cancelled = true }
  }, [media])

  React.useEffect(() => () => engine.current?.dispose(), [])

  // Autosave shortly after each change (and once the media it needs is in the store).
  React.useEffect(() => {
    if (!present || !keepFiles) return
    const timer = window.setTimeout(() => {
      save(present, media.blobs()).then(() => setLastSave({ doc: present, ok: true }), () => setLastSave({ doc: present, ok: false }))
    }, AUTOSAVE_DELAY)
    return () => window.clearTimeout(timer)
  }, [present, keepFiles, media, mediaVersion])

  React.useEffect(() => {
    if (!keepFiles) void clearSaved().catch(() => undefined)
  }, [keepFiles])

  /** Records a change as an undo step. Changes with the same `key` in quick succession merge into one. */
  const commit = React.useCallback((next: VideoProject | ((doc: VideoProject) => VideoProject), key?: string) => {
    setDraft(null)
    setHistory((current) => {
      if (!current) return current
      const value = typeof next === "function" ? next(current.present) : next
      return push(current, value, { key })
    })
  }, [])

  /** Shows a change without recording it (while dragging). */
  const preview = React.useCallback((next: VideoProject | null) => setDraft(next), [])

  /** Replaces the whole project (new or opened), with its media. */
  const start = React.useCallback((next: VideoProject, blobs: Map<string, Blob> = new Map()) => {
    engine.current?.dispose()
    media.clear()
    for (const [id, blob] of blobs) media.put(id, blob)
    setDraft(null)
    setSelectedId(null)
    setHistory(createHistory(next))
    void makeThumbnails(next, media)
  }, [media])

  /** Reads files into the bin; each becomes one undo step as it arrives. Returns the reasons for files left out. */
  const importMedia = React.useCallback(async (files: File[], onAdded?: (item: Imported) => void) => {
    setImporting((count) => count + files.length)
    // One import at a time: the engine runs one job at a time.
    const run = queue.current.then(() => importFiles(files, getEngine(), (item) => {
        media.put(item.asset.id, item.blob)
        if (item.thumbnail) media.setThumbnail(item.asset.id, item.thumbnail)
        setHistory((current) => current && push(current, { ...current.present, assets: { ...current.present.assets, [item.asset.id]: item.asset } }))
        onAdded?.(item)
      }))
    queue.current = run.catch(() => undefined)
    try {
      return await run
    } finally {
      setImporting((count) => Math.max(0, count - files.length))
    }
  }, [getEngine, media])

  return {
    media,
    mediaVersion,
    doc,
    present,
    selected,
    selectedZoom,
    selectedId: selected || selectedZoom ? selectedId : null,
    select: setSelectedId,
    commit,
    preview,
    dragging: draft !== null,
    undo: React.useCallback(() => { setDraft(null); setHistory((current) => (current ? undo(current) : current)) }, []),
    redo: React.useCallback(() => { setDraft(null); setHistory((current) => (current ? redo(current) : current)) }, []),
    canUndo: history ? canUndo(history) : false,
    canRedo: history ? canRedo(history) : false,
    start,
    importMedia,
    importing: importing > 0,
    restoreError,
    dismissRestoreError: () => setRestoreError(null),
    saveState: (!keepFiles ? "off" : !present ? "idle" : lastSave?.doc !== present ? "saving" : lastSave.ok ? "saved" : "failed") as SaveState,
  }
}

export type VideoEditor = ReturnType<typeof useVideoEditor>
