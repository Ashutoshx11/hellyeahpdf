"use client"

import * as React from "react"

import { canRedo, canUndo, createHistory, push, redo, undo, type History } from "@/lib/editing/history"
import { keepsFilesAfterReload, subscribeToKeepFiles } from "@/lib/workspace/tool-memory"

import { assetIds, createProject, makeId, pruneImages, withTake, type ImageAsset, type ScreenProject, type Source, type SourceKind } from "../model/project"
import { prepareMedia, readPeaks } from "../lib/jobs"
import { MediaStore } from "../lib/media-store"
import type { Take } from "../lib/recorder"
import { autosave } from "../lib/storage"
import { discardTake } from "../lib/takes"
import type { Peaks } from "../worker/protocol"

export type SaveState = "idle" | "saving" | "saved" | "failed" | "off"
export type Lane = "zoom" | "cut" | "speed" | "annotation" | "camera"
export type Selection = { lane: Lane; id: string } | null

const AUTOSAVE_DELAY = 600
const VIDEO_TYPE = /^video\/(mp4|webm|quicktime|x-matroska)/
const IMAGE_TYPE = /^image\/(png|jpeg|webp|gif|avif)$/

/** Words a file's type for the project ("video/webm;codecs=vp9" → "video/webm"). */
const baseType = (type: string, fallback: string) => type.split(";")[0].trim().toLowerCase() || fallback

/**
 * The Screen Recorder's state: the project with its undo history, a draft shown during a drag (one undo step when
 * it ends), the selection, the files, waveforms, and autosave to IndexedDB.
 */
