"use client"

import * as React from "react"

import { keepsFilesAfterReload, subscribeToKeepFiles } from "@/lib/workspace/tool-memory"

import type { EditorDocument } from "../model/document"
import { canRedo, canUndo, createHistory, push, redo, replacePresent, undo, type History } from "@/lib/editing/history"
import { AssetStore } from "../lib/assets"
import { fitTextHeights, fontsReady, loadFonts } from "../lib/fonts"
import { clearSaved, loadSaved, save } from "../lib/storage"

export type SaveState = "idle" | "saving" | "saved" | "failed" | "off"
const AUTOSAVE_DELAY = 400

/**
 * The editor's state: the document with its undo history, a draft shown while a drag is in progress (one undo
 * step when it ends), the selection, the images, and autosave to IndexedDB.
 */
export function useEditor() {
  const [assets] = React.useState(() => new AssetStore())
  const [history, setHistory] = React.useState<History<EditorDocument> | null>(null)
  const [draft, setDraft] = React.useState<EditorDocument | null>(null)
  // Selected layers, in the order they were picked.
  const [selectedIds, setSelectedIds] = React.useState<string[]>([])
  // The image layer being cropped on the canvas, if any.
  const [cropId, setCropId] = React.useState<string | null>(null)
  const [phase, setPhase] = React.useState<"loading" | "start" | "editing">("loading")
  const [assetsVersion, setAssetsVersion] = React.useState(0)
  const [fontsVersion, setFontsVersion] = React.useState(0)
  // The last document autosave finished with, and whether it worked; the save state shown follows from it.
  const [lastSave, setLastSave] = React.useState<{ doc: EditorDocument; ok: boolean } | null>(null)
  const keepFiles = React.useSyncExternalStore(subscribeToKeepFiles, keepsFilesAfterReload, () => true)

  const doc = draft ?? history?.present ?? null
  // Layers that were deleted (or undone away) drop out of the selection; `selection` is bottom to top.
  const selection = doc ? doc.layers.filter((layer) => selectedIds.includes(layer.id)) : []
  // The one selected layer, when exactly one is: what the layer settings and single-layer actions work on.
  const selected = selection.length === 1 ? selection[0] : undefined
  const cropping = selected && selected.id === cropId && selected.type === "image" && !selected.locked && selected.visible ? selected : undefined

  React.useEffect(() => assets.subscribe(() => setAssetsVersion((version) => version + 1)), [assets])

  // Restore the kept design, if any.
  React.useEffect(() => {
    let cancelled = false
    void (async () => {
      const saved = keepsFilesAfterReload() ? await loadSaved() : null
      if (cancelled) return
      if (saved) {
        for (const [id, blob] of saved.blobs) assets.put(id, blob)
        setHistory(createHistory(saved.doc))
        setPhase("editing")
        setLastSave({ doc: saved.doc, ok: true })
      } else setPhase("start")
    })()
    return () => { cancelled = true }
  }, [assets])

  // Fonts arrive after the first draw: when they do, text is measured again (not an undo step) and redrawn.
  const present = history?.present
  React.useEffect(() => {
    if (!present || fontsReady(present)) return
    let cancelled = false
    void loadFonts(present).then(() => {
      if (cancelled) return
      setHistory((current) => (current ? replacePresent(current, fitTextHeights(current.present)) : current))
      setFontsVersion((version) => version + 1)
    })
    return () => { cancelled = true }
  }, [present])

  // Autosave shortly after each change.
  React.useEffect(() => {
    if (!present || phase !== "editing") return
    if (!keepFiles) return
    const timer = window.setTimeout(() => {
      save(present, assets.blobs()).then(() => setLastSave({ doc: present, ok: true }), () => setLastSave({ doc: present, ok: false }))
    }, AUTOSAVE_DELAY)
    return () => window.clearTimeout(timer)
  }, [present, phase, keepFiles, assets])

  React.useEffect(() => {
    if (!keepFiles) void clearSaved().catch(() => undefined)
  }, [keepFiles])

  /** Records a change as an undo step. Edits with the same `key` in quick succession merge into one. */
  const commit = React.useCallback((next: EditorDocument | ((doc: EditorDocument) => EditorDocument), key?: string) => {
    setDraft(null)
    setHistory((current) => {
      if (!current) return current
      const value = typeof next === "function" ? next(current.present) : next
      return push(current, fitTextHeights(value), { key })
    })
  }, [])

  /** Shows a change without recording it (during a drag). */
  const preview = React.useCallback((next: EditorDocument) => setDraft(fitTextHeights(next)), [])
  const cancelPreview = React.useCallback(() => setDraft(null), [])

  const start = React.useCallback((next: EditorDocument, blobs: Map<string, Blob> = new Map(), select: string | null = null) => {
    assets.clear()
    for (const [id, blob] of blobs) assets.put(id, blob)
    setDraft(null)
    setHistory(createHistory(fitTextHeights(next)))
    setSelectedIds(select ? [select] : [])
    setCropId(null)
    setPhase("editing")
  }, [assets])

  /** Selects one layer (or none, or several). Selecting anything else ends cropping. */
  const select = React.useCallback((id: string | string[] | null) => {
    const ids = id === null ? [] : Array.isArray(id) ? id : [id]
    setSelectedIds(ids)
    setCropId((current) => (ids.length === 1 && ids[0] === current ? current : null))
  }, [])
  /** Shift-click: adds a layer to the selection, or takes it out. */
  const toggleSelected = React.useCallback((id: string) => {
    setSelectedIds((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]))
    setCropId(null)
  }, [])
  const startCrop = React.useCallback((id: string) => { setSelectedIds([id]); setCropId(id) }, [])
  const endCrop = React.useCallback(() => setCropId(null), [])

  const showStart = React.useCallback(() => setPhase("start"), [])
  const resume = React.useCallback(() => { if (history) setPhase("editing") }, [history])

  return {
    assets,
    assetsVersion: assetsVersion + fontsVersion * 1_000_000,
    doc,
    phase,
    selected,
    selectedId: selected?.id ?? null,
    selection,
    selectedIds: selection.map((layer) => layer.id),
    select,
    toggleSelected,
    cropping,
    startCrop,
    endCrop,
    commit,
    preview,
    cancelPreview,
    dragging: draft !== null,
    undo: React.useCallback(() => { setDraft(null); setHistory((current) => (current ? undo(current) : current)) }, []),
    redo: React.useCallback(() => { setDraft(null); setHistory((current) => (current ? redo(current) : current)) }, []),
    canUndo: history ? canUndo(history) : false,
    canRedo: history ? canRedo(history) : false,
    start,
    showStart,
    resume,
    hasDesign: Boolean(history),
    saveState: (!keepFiles ? "off" : !present ? "idle" : lastSave?.doc !== present ? "saving" : lastSave.ok ? "saved" : "failed") as SaveState,
  }
}

export type Editor = ReturnType<typeof useEditor>
