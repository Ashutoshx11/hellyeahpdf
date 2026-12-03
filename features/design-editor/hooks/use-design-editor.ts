"use client"

import * as React from "react"

import { canRedo, canUndo, createHistory, push, redo, replacePresent, undo, type History } from "@/lib/editing/history"
import { loadWallpaper, wallpaper } from "@/lib/graphics/wallpapers"
import { rememberCurrentDesign } from "@/lib/design/catalog"
import { keepsFilesAfterReload, subscribeToKeepFiles } from "@/lib/workspace/tool-memory"

import { createDesign, newId, type AssetInfo, type DesignDocument, type TextLayer } from "../model/document"
import { codeLayout } from "../model/code"
import { CODE_FAMILY, fontsReady, loadFonts } from "../lib/fonts"
import { fallbackColours, highlight } from "../lib/highlight"
import { measureContext, measuredTextHeight, plainCode, type CodeRender, type Picture, type Resources } from "../lib/render"
import { clearSaved, loadSaved, save } from "../lib/storage"

const AUTOSAVE_DELAY = 600

export type SaveState = "idle" | "saving" | "saved" | "failed" | "off"
/** What's selected: a layer by id, the hero (screenshots or code), or nothing. */
export type Selection = string | "hero" | null

/** Fits every text layer's height to its wrapped text; returns the same document when nothing changed. */
export function fitTextHeights(doc: DesignDocument): DesignDocument {
  let changed = false
  const layers = doc.layers.map((layer) => {
    if (layer.type !== "text") return layer
    const height = Math.round(measuredTextHeight(layer) * 100) / 100
    if (Math.abs(height - layer.height) < 0.01) return layer
    changed = true
    return { ...layer, height } as TextLayer
  })
  return changed ? { ...doc, layers } : doc
}

/** Pictures by asset id: the files (for saving) and their decoded bitmaps (for drawing). */
class Pictures {
  blobs = new Map<string, Blob>()
  decoded = new Map<string, Picture>()
  private listeners = new Set<() => void>()
  subscribe(listener: () => void) { this.listeners.add(listener); return () => { this.listeners.delete(listener) } }
  async put(id: string, blob: Blob) {
    this.blobs.set(id, blob)
    const bitmap = await createImageBitmap(blob)
    this.decoded.set(id, bitmap)
    this.listeners.forEach((listener) => listener())
    return bitmap
  }
  clear() {
    for (const picture of this.decoded.values()) if ("close" in picture && typeof picture.close === "function") picture.close()
    this.blobs.clear()
    this.decoded.clear()
    this.listeners.forEach((listener) => listener())
  }
}

/** Reads an image file: its size and a stable record for the document. Refuses what the browser can't decode. */
export async function readPicture(file: Blob & { name?: string }): Promise<{ id: string; info: AssetInfo; blob: Blob }> {
  if (!file.type.startsWith("image/")) throw new Error(`“${file.name ?? "That file"}” isn’t an image.`)
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file)
  } catch {
    throw new Error(`This browser can’t open “${file.name ?? "that image"}”. Try a PNG, JPG or WebP.`)
  }
  const info = { name: file.name ?? "Image", type: file.type, width: bitmap.width, height: bitmap.height }
  bitmap.close()
  return { id: newId("img"), info, blob: file }
}

