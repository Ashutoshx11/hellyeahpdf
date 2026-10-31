"use client"

import { useCallback, useEffect, useRef, useState } from "react"

import { documentError, validatePdfSources, type PdfJobRequest, type PdfRotation } from "@/lib/document-runtime/contracts"
import { downloadPdfArtifact } from "@/lib/document-runtime/exports/download"
import { PdfWorkerClient } from "@/lib/document-runtime/jobs/worker-client"
import { unlockOne } from "@/lib/document-runtime/jobs/unlock-sources"
import { usePasswordPrompt } from "@/components/document-preview/password-prompt"
import { useToolMemory } from "@/lib/workspace/tool-memory"

import { createRotateState, rotateSessionReducer, type RotateAction, type RotateSource } from "../model/rotate-session"

/** Owns one route's job lifecycle; the screen only renders state and invokes actions. */
export function useRotatePdf() {
  // A job cut short by leaving the page isn't remembered; its worker is gone.
  const [state, setState] = useToolMemory("rotate-pdf", createRotateState, { keep: (value) => ({ ...value, job: null, progress: null, source: value.source && (value.source.pageCount !== null || value.source.error) ? value.source : null }) })
  const stateRef = useRef(state)
  // Follows state restored after a reload; updates still commit to the ref first.
  useEffect(() => { stateRef.current = state }, [state])
  const clientRef = useRef<PdfWorkerClient | null>(null)
  const sessionIdRef = useRef("")
  const mountedRef = useRef(true)
  const [unlocking, setUnlocking] = useState(false)
  const { ask: askPassword, dialog: passwordDialog } = usePasswordPrompt()

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      clientRef.current?.dispose()
    }
  }, [])

  const update = useCallback((action: RotateAction) => {
    // Commit synchronously so a second browser event cannot mutate a locked selection.
    const next = rotateSessionReducer(stateRef.current, action)
    stateRef.current = next
    if (mountedRef.current) setState(next)
    return next
  }, [setState])

  function requestFor(source: RotateSource, operation: "pdf.inspect" | "pdf.rotate"): PdfJobRequest {
    if (!sessionIdRef.current) sessionIdRef.current = crypto.randomUUID()
    const base = {
      version: 1 as const, jobId: crypto.randomUUID(), sessionId: sessionIdRef.current,
      revision: stateRef.current.revision, sources: [{ id: source.id, file: source.file }],
    }
    return operation === "pdf.rotate" ? { ...base, operation, rotation: stateRef.current.angle } : { ...base, operation }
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
      if (result.operation === "pdf.inspect" && next.source?.error?.code === "PASSWORD_PROTECTED") await unlockSelected()
      if (result.operation === "pdf.rotate" && next.output?.jobId === result.jobId) {
        try { downloadPdfArtifact(next.output.blob, next.output.fileName) } catch {
          update({ type: "delivery-error", message: "The PDF is ready, but automatic download could not start. Use Download again below." })
        }
      }
    } catch (error) {
      if (mountedRef.current) update({ type: "failure", job: request, error: documentError(error) })
    }
  }

  /** Opens a locked selection, asking for a password only when an empty one doesn't work. */
  async function unlockSelected() {
    const source = stateRef.current.source
    const client = clientRef.current
    if (!source || !client) return
    setUnlocking(true)
    try {
      const opened = await unlockOne((job) => client.run(job), { id: source.id, file: source.file }, askPassword)
      if (opened && mountedRef.current) update({ type: "unlocked", id: source.id, file: opened.file, pageCount: opened.pageCount })
    } catch (error) {
      if (mountedRef.current) update({ type: "input-error", message: documentError(error).message })
    } finally {
      if (mountedRef.current) setUnlocking(false)
    }
  }

  async function selectFile(fileList: FileList | File[]) {
    if (stateRef.current.job) return
    const incoming = Array.from(fileList)
    if (!incoming.length) return
    const source: RotateSource = { id: crypto.randomUUID(), file: incoming[0], pageCount: null }
    try {
      validatePdfSources([source])
    } catch (error) {
      update({ type: "input-error", message: documentError(error).message })
      return
    }
    const next = update({ type: "select", source })
    await run(requestFor(next.source!, "pdf.inspect"))
    if (incoming.length > 1 && mountedRef.current && stateRef.current.source?.id === source.id && !stateRef.current.error) {
      update({ type: "input-error", message: "Rotate one PDF at a time. Only the first file was added." })
    }
  }

  function clear() {
    update({ type: "clear" })
  }

  function setAngle(angle: PdfRotation) {
    update({ type: "angle", angle })
  }

  function cancel() {
    const job = stateRef.current.job
    if (!job) return
    update({ type: "cancel", job })
    clientRef.current?.cancel()
  }

  function rotate() {
    const current = stateRef.current
    if (current.job || !current.source || current.source.pageCount === null) return
    void run(requestFor(current.source, "pdf.rotate"))
  }

  function retryReading() {
    const source = stateRef.current.source
    if (source && source.pageCount === null) void run(requestFor(source, "pdf.inspect"))
  }

  function downloadAgain() {
    const output = stateRef.current.output
    if (!output) return
    try { downloadPdfArtifact(output.blob, output.fileName) } catch {
      update({ type: "delivery-error", message: "The download could not start. Please try again." })
    }
  }

  const busy = state.job !== null || unlocking
  const unread = state.source !== null && state.source.pageCount === null
  const canRotate = !busy && state.source !== null && !unread
  const progress = state.progress
  const progressText = progress?.stage === "reading" ? "Reading PDF…"
    : progress?.stage === "transforming" ? (progress.completed ? `Rotated ${progress.completed} of ${progress.total} pages` : "Opening PDF…")
      : progress?.stage === "saving" ? "Writing rotated PDF…"
        : progress?.stage === "validating" ? "Checking rotated PDF…" : "Starting local PDF worker…"
  const progressPercent = progress?.total ? Math.round((progress.completed! / progress.total) * 100) : null

  return {
    state, busy, passwordDialog, unread, canRotate, progressText, progressPercent,
    selectFile, clear, setAngle, cancel, rotate, retryReading, downloadAgain,
  }
}
