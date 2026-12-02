"use client"

import * as React from "react"

import { downloadPdfArtifact } from "@/lib/document-runtime/exports/download"
import { detectMediaCapabilities } from "@/lib/media/capabilities"
import { MediaCancelledError } from "@/lib/media/model/errors"
import type { MediaCapabilities, MediaPath, MediaProbe, TimeRange } from "@/lib/media/model/types"
import { useToolMemory } from "@/lib/workspace/tool-memory"

import type { Notice } from "../components/audio-tool-ui"
import { analyseFile, AudioJob, type Report } from "../lib/pipeline"
import type { Analysis } from "@/lib/audio/analysis"

export type ClipStatus = "reading" | "ready" | "failed"

export type Clip = {
  id: string
  file: File
  status: ClipStatus
  progress: number
  probe?: MediaProbe
  analysis?: Analysis
  /** The part kept, seconds; the whole file when unset. */
  range?: TimeRange
  error?: string
}

export type ExportResult = { file: File; path: MediaPath; seconds: number }

export type ExportStage = Parameters<Report>[1]

/** Audio kept for after a reload only up to this much in total; bigger sets stay for the tab's life. */
const PERSIST_LIMIT = 256 * 1024 * 1024

type Options = {
  /** One file at a time: adding another replaces it. */
  single?: boolean
}

/**
 * Clips for the waveform tools: each is read (probe) and analysed (peaks, envelope, loudness) in the background,
 * one at a time; an export mixes and encodes them, with progress and cancel. Clips, their waveforms and the last
 * result are kept when the page is left and, when small enough, across reloads.
 */