export function useScreenEditor() {
  const [media] = React.useState(() => new MediaStore())
  const [history, setHistory] = React.useState<History<ScreenProject> | null>(null)
  const [draft, setDraft] = React.useState<ScreenProject | null>(null)
  const [selection, setSelection] = React.useState<Selection>(null)
  const [lastSave, setLastSave] = React.useState<{ doc: ScreenProject; ok: boolean } | null>(null)
  const [peaks, setPeaks] = React.useState<Record<string, Peaks>>({})
  const keepFiles = React.useSyncExternalStore(subscribeToKeepFiles, keepsFilesAfterReload, () => true)
  const mediaVersion = React.useSyncExternalStore(media.subscribe, () => media.version, () => 0)

  const present = history?.present ?? null
  const doc = draft ?? present

  React.useEffect(() => {
    let cancelled = false
    void (async () => {
      const saved = keepsFilesAfterReload() ? await autosave.load() : null
      if (cancelled) return
      if (saved) {
        for (const [id, blob] of saved.blobs) media.put(id, blob)
        setHistory(createHistory(saved.doc))
        setLastSave({ doc: saved.doc, ok: true })
      } else setHistory(createHistory(createProject()))
    })()
    return () => { cancelled = true }
  }, [media])

  React.useEffect(() => {
    if (!present || !keepFiles) return
    const timer = window.setTimeout(() => {
      autosave.save(present, media.all()).then(() => setLastSave({ doc: present, ok: true }), () => setLastSave({ doc: present, ok: false }))
    }, AUTOSAVE_DELAY)
    return () => window.clearTimeout(timer)
  }, [present, keepFiles, media, mediaVersion])

  React.useEffect(() => {
    if (!keepFiles) void autosave.clear().catch(() => undefined)
  }, [keepFiles])

  // Waveforms for the recording's sound and the microphone, read in a worker once per file.
  const audioSources = present ? [present.sources.screen, present.sources.mic].filter((source): source is Source => Boolean(source?.hasAudio)) : []
  const audioKey = audioSources.map((source) => source.id).join(",")
  React.useEffect(() => {
    const controller = new AbortController()
    for (const source of audioSources) {
      if (peaks[source.id]) continue
      const blob = media.get(source.id)
      if (!blob) continue
      readPeaks(blob, { signal: controller.signal }).then((result) => setPeaks((current) => ({ ...current, [source.id]: result })), () => undefined)
    }
    return () => controller.abort()
    // Only when the set of sound files changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [audioKey, mediaVersion])

  /** Records a change as an undo step. Changes with the same `key` in quick succession merge into one. */
  const commit = React.useCallback((next: ScreenProject | ((doc: ScreenProject) => ScreenProject), key?: string) => {
    setDraft(null)
    setHistory((current) => {
      if (!current) return current
      const value = typeof next === "function" ? next(current.present) : next
      return push(current, pruneImages(value), { key })
    })
  }, [])

  /** Replaces the whole project (new or opened), with its files. */
  const start = React.useCallback((next: ScreenProject, blobs: Map<string, Blob> = new Map()) => {
    for (const [id, blob] of blobs) media.put(id, blob)
    media.retain(assetIds(next))
    setDraft(null)
    setSelection(null)
    setPeaks({})
    setHistory(createHistory(next))
  }, [media])

  /** Turns a recorded take into the project's sources (each WebM made seekable in a worker), replacing the old take. */
  const adoptTake = React.useCallback(async (take: Take, onProgress?: (value: number) => void) => {
    const kinds = (["screen", "camera", "mic"] as SourceKind[]).filter((kind) => take.blobs[kind]?.size)
    if (!kinds.includes("screen")) throw new Error("Nothing was recorded from the screen.")
    const sources: ScreenProject["sources"] = { screen: null, camera: null, mic: null }
    const blobs = new Map<string, Blob>()
    let done = 0
    for (const kind of kinds) {
      const blob = take.blobs[kind]!
      try {
        const prepared = await prepareMedia(blob, true, { onProgress: (value) => onProgress?.((done + value) / kinds.length) })
        const id = makeId()
        const type = baseType(prepared.blob.type || blob.type, kind === "mic" ? "audio/webm" : "video/webm")
        const name = `${kind === "screen" ? "screen" : kind === "camera" ? "camera" : "microphone"}-${new Date().toISOString().slice(0, 19).replace(/[T:]/g, "-")}.${type.endsWith("mp4") ? "mp4" : "webm"}`
        blobs.set(id, new Blob([prepared.blob], { type }))
        sources[kind] = { id, kind, name, type, size: prepared.blob.size, duration: prepared.duration, width: prepared.width, height: prepared.height, hasAudio: prepared.hasAudio, offset: kind === "screen" ? 0 : take.offsets[kind] ?? 0 }
      } catch (error) {
        if (kind === "screen") throw error
      }
      done++
    }
    const current = history?.present ?? createProject()
    start(withTake(current, sources), blobs)
    void discardTake(take.id).catch(() => undefined)
    return sources
  }, [history, start])

  /** Opens an existing screen recording (a file) as the take. */
  const importRecording = React.useCallback(async (file: File, onProgress?: (value: number) => void) => {
    const type = baseType(file.type, /\.webm$/i.test(file.name) ? "video/webm" : /\.mov$/i.test(file.name) ? "video/quicktime" : /\.mkv$/i.test(file.name) ? "video/x-matroska" : "video/mp4")
    if (!VIDEO_TYPE.test(type)) throw new Error(`“${file.name}” isn’t a video. Drop an MP4, WebM or MOV screen recording.`)
    const prepared = await prepareMedia(file, true, { onProgress })
    if (!prepared.hasVideo) throw new Error(`“${file.name}” has no picture in it.`)
    const id = makeId()
    const source: Source = { id, kind: "screen", name: file.name, type, size: prepared.blob.size, duration: prepared.duration, width: prepared.width, height: prepared.height, hasAudio: prepared.hasAudio, offset: 0 }
    const current = history?.present ?? createProject()
    start(withTake(current, { screen: source, camera: null, mic: null }, file.name.replace(/\.[^.]+$/, "")), new Map([[id, new Blob([prepared.blob], { type })]]))
  }, [history, start])

  /** Adds a camera video to the current take (an imported webcam recording), starting with the screen. */
  const importCamera = React.useCallback(async (file: File) => {
    const type = baseType(file.type, "video/mp4")
    if (!VIDEO_TYPE.test(type)) throw new Error(`“${file.name}” isn’t a video.`)
    const prepared = await prepareMedia(file, true)
    if (!prepared.hasVideo) throw new Error(`“${file.name}” has no picture in it.`)
    const id = makeId()
    media.put(id, new Blob([prepared.blob], { type }))
    commit((value) => ({ ...value, sources: { ...value.sources, camera: { id, kind: "camera", name: file.name, type, size: prepared.blob.size, duration: prepared.duration, width: prepared.width, height: prepared.height, hasAudio: false, offset: 0 } } }))
  }, [commit, media])

  /** Reads an image into the project's files (not yet used by anything until a commit refers to it). */
  const addImage = React.useCallback(async (file: File): Promise<ImageAsset> => {
    const type = baseType(file.type, "image/png")
    if (!IMAGE_TYPE.test(type)) throw new Error(`“${file.name}” isn’t a PNG, JPEG, WebP, GIF or AVIF image.`)
    const bitmap = await createImageBitmap(file).catch(() => null)
    if (!bitmap) throw new Error(`“${file.name}” couldn’t be read as an image.`)
    const asset: ImageAsset = { id: makeId(), name: file.name, type, size: file.size, width: bitmap.width, height: bitmap.height }
    bitmap.close()
    media.put(asset.id, new Blob([file], { type }))
    return asset
  }, [media])

  return {
    media,
    mediaVersion,
    doc,
    present,
    peaks,
    selection: doc && selection && exists(doc, selection) ? selection : null,
    select: setSelection,
    commit,
    preview: React.useCallback((next: ScreenProject | null) => setDraft(next), []),
    dragging: draft !== null,
    undo: React.useCallback(() => { setDraft(null); setHistory((current) => (current ? undo(current) : current)) }, []),
    redo: React.useCallback(() => { setDraft(null); setHistory((current) => (current ? redo(current) : current)) }, []),
    canUndo: history ? canUndo(history) : false,
    canRedo: history ? canRedo(history) : false,
    start,
    adoptTake,
    importRecording,
    importCamera,
    addImage,
    keepFiles,
    saveState: (!keepFiles ? "off" : !present ? "idle" : lastSave?.doc !== present ? "saving" : lastSave.ok ? "saved" : "failed") as SaveState,
  }
}

function exists(doc: ScreenProject, selection: NonNullable<Selection>) {
  const list = { zoom: doc.zooms, cut: doc.cuts, speed: doc.speeds, annotation: doc.annotations, camera: doc.cameraHidden }[selection.lane]
  return list.some((item) => item.id === selection.id)
}

export type ScreenEditor = ReturnType<typeof useScreenEditor>
