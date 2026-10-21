"use client"

import { useCallback, useEffect, useRef, useState } from "react"

import { documentError, validatePdfSources, type PdfJobRequest, type PdfOperation } from "@/lib/document-runtime/contracts"
import { downloadPdfArtifact } from "@/lib/document-runtime/exports/download"
import { PdfWorkerClient } from "@/lib/document-runtime/jobs/worker-client"

import { createMergeState, mergeSessionReducer, type MergeAction, type MergeSource } from "../model/merge-session"

/** Owns one route's job lifecycle; the screen only renders state and invokes actions. */
export function useMergePdfs() {
  const [state, setState] = useState(createMergeState)
  const stateRef = useRef(state)
  const clientRef = useRef<PdfWorkerClient | null>(null)
  const sessionIdRef = useRef("")
  const mountedRef = useRef(true)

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
  }, [])

  function requestFor(operation: Exclude<PdfOperation, "pdf.rotate">, sources: MergeSource[]): PdfJobRequest {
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
      if (result.operation === "pdf.merge" && next.output?.jobId === result.jobId) {
        try { downloadPdfArtifact(next.output.blob, next.output.fileName) } catch {
          update({ type: "delivery-error", message: "The PDF is ready, but automatic download could not start. Use Download again below." })
        }
      }
    } catch (error) {
      if (mountedRef.current) update({ type: "failure", job: request, error: documentError(error) })
    }
  }

  function addFiles(fileList: FileList | File[]) {
    if (stateRef.current.job) return
    const incoming = Array.from(fileList)
    if (!incoming.length) return
    const sources: MergeSource[] = incoming.map((file) => ({ id: crypto.randomUUID(), file, pageCount: null }))
    try {
      // Apply count and aggregate byte limits before reading any PDF bytes.
      validatePdfSources([...stateRef.current.sources, ...sources])
      const next = update({ type: "add", sources })
      void run(requestFor("pdf.inspect", next.sources.filter((source) => source.pageCount === null)))
    } catch (error) {
      update({ type: "input-error", message: documentError(error).message })
    }
  }

  function cancel() {
    const job = stateRef.current.job
    if (!job) return
    update({ type: "cancel", job })
    clientRef.current?.cancel()
  }

  function merge() {
    const current = stateRef.current
    if (current.job || current.sources.length < 2 || current.sources.some((source) => source.pageCount === null)) return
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

  function downloadAgain() {
    const output = stateRef.current.output
    if (!output) return
    try { downloadPdfArtifact(output.blob, output.fileName) } catch {
      update({ type: "delivery-error", message: "The download could not start. Please try again." })
    }
  }

  const busy = state.job !== null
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
    state, busy, unreadCount, totalPages, totalSize, canMerge, progressText, progressPercent,
    addFiles, cancel, merge, retryReading, moveSource, removeSource, downloadAgain,
  }
}