export function useAudioClips(tool: string, { single = false }: Options = {}) {
  const [clips, setClips] = useToolMemory<Clip[]>(`audio-${tool}:clips`, [], {
    keep: (list) => list.map((clip) => (clip.status === "reading" ? { ...clip, progress: 0 } : clip)),
    persist: (list) => !list.some((clip) => clip.status === "reading") && list.reduce((sum, clip) => sum + clip.file.size, 0) <= PERSIST_LIMIT,
  })
  const [result, setResult] = useToolMemory<ExportResult | null>(`audio-${tool}:result`, null, {
    persist: (value) => !value || value.file.size <= PERSIST_LIMIT,
  })
  const [selectedId, setSelectedId] = React.useState<string | null>(null)
  const [exporting, setExporting] = React.useState<{ progress: number; stage: ExportStage } | null>(null)
  const [notice, setNotice] = React.useState<Notice | null>(null)
  const [caps, setCaps] = React.useState<MediaCapabilities | null>(null)
  const reader = React.useRef<AudioJob | null>(null)
  const reading = React.useRef(false)
  const exportJob = React.useRef<AudioJob | null>(null)
  const latest = React.useRef(clips)
  React.useEffect(() => { latest.current = clips })

  React.useEffect(() => {
    let live = true
    void detectMediaCapabilities().then((found) => { if (live) setCaps(found) })
    return () => { live = false }
  }, [])

  const patch = React.useCallback((id: string, change: Partial<Clip>) => {
    setClips((current) => current.map((clip) => (clip.id === id ? { ...clip, ...change } : clip)))
  }, [setClips])

  /** Reads and analyses each clip that needs it, one at a time, in one engine and one audio worker. */
  const readQueue = React.useCallback(async () => {
    if (reading.current) return
    reading.current = true
    const job = (reader.current = new AudioJob())
    try {
      for (;;) {
        const next = latest.current.find((clip) => clip.status === "reading")
        if (!next) break
        try {
          const probe = next.probe ?? (await job.engine.run(next.file, { kind: "probe" })).probe
          if (!probe.audio) {
            patch(next.id, { status: "failed", probe, error: probe.video ? "This video has no sound." : "This file has no audio track." })
            continue
          }
          patch(next.id, { probe })
          const analysis = await analyseFile(job, next.file, probe, (value) => patch(next.id, { progress: value }))
          // Still there? It may have been removed while it was read.
          if (latest.current.some((clip) => clip.id === next.id)) patch(next.id, { status: "ready", analysis, progress: 1 })
        } catch (error) {
          if (error instanceof MediaCancelledError || job.cancelled) break
          patch(next.id, { status: "failed", progress: 0, error: error instanceof Error ? error.message : String(error) })
        }
        await new Promise((resolve) => setTimeout(resolve, 0))
      }
    } finally {
      job.dispose()
      if (reader.current === job) reader.current = null
      reading.current = false
    }
  }, [patch])

  // Clips left mid-read (the page was left, or reloaded) are read again.
  React.useEffect(() => {
    if (clips.some((clip) => clip.status === "reading" || (clip.status === "ready" && !clip.analysis))) {
      setClips((current) => current.map((clip) => (clip.status === "ready" && !clip.analysis ? { ...clip, status: "reading" } : clip)))
      void readQueue()
    }
    // Only on mount: later additions start the queue themselves.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  React.useEffect(() => () => {
    reader.current?.dispose()
    exportJob.current?.dispose()
  }, [])

  const busy = exporting !== null

  function add(list: FileList | File[]) {
    if (busy) return
    const files = Array.from(list).filter((file) => file.size > 0)
    const empty = Array.from(list).length - files.length
    setNotice(empty ? { tone: "error", text: `${empty} empty file${empty === 1 ? " was" : "s were"} skipped.` } : null)
    const incoming = (single ? files.slice(0, 1) : files).map((file): Clip => ({ id: crypto.randomUUID(), file, status: "reading", progress: 0 }))
    if (!incoming.length) return
    if (single) {
      // A new recording replaces the old one, and stops it being read.
      reader.current?.dispose()
      latest.current = incoming
      setClips(incoming)
      setSelectedId(incoming[0].id)
    } else {
      latest.current = [...latest.current, ...incoming]
      setClips((current) => [...current, ...incoming])
      setSelectedId((current) => current ?? incoming[0].id)
    }
    setResult(null)
    // A replaced reader may still be stopping; start once it has.
    setTimeout(() => void readQueue(), 0)
  }

  function remove(id: string) {
    if (busy) return
    setClips((current) => current.filter((clip) => clip.id !== id))
    if (selectedId === id) setSelectedId(null)
    setResult(null)
  }

  function clear() {
    if (busy) return
    reader.current?.dispose()
    setClips([])
    setSelectedId(null)
    setNotice(null)
    setResult(null)
  }

  /** Moves a clip to another position in the merge order. */
  function move(id: string, to: number) {
    if (busy) return
    setClips((current) => {
      const from = current.findIndex((clip) => clip.id === id)
      if (from < 0 || to < 0 || to >= current.length || from === to) return current
      const next = [...current]
      const [clip] = next.splice(from, 1)
      next.splice(to, 0, clip)
      return next
    })
    setResult(null)
  }

  const setRange = React.useCallback((id: string, range: TimeRange) => {
    patch(id, { range })
    setResult(null)
  }, [patch, setResult])

  /** Runs one export: `work` reads, mixes and encodes; the hook keeps the progress, cancel and the result. */
  async function run(work: (job: AudioJob, report: Report) => Promise<ExportResult>) {
    if (busy) return
    setNotice(null)
    setResult(null)
    const job = (exportJob.current = new AudioJob())
    setExporting({ progress: 0, stage: "reading" })
    try {
      const made = await work(job, (progress, stage) => setExporting({ progress, stage }))
      setResult(made)
    } catch (error) {
      if (error instanceof MediaCancelledError || job.cancelled) setNotice({ tone: "info", text: "Stopped. Nothing was saved; your clips and settings are as they were." })
      else setNotice({ tone: "error", text: error instanceof Error ? error.message : String(error) })
    } finally {
      job.dispose()
      exportJob.current = null
      setExporting(null)
    }
  }

  function cancel() {
    exportJob.current?.dispose()
  }

  function download(file: File) {
    downloadPdfArtifact(file, file.name)
  }

  const selected = clips.find((clip) => clip.id === selectedId) ?? clips[0] ?? null
  const ready = clips.filter((clip): clip is Clip & { probe: MediaProbe; analysis: Analysis } => clip.status === "ready" && Boolean(clip.analysis && clip.probe))

  return { clips, ready, add, remove, clear, move, setRange, run, cancel, exporting, busy, notice, setNotice, caps, result, setResult, download, selected, select: setSelectedId }
}

export type AudioClips = ReturnType<typeof useAudioClips>
