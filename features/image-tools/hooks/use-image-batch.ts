"use client"

import * as React from "react"

import { downloadPdfArtifact } from "@/lib/document-runtime/exports/download"
import { useToolMemory } from "@/lib/workspace/tool-memory"

import { CancelledError, detectEncoders, ImageEngine } from "../lib/engine"
import { outputName, uniqueNames, type OutputFormat, type SniffedFormat } from "../model/formats"
import type { RelativeRect, Size } from "../model/geometry"
import { STAGE_PROGRESS, suffixFor, type ImageJob, type JobResult, type ToolKind } from "../model/jobs"
import type { MetadataReport } from "../model/metadata"

export type ItemStatus = "ready" | "working" | "done" | "failed"

export type ImageItem = {
  id: string
  file: File
  status: ItemStatus
  /** 0–1 for the file being worked on. */
  progress: number
  output?: File
  result?: Omit<JobResult, "blob">
  error?: string
  /** Remove metadata: what the file carries, read when it's added. */
  metadata?: MetadataReport
  /** Crop: a box placed by hand, as fractions of the image. */
  crop?: RelativeRect
  /** AI tools: the image's size and real format, read when it's added. */
  size?: Size
  format?: SniffedFormat
}

/** Runs one job on one file; `dispose` stops it at once. The image engine by default, an AI engine for AI tools. */
export type BatchRunner<J> = {
  run: (file: Blob, job: J, onProgress: (value: number) => void) => Promise<JobResult>
  dispose: () => void
}

export type BatchOptions<J> = {
  /** Looks at a file as it's added, such as reading its metadata. */
  prepare?: (file: File) => Promise<Partial<ImageItem>>
  /** Supplies the runner for a batch. AI tools keep theirs between batches (loading a model takes seconds). */
  runner?: () => BatchRunner<J>
}

function imageRunner(): BatchRunner<ImageJob> {
  const engine = new ImageEngine()
  return { run: (file, job, onProgress) => engine.run(file, job, (stage) => onProgress(STAGE_PROGRESS[stage])), dispose: () => engine.dispose() }
}

/** What a finished batch says, for the aside's status line. */
export type BatchNotice = { tone: "info" | "error"; text: string }

