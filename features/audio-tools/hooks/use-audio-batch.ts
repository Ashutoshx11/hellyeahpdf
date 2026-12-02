"use client"

import * as React from "react"

import { downloadPdfArtifact } from "@/lib/document-runtime/exports/download"
import { detectMediaCapabilities } from "@/lib/media/capabilities"
import { MediaEngine } from "@/lib/media/engine"
import { MediaCancelledError } from "@/lib/media/model/errors"
import { uniqueNames } from "@/lib/media/model/formats"
import type { MediaCapabilities, MediaPath, MediaProbe, MediaStage } from "@/lib/media/model/types"
import { useToolMemory } from "@/lib/workspace/tool-memory"

import { AudioJob, type Report } from "../lib/pipeline"
import type { Notice } from "../components/audio-tool-ui"

export type ItemStatus = "probing" | "ready" | "working" | "done" | "failed"

export type AudioItem = {
  id: string
  file: File
  status: ItemStatus
  /** 0–1 for the whole file. */
  progress: number
  stage?: MediaStage | "analysing" | "mixing" | "encoding"
  probe?: MediaProbe
  output?: File
  path?: MediaPath
  /** The result was bigger in the same format, so the original is kept. */
  keptOriginal?: boolean
  /** Level change made by normalising, dB. */
  gain?: number
  error?: string
}

/** Audio kept for after a reload only up to this much in total; bigger sets stay for the tab's life. */
const PERSIST_LIMIT = 256 * 1024 * 1024

const itemBytes = (item: AudioItem) => item.file.size + (item.output && item.output !== item.file ? item.output.size : 0)

export type Process = (item: AudioItem & { probe: MediaProbe }, job: AudioJob, report: Report) => Promise<Partial<AudioItem>>

/** Files, probing, the run over them, cancel and downloads, for the batch audio tools. */
export function useAudioBatch(tool: string) {
  const [items, setItems] = useToolMemory<AudioItem[]>(`audio-${tool}:items`, [], {
    keep: (list) => list.map((item) => (item.status === "working" ? { ...item, status: "ready", progress: 0, stage: undefined } : item)),
    persist: (list) => !list.some((item) => item.status === "working" || item.status === "probing") && list.reduce((sum, item) => sum + itemBytes(item), 0) <= PERSIST_LIMIT,
  })
  const [selectedId, setSelectedId] = React.useState<string | null>(null)
  const [running, setRunning] = React.useState(false)
  const [zipping, setZipping] = React.useState(false)
  const [notice, setNotice] = React.useState<Notice | null>(null)
  const [caps, setCaps] = React.useState<MediaCapabilities | null>(null)
  const job = React.useRef<AudioJob | null>(null)
  const prober = React.useRef<MediaEngine | null>(null)
  const probing = React.useRef(false)
  const cancelled = React.useRef(false)
  const latest = React.useRef(items)
  React.useEffect(() => { latest.current = items })

  React.useEffect(() => {
    let live = true
    void detectMediaCapabilities().then((found) => { if (live) setCaps(found) })
    return () => { live = false }
  }, [])

  const patch = React.useCallback((id: string, change: Partial<AudioItem>) => {
    setItems((current) => current.map((item) => (item.id === id ? { ...item, ...change } : item)))
  }, [setItems])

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
          if (!probe.audio) patch(next.id, { status: "failed", probe, progress: 0, stage: undefined, error: probe.video ? "This video has no sound." : "This file has no audio track." })
          else patch(next.id, { status: "ready", probe, progress: 0, stage: undefined })
        } catch (error) {
          if (error instanceof MediaCancelledError) break
          patch(next.id, { status: "failed", progress: 0, stage: undefined, error: error instanceof Error ? error.message : String(error) })
        }
        await new Promise((resolve) => setTimeout(resolve, 0))
      }
    } finally {
      worker.dispose()
      probing.current = false
    }
  }, [patch])

  React.useEffect(() => {
    if (items.some((item) => item.status === "probing" || (item.status === "ready" && !item.probe))) {
      setItems((current) => current.map((item) => (item.status === "ready" && !item.probe ? { ...item, status: "probing" } : item)))
      void probeQueue()
    }
    // Only on mount: later additions start the queue themselves.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Leaving the page stops every worker, even mid-job.
  React.useEffect(() => () => {
    job.current?.dispose()
    prober.current?.dispose()
  }, [])

  function add(list: FileList | File[]) {
    if (running) return
    const incoming = Array.from(list).filter((file) => file.size > 0).map((file): AudioItem => ({ id: crypto.randomUUID(), file, status: "probing", progress: 0 }))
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

  function clear() {
    if (running) return
    prober.current?.dispose()
    setItems([])
    setSelectedId(null)
    setNotice(null)
  }

  /** Settings changed: earlier results no longer match them. */
  const reset = React.useCallback(() => {
    setNotice(null)
    setItems((current) => current.map((item) => (item.status === "done" || (item.status === "failed" && item.probe?.audio))
      ? { ...item, status: "ready", progress: 0, output: undefined, path: undefined, keptOriginal: undefined, gain: undefined, error: undefined }
      : item))
  }, [setItems])

  async function run(process: Process) {
    if (running) return
    const queue = latest.current.filter((item): item is AudioItem & { probe: MediaProbe } => (item.status === "ready" || item.status === "failed") && Boolean(item.probe?.audio))
    if (!queue.length) return
    cancelled.current = false
    setRunning(true)
    setNotice(null)
    const current = (job.current = new AudioJob())
    let done = 0
    let failed = 0
    try {
      for (const item of queue) {
        if (cancelled.current) break
        patch(item.id, { status: "working", progress: 0, stage: "reading", error: undefined, output: undefined, path: undefined, keptOriginal: undefined, gain: undefined })
        try {
          const change = await process(item, current, (value, stage) => patch(item.id, { progress: value, stage }))
          patch(item.id, { status: "done", progress: 1, stage: undefined, ...change })
          done++
        } catch (error) {
          if (error instanceof MediaCancelledError || cancelled.current) {
            patch(item.id, { status: "ready", progress: 0, stage: undefined })
            break
          }
          failed++
          patch(item.id, { status: "failed", progress: 0, stage: undefined, error: error instanceof Error ? error.message : String(error) })
        }
      }
    } finally {
      current.dispose()
      job.current = null
      setRunning(false)
    }
    if (cancelled.current) setNotice({ tone: "info", text: `Stopped. ${done} of ${queue.length} file${queue.length === 1 ? "" : "s"} finished; the rest are untouched.` })
    else if (failed) setNotice({ tone: "error", text: `${failed} file${failed === 1 ? "" : "s"} couldn’t be processed. The reason is shown next to ${failed === 1 ? "it" : "each"}.` })
  }

  function cancel() {
    cancelled.current = true
    job.current?.dispose()
  }

  const finished = items.filter((item) => item.status === "done" && item.output)
  const outputs = finished.map((item) => item.output!)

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
      // Audio is already compressed (or is WAV, which zips poorly and slowly); stored as it is.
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

  return { items, patch, add, remove, clear, reset, run, cancel, running, zipping, notice, caps, finished, outputs, download, downloadZip, selected, select: setSelectedId }
}

export type AudioBatch = ReturnType<typeof useAudioBatch>
