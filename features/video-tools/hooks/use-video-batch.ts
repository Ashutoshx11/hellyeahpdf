"use client"

import * as React from "react"

import { downloadPdfArtifact } from "@/lib/document-runtime/exports/download"
import { detectMediaCapabilities } from "@/lib/media/capabilities"
import { MediaEngine } from "@/lib/media/engine"
import { MediaCancelledError } from "@/lib/media/model/errors"
import { uniqueNames } from "@/lib/media/model/formats"
import type { MediaCapabilities, MediaPath, MediaProbe, MediaProgress, MediaResult, Rect, TimeRange } from "@/lib/media/model/types"
import { useToolMemory } from "@/lib/workspace/tool-memory"

import { frameName, type Planned, type VideoToolKind } from "../model/jobs"

export type ItemStatus = "probing" | "ready" | "working" | "done" | "failed"

export type VideoFrame = { file: File; time: number; width: number; height: number }

export type VideoItem = {
  id: string
  file: File
  status: ItemStatus
  /** 0–1 for the current stage. */
  progress: number
  stage?: MediaProgress["stage"]
  probe?: MediaProbe
  /** The finished file (compress, convert, GIF, audio). */
  output?: File
  /** Extract Frames: every image made. */
  frames?: VideoFrame[]
  /** Which engine made the output. */
  path?: MediaPath
  /** Compressing made it bigger, so the original is kept. */
  keptOriginal?: boolean
  /** GIF: frames and size of the result. */
  gif?: { frames: number; width: number; height: number }
  error?: string
  /** Start and end chosen for this file (GIF, audio). */
  range?: TimeRange
  /** The scrubber's time, for a single frame. */
  at?: number
  /** Trim & Crop: the crop box, in the upright picture's pixels. */
  crop?: Rect
  /** Social Formats: where the crop sits, 0–1 across and down. */
  focus?: { x: number; y: number }
  /** An edit's result: its size and length, and where a keyframe cut really started. */
  edited?: { width: number; height: number; duration: number; start: number; cut: "exact" | "keyframe" }
}

export type BatchNotice = { tone: "info" | "error"; text: string }

/** Video kept for after a reload only up to this much in total; bigger sets stay for the tab's life. */
const PERSIST_LIMIT = 256 * 1024 * 1024

const itemBytes = (item: VideoItem) => item.file.size + (item.output?.size ?? 0) + (item.frames ?? []).reduce((sum, frame) => sum + frame.file.size, 0)

/**
 * Files, probing, the run over them, cancel and downloads, shared by every video tool. `reject` turns down a file
 * as soon as it's read (Merge needs a picture in every clip), with the reason shown on its row.
 */