export function useDesignEditor() {
  const pictures = React.useMemo(() => new Pictures(), [])
  const [history, setHistory] = React.useState<History<DesignDocument> | null>(null)
  const [draft, setDraft] = React.useState<DesignDocument | null>(null)
  const [selection, setSelection] = React.useState<Selection>(null)
  const [version, setVersion] = React.useState(0)
  const [wallpaperPicture, setWallpaperPicture] = React.useState<{ id: string; picture: Picture } | null>(null)
  const [code, setCode] = React.useState<{ key: string; render: CodeRender } | null>(null)
  const [lastSave, setLastSave] = React.useState<{ doc: DesignDocument; ok: boolean } | null>(null)
  const [restoreError, setRestoreError] = React.useState<string | null>(null)
  const keepFiles = React.useSyncExternalStore(subscribeToKeepFiles, keepsFilesAfterReload, () => true)

  const present = history?.present ?? null
  const doc = draft ?? present

  React.useEffect(() => pictures.subscribe(() => setVersion((value) => value + 1)), [pictures])

  // Open the kept design, or a fresh one.
  React.useEffect(() => {
    let cancelled = false
    void (async () => {
      let saved: Awaited<ReturnType<typeof loadSaved>> = null
      try {
        saved = keepsFilesAfterReload() ? await loadSaved() : null
      } catch {
        if (!cancelled) setRestoreError("The design from last time couldn’t be opened, so a new one was started.")
      }
      if (cancelled) return
      if (saved) {
        try {
          await Promise.all([...saved.blobs].map(([id, blob]) => pictures.put(id, blob)))
        } catch {
          setRestoreError("A picture in the design from last time couldn’t be read, so it was left out.")
        }
        if (cancelled) return
        setHistory(createHistory(saved.doc))
        setLastSave({ doc: saved.doc, ok: true })
      } else setHistory(createHistory(createDesign()))
    })()
    return () => { cancelled = true }
  }, [pictures])

  // Fonts arrive after the first draw: once they do, text is measured again (not an undo step) and redrawn.
  React.useEffect(() => {
    if (!present || fontsReady(present)) return
    let cancelled = false
    void loadFonts(present).then(() => {
      if (cancelled) return
      setHistory((current) => (current ? replacePresent(current, fitTextHeights(current.present)) : current))
      setVersion((value) => value + 1)
    })
    return () => { cancelled = true }
  }, [present])

  // The wallpaper's picture.
  const paperId = doc?.background.kind === "wallpaper" ? doc.background.id : null
  React.useEffect(() => {
    if (!paperId) return
    let live = true
    void loadWallpaper(wallpaper(paperId)).then((picture) => { if (live && picture) setWallpaperPicture({ id: paperId, picture }) }, () => undefined)
    return () => { live = false }
  }, [paperId])

  // The code card: plain text at once, highlighted once Shiki has loaded.
  const codeKey = doc && doc.hero === "code" ? JSON.stringify([doc.code.code, doc.code.language, doc.code.theme, doc.code.fontSize]) : null
  React.useEffect(() => {
    if (!codeKey || !doc) return
    let live = true
    const { code: text, language, theme, fontSize } = doc.code
    const fonts = loadFonts(doc)
    const charWidth = () => {
      const ctx = measureContext()
      ctx.font = `400 ${fontSize}px ${CODE_FAMILY}`
      return ctx.measureText("M").width || fontSize * 0.6
    }
    void fonts.then(() => {
      if (!live) return
      setCode((current) => (current?.key === codeKey ? current : { key: codeKey, render: plainCode(doc, fallbackColours(theme), charWidth(), CODE_FAMILY) }))
    })
    void Promise.all([highlight(text, language, theme), fonts]).then(([result]) => {
      if (live) setCode({ key: codeKey, render: { ...result, charWidth: charWidth(), family: CODE_FAMILY } })
    }, () => undefined)
    return () => { live = false }
    // The key covers everything the highlight reads from the document.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [codeKey])

  // Autosave shortly after each change, and remember the design's name for the sidebar.
  React.useEffect(() => {
    if (!present || !keepFiles) return
    const timer = window.setTimeout(() => {
      save(present, pictures.blobs).then(() => setLastSave({ doc: present, ok: true }), () => setLastSave({ doc: present, ok: false }))
      rememberCurrentDesign({ name: present.name, width: present.width, height: present.height, at: new Date().toISOString() })
    }, AUTOSAVE_DELAY)
    return () => window.clearTimeout(timer)
  }, [present, keepFiles, pictures])

  React.useEffect(() => {
    if (!keepFiles) { void clearSaved().catch(() => undefined); rememberCurrentDesign(null) }
  }, [keepFiles])

  const resources = React.useMemo<Resources>(() => ({
    images: pictures.decoded,
    wallpaper: wallpaperPicture && wallpaperPicture.id === paperId ? wallpaperPicture.picture : null,
    code: code && code.key === codeKey ? code.render : null,
  // `version` changes whenever a picture is decoded or a font arrives.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [pictures, wallpaperPicture, paperId, code, codeKey, version])

  /** Records a change as an undo step. Edits with the same `key` in quick succession merge into one. */
  const commit = React.useCallback((next: DesignDocument | ((doc: DesignDocument) => DesignDocument), key?: string) => {
    setDraft(null)
    setHistory((current) => {
      if (!current) return current
      const value = typeof next === "function" ? next(current.present) : next
      return push(current, fitTextHeights(value), { key })
    })
  }, [])

  /** Shows a change without recording it (during a drag). */
  const preview = React.useCallback((next: DesignDocument) => setDraft(fitTextHeights(next)), [])
  const cancelPreview = React.useCallback(() => setDraft(null), [])

  /** Starts over with a document (a project file, or a new design), replacing the pictures. */
  const start = React.useCallback((next: DesignDocument, blobs: Map<string, Blob> = new Map()) => {
    pictures.clear()
    setDraft(null)
    setSelection(null)
    setHistory(createHistory(next))
    return Promise.all([...blobs].map(([id, blob]) => pictures.put(id, blob))).then(() => setHistory(createHistory(fitTextHeights(next))))
  }, [pictures])

  /** Adds a picture's file; returns its decoded size. */
  const addPicture = React.useCallback((id: string, blob: Blob) => pictures.put(id, blob), [pictures])

  /** The natural size of the hero's code card, for layout before drawing. */
  const codeSize = doc && resources.code ? codeLayout(doc.code, resources.code.charWidth) : null

  return {
    doc,
    present,
    ready: Boolean(history),
    resources,
    codeSize,
    pictures: pictures.blobs,
    selection: doc && selection && selection !== "hero" && !doc.layers.some((layer) => layer.id === selection) ? null : selection,
    select: setSelection,
    commit,
    preview,
    cancelPreview,
    dragging: draft !== null,
    start,
    addPicture,
    undo: React.useCallback(() => { setDraft(null); setHistory((current) => (current ? undo(current) : current)) }, []),
    redo: React.useCallback(() => { setDraft(null); setHistory((current) => (current ? redo(current) : current)) }, []),
    canUndo: history ? canUndo(history) : false,
    canRedo: history ? canRedo(history) : false,
    restoreError,
    dismissRestoreError: () => setRestoreError(null),
    saveState: (!keepFiles ? "off" : !present ? "idle" : lastSave?.doc !== present ? "saving" : lastSave.ok ? "saved" : "failed") as SaveState,
  }
}

export type DesignEditor = ReturnType<typeof useDesignEditor>