/** Files, the run over them, cancel and downloads, shared by every image tool. */
export function useImageBatch<J = ImageJob>(tool: ToolKind, { prepare, runner }: BatchOptions<J> = {}) {
  // An image interrupted by leaving the page is ready to run again on return.
  const [items, setItems] = useToolMemory<ImageItem[]>(`image-${tool}:items`, [], {
    keep: (list) => list.map((item) => (item.status === "working" ? { ...item, status: "ready", progress: 0 } : item)),
    // Saved for after a reload only between runs: during one, every progress update would copy every image.
    persist: (list) => !list.some((item) => item.status === "working"),
  })
  const [running, setRunning] = React.useState(false)
  const [zipping, setZipping] = React.useState(false)
  const [notice, setNotice] = React.useState<BatchNotice | null>(null)
  const [encodable, setEncodable] = React.useState<ReadonlySet<OutputFormat>>(() => new Set(["jpeg", "png", "webp"]))
  const [encodersKnown, setEncodersKnown] = React.useState(false)
  const engine = React.useRef<BatchRunner<J> | null>(null)
  const cancelled = React.useRef(false)
  const latest = React.useRef(items)
  React.useEffect(() => { latest.current = items })

  React.useEffect(() => {
    let live = true
    void detectEncoders().then((found) => { if (live) { setEncodable(found); setEncodersKnown(true) } })
    return () => { live = false }
  }, [])
  // Leaving the page stops the worker, even mid-batch.
  React.useEffect(() => () => engine.current?.dispose(), [])

  const patch = React.useCallback((id: string, change: Partial<ImageItem>) => {
    setItems((current) => current.map((item) => (item.id === id ? { ...item, ...change } : item)))
  }, [setItems])

  async function add(list: FileList | File[]) {
    if (running) return
    const incoming = Array.from(list).filter((file) => file.size > 0).map((file): ImageItem => ({ id: crypto.randomUUID(), file, status: "ready", progress: 0 }))
    const empty = Array.from(list).length - incoming.length
    setNotice(empty ? { tone: "error", text: `${empty} empty file${empty === 1 ? " was" : "s were"} skipped.` } : null)
    if (!incoming.length) return
    setItems((current) => [...current, ...incoming])
    if (!prepare) return
    // Read them all, then update once.
    const prepared = new Map<string, Partial<ImageItem>>()
    for (const item of incoming) prepared.set(item.id, await prepare(item.file).catch(() => ({})))
    setItems((current) => current.map((item) => (prepared.has(item.id) ? { ...item, ...prepared.get(item.id) } : item)))
  }

  function remove(id: string) {
    if (!running) setItems((current) => current.filter((item) => item.id !== id))
  }

  function clear() {
    if (running) return
    setItems([])
    setNotice(null)
  }

  /** Settings changed: earlier results no longer match them. */
  const reset = React.useCallback(() => {
    setNotice(null)
    setItems((current) => current.some((item) => item.status !== "ready")
      ? current.map((item) => ({ ...item, status: "ready", progress: 0, output: undefined, result: undefined, error: undefined }))
      : current)
  }, [setItems])

  /** Runs every image that isn't done yet, one at a time. */
  async function run(jobFor: (item: ImageItem) => J) {
    if (running) return
    const queue = latest.current.filter((item) => item.status !== "done")
    if (!queue.length) return
    cancelled.current = false
    setRunning(true)
    setNotice(null)
    const worker = runner ? runner() : (engine.current ??= imageRunner() as unknown as BatchRunner<J>)
    engine.current = worker
    let done = 0
    let failed = 0
    try {
      for (const item of queue) {
        if (cancelled.current) break
        patch(item.id, { status: "working", progress: 0.02, error: undefined, output: undefined, result: undefined })
        try {
          const { blob, ...result } = await worker.run(item.file, jobFor(item), (progress) => patch(item.id, { progress: Math.max(0.02, progress) }))
          const name = result.keptOriginal || result.format === "unknown" || !isOutput(result.format)
            ? item.file.name
            : outputName(item.file.name, suffixFor(tool, result.input, result.format), result.format)
          patch(item.id, { status: "done", progress: 1, output: new File([blob], name, { type: blob.type }), result })
          done++
        } catch (error) {
          if (error instanceof CancelledError) {
            patch(item.id, { status: "ready", progress: 0 })
            break
          }
          failed++
          patch(item.id, { status: "failed", progress: 0, error: error instanceof Error ? error.message : String(error) })
        }
      }
    } finally {
      // No image worker is left running once a batch ends, however it ended. An AI engine stays until the
      // tool is left (its owner disposes it then), so the next batch doesn't load the model again.
      if (!runner) worker.dispose()
      setRunning(false)
    }
    if (cancelled.current) setNotice({ tone: "info", text: `Stopped. ${done} of ${queue.length} image${queue.length === 1 ? "" : "s"} finished; the rest are untouched.` })
    else if (failed) setNotice({ tone: "error", text: `${failed} image${failed === 1 ? "" : "s"} couldn’t be processed. The reason is shown next to ${failed === 1 ? "it" : "each"}.` })
  }

  function cancel() {
    cancelled.current = true
    engine.current?.dispose()
  }

  const finished = items.filter((item) => item.status === "done" && item.output)

  function download(item: ImageItem) {
    if (item.output) downloadPdfArtifact(item.output, item.output.name)
  }

  async function downloadAll(zipName: string) {
    if (finished.length === 1) return download(finished[0])
    if (!finished.length || zipping) return
    setZipping(true)
    try {
      const { default: JSZip } = await import("jszip")
      const zip = new JSZip()
      const names = uniqueNames(finished.map((item) => item.output!.name))
      // Images are already compressed; storing them as they are is as small and much faster.
      finished.forEach((item, index) => zip.file(names[index], item.output!, { binary: true }))
      const blob = await zip.generateAsync({ type: "blob", compression: "STORE", mimeType: "application/zip" })
      downloadPdfArtifact(blob, zipName)
    } catch {
      setNotice({ tone: "error", text: "The ZIP couldn’t be made. Download the images one by one instead." })
    } finally {
      setZipping(false)
    }
  }

  return { items, setItems, patch, add, remove, clear, reset, run, cancel, running, zipping, notice, encodable, encodersKnown, finished, download, downloadAll }
}

/** What the shared panels use; `run` stays with the page, which knows its job type. */
export type ImageBatch = Omit<ReturnType<typeof useImageBatch>, "run">

const isOutput = (format: string): format is OutputFormat => format === "jpeg" || format === "png" || format === "webp" || format === "avif"