export function useVideoBatch(tool: VideoToolKind, { reject }: { reject?: (probe: MediaProbe) => string | undefined } = {}) {
  const [items, setItems] = useToolMemory<VideoItem[]>(`video-${tool}:items`, [], {
    // A file interrupted by leaving the page is ready to run (or be read) again on return.
    keep: (list) => list.map((item) => (item.status === "working" ? { ...item, status: "ready", progress: 0, stage: undefined } : item)),
    // Written to IndexedDB only once a run has settled, and only while the files are small enough; during a run
    // every progress update would otherwise copy every video.
    persist: (list) => !list.some((item) => item.status === "working" || item.status === "probing") && list.reduce((sum, item) => sum + itemBytes(item), 0) <= PERSIST_LIMIT,
  })
  const [selectedId, setSelectedId] = React.useState<string | null>(null)
  const [running, setRunning] = React.useState(false)
  const [zipping, setZipping] = React.useState(false)
  const [notice, setNotice] = React.useState<BatchNotice | null>(null)
  const [caps, setCaps] = React.useState<MediaCapabilities | null>(null)
  const engine = React.useRef<MediaEngine | null>(null)
  const prober = React.useRef<MediaEngine | null>(null)
  const probing = React.useRef(false)
  const cancelled = React.useRef(false)
  const latest = React.useRef(items)
  const rejectRef = React.useRef(reject)
  React.useEffect(() => { latest.current = items; rejectRef.current = reject })

  React.useEffect(() => {
    let live = true
    void detectMediaCapabilities().then((found) => { if (live) setCaps(found) })
    return () => { live = false }
  }, [])

  const patch = React.useCallback((id: string, change: Partial<VideoItem>) => {
    setItems((current) => current.map((item) => (item.id === id ? { ...item, ...change } : item)))
  }, [setItems])

  /** Reads each file that hasn't been read yet, one at a time, in its own worker. */
  const probeQueue = React.useCallback(async () => {
    if (probing.current) return
    probing.current = true
    const worker = (prober.current ??= new MediaEngine())
    try {
      for (;;) {
        const next = latest.current.find((item) => item.status === "probing")
        if (!next) break
        try {
          const { probe } = await worker.run(next.file, { kind: "probe" }, { onProgress: (progress) => patch(next.id, { progress: progress.value, stage: progress.stage }) })
          const problem = rejectRef.current?.(probe)
          patch(next.id, problem ? { status: "failed", probe, progress: 0, stage: undefined, error: problem } : { status: "ready", probe, progress: 0, stage: undefined })
        } catch (error) {
          if (error instanceof MediaCancelledError) break
          patch(next.id, { status: "failed", progress: 0, stage: undefined, error: error instanceof Error ? error.message : String(error) })
        }
        // Let React apply the update before looking for the next file.
        await new Promise((resolve) => setTimeout(resolve, 0))
      }
    } finally {
      worker.dispose()
      probing.current = false
    }
  }, [patch])

  // Files kept from before a reload (or a page left mid-read) are read again.
  React.useEffect(() => {
    if (items.some((item) => item.status === "probing" || (item.status === "ready" && !item.probe))) {
      setItems((current) => current.map((item) => (item.status === "ready" && !item.probe ? { ...item, status: "probing" } : item)))
      void probeQueue()
    }
    // Only on mount: later additions start the queue themselves.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Leaving the page stops both workers, even mid-job.
  React.useEffect(() => () => {
    engine.current?.dispose()
    prober.current?.dispose()
  }, [])

  function add(list: FileList | File[]) {
    if (running) return
    const incoming = Array.from(list).filter((file) => file.size > 0).map((file): VideoItem => ({ id: crypto.randomUUID(), file, status: "probing", progress: 0 }))
    const empty = Array.from(list).length - incoming.length
    setNotice(empty ? { tone: "error", text: `${empty} empty file${empty === 1 ? " was" : "s were"} skipped.` } : null)
    if (!incoming.length) return
    latest.current = [...latest.current, ...incoming]
    setItems((current) => [...current, ...incoming])
    setSelectedId((current) => current ?? incoming[0].id)
    void probeQueue()
  }

  function remove(id: string) {
    if (running) return
    setItems((current) => current.filter((item) => item.id !== id))
    if (selectedId === id) setSelectedId(null)
  }

  /** Moves a file to another place in the list (Merge's order). */
  function move(id: string, index: number) {
    if (running) return
    setItems((current) => {
      const from = current.findIndex((item) => item.id === id)
      if (from < 0) return current
      const next = [...current]
      const [item] = next.splice(from, 1)
      next.splice(Math.min(next.length, Math.max(0, index)), 0, item)
      return next
    })
  }

  function clear() {
    if (running) return
    prober.current?.dispose()
    setItems([])
    setSelectedId(null)
    setNotice(null)
  }

  /** Settings changed: earlier results no longer match them. */
  const reset = React.useCallback((id?: string) => {
    setNotice(null)
    setItems((current) => current.map((item) => (item.status === "done" || item.status === "failed") && item.probe && (!id || item.id === id)
      ? { ...item, status: "ready", progress: 0, output: undefined, frames: undefined, path: undefined, keptOriginal: undefined, gif: undefined, edited: undefined, error: undefined }
      : item))
  }, [setItems])

  /** Runs every file that's ready (or failed with a readable file), one at a time. */
  async function run(plan: (item: VideoItem & { probe: MediaProbe }) => Planned, finish?: (item: VideoItem, result: MediaResult, name: string) => Partial<VideoItem>) {
    if (running) return
    const queue = latest.current.filter((item): item is VideoItem & { probe: MediaProbe } => (item.status === "ready" || item.status === "failed") && Boolean(item.probe))
    if (!queue.length) return
    cancelled.current = false
    setRunning(true)
    setNotice(null)
    const worker = (engine.current ??= new MediaEngine())
    let done = 0
    let failed = 0
    try {
      for (const item of queue) {
        if (cancelled.current) break
        const planned = plan(item)
        if ("error" in planned) {
          failed++
          patch(item.id, { status: "failed", progress: 0, error: planned.error })
          continue
        }
        patch(item.id, { status: "working", progress: 0, stage: "reading", error: undefined, output: undefined, frames: undefined, path: undefined, keptOriginal: undefined, gif: undefined, edited: undefined })
        try {
          const result = await worker.run(item.file, planned.job, { onProgress: (progress) => patch(item.id, { progress: progress.value, stage: progress.stage }) })
          patch(item.id, { status: "done", progress: 1, stage: undefined, path: result.path, ...(finish ? finish(item, result, planned.name) : defaultFinish(item, result, planned.name)) })
          done++
        } catch (error) {
          if (error instanceof MediaCancelledError) {
            patch(item.id, { status: "ready", progress: 0, stage: undefined })
            break
          }
          failed++
          patch(item.id, { status: "failed", progress: 0, stage: undefined, error: error instanceof Error ? error.message : String(error) })
        }
      }
    } finally {
      // No worker is left running once a batch ends, however it ended.
      worker.dispose()
      setRunning(false)
    }
    if (cancelled.current) setNotice({ tone: "info", text: `Stopped. ${done} of ${queue.length} video${queue.length === 1 ? "" : "s"} finished; the rest are untouched.` })
    else if (failed) setNotice({ tone: "error", text: `${failed} video${failed === 1 ? "" : "s"} couldn’t be processed. The reason is shown next to ${failed === 1 ? "it" : "each"}.` })
  }

  function cancel() {
    cancelled.current = true
    engine.current?.dispose()
  }

  const finished = items.filter((item) => item.status === "done" && (item.output || item.frames?.length))

  /** Every finished file, frames included, as [file, name] pairs. */
  const outputs = finished.flatMap((item) => item.output ? [item.output] : (item.frames ?? []).map((frame) => frame.file))

  function download(file: File) {
    downloadPdfArtifact(file, file.name)
  }

  async function downloadZip(files: File[], zipName: string) {
    if (files.length === 1) return download(files[0])
    if (!files.length || zipping) return
    setZipping(true)
    try {
      const { default: JSZip } = await import("jszip")
      const zip = new JSZip()
      const names = uniqueNames(files.map((file) => file.name))
      // Video, audio and images are already compressed; storing them as they are is as small and much faster.
      files.forEach((file, index) => zip.file(names[index], file, { binary: true }))
      const blob = await zip.generateAsync({ type: "blob", compression: "STORE", mimeType: "application/zip" })
      downloadPdfArtifact(blob, zipName)
    } catch {
      setNotice({ tone: "error", text: "The ZIP couldn’t be made. Download the files one by one instead." })
    } finally {
      setZipping(false)
    }
  }

  const selected = items.find((item) => item.id === selectedId) ?? items[0] ?? null

  return { items, patch, add, remove, move, clear, reset, run, cancel, running, zipping, notice, caps, finished, outputs, download, downloadZip, selected, select: setSelectedId }
}

export type VideoBatch = ReturnType<typeof useVideoBatch>

function defaultFinish(item: VideoItem, result: MediaResult, name: string): Partial<VideoItem> {
  if (result.kind === "transcode") return { output: new File([result.blob], name, { type: result.blob.type }) }
  if (result.kind === "edit") return { output: new File([result.blob], name, { type: result.blob.type }), edited: { width: result.width, height: result.height, duration: result.duration, start: result.start, cut: result.cut } }
  if (result.kind === "concat") return { output: new File([result.blob], name, { type: result.blob.type }), edited: { width: result.width, height: result.height, duration: result.duration, start: 0, cut: "exact" } }
  if (result.kind === "gif") return { output: new File([result.blob], name, { type: "image/gif" }), gif: { frames: result.frames, width: result.width, height: result.height } }
  if (result.kind === "frames") {
    return { frames: result.frames.map((frame) => ({ time: frame.time, width: frame.width, height: frame.height, file: new File([frame.blob], frameName(item.file.name, frame.time, formatOf(frame.blob.type)), { type: frame.blob.type }) })) }
  }
  return {}
}

const formatOf = (type: string) => (type === "image/jpeg" ? "jpeg" : type === "image/webp" ? "webp" : "png")
