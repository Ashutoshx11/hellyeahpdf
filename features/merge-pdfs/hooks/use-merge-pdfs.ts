"use client"

import { useCallback, useEffect, useRef, useState } from "react"

import { acceptSources, documentError, validatePdfSources, type PdfJobRequest } from "@/lib/document-runtime/contracts"
import { downloadPdfArtifact } from "@/lib/document-runtime/exports/download"
import { PdfWorkerClient } from "@/lib/document-runtime/jobs/worker-client"
import { unlockOne } from "@/lib/document-runtime/jobs/unlock-sources"
import { usePasswordPrompt } from "@/components/document-preview/password-prompt"
import { useToolMemory } from "@/lib/workspace/tool-memory"

import { createMergeState, mergeSessionReducer, type MergeAction, type MergeSource } from "../model/merge-session"

/** Owns one route's job lifecycle; the screen only renders state and invokes actions. */
export function useMergePdfs() {
  // A job or inspection cut short by leaving the page isn't remembered; its worker is gone.
  const [state, setState] = useToolMemory("merge-pdfs", createMergeState, { keep: (value) => ({ ...value, job: null, progress: null, sources: value.sources.filter((source) => source.pageCount !== null || source.error) }) })
  const stateRef = useRef(state)
  // Follows state restored after a reload; updates still commit to the ref first.
  useEffect(() => { stateRef.current = state }, [state])
  const clientRef = useRef<PdfWorkerClient | null>(null)
  const sessionIdRef = useRef("")
  const mountedRef = useRef(true)
  const unlockingRef = useRef(false)
  const [unlocking, setUnlocking] = useState(false)
  const { ask: askPassword, dialog: passwordDialog } = usePasswordPrompt()

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      clientRef.current?.dispose()
    }
  }, [])

  const update = useCallback((action: MergeAction) => {
    // Commit synchronously so a second browser event cannot mutate a locked list.
    const next = mergeSessionReducer(stateRef.current, action)
    stateRef.current = next
    if (mountedRef.current) setState(next)
    return next
  }, [setState])

  function requestFor(operation: "pdf.inspect" | "pdf.merge", sources: MergeSource[]): PdfJobRequest {
    if (!sessionIdRef.current) sessionIdRef.current = crypto.randomUUID()
    return {
      version: 1, operation, jobId: crypto.randomUUID(), sessionId: sessionIdRef.current,
      revision: stateRef.current.revision,
      sources: sources.map(({ id, file }) => ({ id, file })),
    }
  }

  async function run(request: PdfJobRequest) {
    if (stateRef.current.job) return
    update({ type: "start", request })
    if (!clientRef.current) clientRef.current = new PdfWorkerClient()
    try {
      const result = await clientRef.current.run(request, (event) => {
        if (mountedRef.current) update({ type: "progress", event })
      })
      if (!mountedRef.current) return
      const next = update({ type: "complete", event: result })
      if (result.operation === "pdf.inspect") await unlockLocked()
      if (result.operation === "pdf.merge" && next.output?.jobId === result.jobId) {
        try { downloadPdfArtifact(next.output.blob, next.output.fileName) } catch {
          update({ type: "delivery-error", message: "The PDF is ready, but automatic download could not start. Use Download again below." })
        }
      }
    } catch (error) {
      if (mountedRef.current) update({ type: "failure", job: request, error: documentError(error) })
    }
  }

  /** Opens locked sources one at a time, asking for a password only when an empty one doesn't work. */
  async function unlockLocked() {
    const client = clientRef.current
    if (!client || unlockingRef.current) return
    unlockingRef.current = true
    setUnlocking(true)
    try {
      for (const source of stateRef.current.sources.filter((item) => item.error?.code === "PASSWORD_PROTECTED")) {
        try {
          const opened = await unlockOne((job) => client.run(job), { id: source.id, file: source.file }, askPassword)
          if (opened && mountedRef.current) update({ type: "unlocked", id: source.id, file: opened.file, pageCount: opened.pageCount })
        } catch (error) {
          if (mountedRef.current) update({ type: "input-error", message: documentError(error).message })
        }
      }
    } finally {
      unlockingRef.current = false
      if (mountedRef.current) setUnlocking(false)
    }
  }

  function addFiles(fileList: FileList | File[]) {
    if (stateRef.current.job || unlockingRef.current) return
    const incoming = Array.from(fileList)
    if (!incoming.length) return
    const sources: MergeSource[] = incoming.map((file) => ({ id: crypto.randomUUID(), file, pageCount: null }))
    // Apply count and aggregate byte limits before reading any PDF bytes. A bad file is named and left out.
    const { accepted, rejected } = acceptSources(stateRef.current.sources, sources, validatePdfSources)
    if (!accepted.length) {
      update({ type: "input-error", message: rejected ?? "" })
      return
    }
    const next = update({ type: "add", sources: accepted, rejected })
    void run(requestFor("pdf.inspect", next.sources.filter((source) => source.pageCount === null)))
  }

  function cancel() {
    const job = stateRef.current.job
    if (!job) return
    update({ type: "cancel", job })
    clientRef.current?.cancel()
  }

  function merge() {
    const current = stateRef.current
    if (current.job || unlockingRef.current || current.sources.length < 2 || current.sources.some((source) => source.pageCount === null)) return
    void run(requestFor("pdf.merge", current.sources))
  }

  function retryReading() {
    void run(requestFor("pdf.inspect", stateRef.current.sources.filter((source) => source.pageCount === null)))
  }

  function moveSource(id: string, direction: -1 | 1) {
    update({ type: "move", id, direction })
  }

  function removeSource(id: string) {
    update({ type: "remove", id })
  }

  /** "Start over": every file goes, along with the result made from them. */
  function clearAll() {
    for (const source of stateRef.current.sources) update({ type: "remove", id: source.id })
  }

  function downloadAgain() {
    const output = stateRef.current.output
    if (!output) return
    try { downloadPdfArtifact(output.blob, output.fileName) } catch {
      update({ type: "delivery-error", message: "The download could not start. Please try again." })
    }
  }

  const busy = state.job !== null || unlocking
  const unreadCount = state.sources.filter((source) => source.pageCount === null).length
  const totalPages = state.sources.reduce((sum, source) => sum + (source.pageCount ?? 0), 0)
  const totalSize = state.sources.reduce((sum, source) => sum + source.file.size, 0)
  const canMerge = !busy && state.sources.length >= 2 && unreadCount === 0
  const progress = state.progress
  const progressText = progress?.stage === "reading" ? (progress.completed ? `Read ${progress.completed} of ${progress.total} PDFs` : "Reading PDFs…")
    : progress?.stage === "merging" ? (progress.completed ? `Merged ${progress.completed} of ${progress.total} files` : "Opening PDFs for merge…")
      : progress?.stage === "saving" ? "Writing merged PDF…"
        : progress?.stage === "validating" ? "Checking merged PDF…" : "Starting local PDF worker…"
  const progressPercent = progress?.total ? Math.round((progress.completed! / progress.total) * 100) : null

  return {
    state, busy, passwordDialog, unreadCount, totalPages, totalSize, canMerge, progressText, progressPercent,
    addFiles, cancel, merge, retryReading, moveSource, removeSource, clearAll, downloadAgain,
  }
}
