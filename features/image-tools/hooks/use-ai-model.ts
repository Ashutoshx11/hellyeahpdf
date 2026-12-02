"use client"

import * as React from "react"

import { AiEngine } from "../lib/ai-engine"
import { knownUrls, modelFor, planFor, type AiPlan } from "../lib/ai-plan"
import { canKeepFiles, DownloadCancelled, downloadFiles, hasFile, missingFiles, pruneFiles, removeFiles } from "../lib/model-store"
import { AI_TOOLS, type AiTool, type Backend, type RemoteFile } from "../model/ai-models"

export type ModelState =
  | { status: "checking" }
  /** Not on this device yet: `bytes` is what the download would fetch; `engine` when that includes the runtime. */
  | { status: "missing"; bytes: number; engine: boolean; notice?: string }
  | { status: "downloading"; loaded: number; total: number }
  | { status: "ready" }
  | { status: "error"; message: string; bytes: number; engine: boolean }

/**
 * An AI tool's model: whether it's on this device, the one-time download (with progress and cancel), and the
 * engine that runs it. Leaving the tool cancels a download and stops the engine.
 */
export function useAiModel(tool: AiTool) {
  const [plan, setPlan] = React.useState<AiPlan | null>(null)
  const [state, setState] = React.useState<ModelState>({ status: "checking" })
  /** What the model actually ran on, once it has run. */
  const [backend, setBackend] = React.useState<Backend | null>(null)
  const [persistent, setPersistent] = React.useState(true)
  const abort = React.useRef<AbortController | null>(null)
  const engine = React.useRef<AiEngine | null>(null)

  React.useEffect(() => {
    let live = true
    void (async () => {
      const found = await planFor(tool)
      // Older models or runtimes left from a previous version are deleted.
      await pruneFiles(knownUrls()).catch(() => undefined)
      const missing = await missingFiles(found.files)
      const keeps = await canKeepFiles()
      if (!live) return
      setPlan(found)
      setPersistent(keeps)
      setState(missing.length ? missingState(missing, found) : { status: "ready" })
    })().catch(() => { if (live) setState({ status: "error", message: "This browser can’t run the model.", bytes: 0, engine: false }) })
    return () => {
      live = false
      abort.current?.abort()
      engine.current?.dispose()
      engine.current = null
    }
  }, [tool])

  async function download() {
    if (!plan || state.status === "downloading") return
    const controller = new AbortController()
    abort.current = controller
    const missing = await missingFiles(plan.files)
    const total = missing.reduce((sum, file) => sum + file.bytes, 0)
    setState({ status: "downloading", loaded: 0, total })
    try {
      await downloadFiles(missing, (loaded, all) => setState({ status: "downloading", loaded, total: all }), controller.signal)
      // Asks the browser not to evict the model when space runs low; it may say no, which is fine.
      void navigator.storage?.persist?.().catch(() => undefined)
      setState({ status: "ready" })
    } catch (error) {
      // Files that finished before a cancel or failure are kept; the prompt shows what's still left.
      const left = missingState(await missingFiles(plan.files), plan)
      if (controller.signal.aborted || error instanceof DownloadCancelled) {
        setState({ ...left, notice: "Download cancelled. Nothing half-downloaded was saved." })
      } else {
        setState({ status: "error", message: error instanceof Error ? error.message : String(error), bytes: left.bytes, engine: left.engine })
      }
    } finally {
      if (abort.current === controller) abort.current = null
    }
  }

  function cancelDownload() {
    abort.current?.abort()
  }

  /** Deletes this tool's model, and the runtime too when no other AI tool still needs it. */
  async function remove() {
    if (!plan) return
    engine.current?.dispose()
    engine.current = null
    const others = await Promise.all(AI_TOOLS.filter((other) => other !== tool).map((other) => hasFile(modelFor(other).url)))
    const urls = [plan.model.url, ...(others.some(Boolean) ? [] : [plan.runtime.script.url, plan.runtime.glue.url, plan.runtime.wasm.url])]
    await removeFiles(urls)
    setBackend(null)
    setState({ ...missingState(await missingFiles(plan.files), plan), notice: "Removed from this device." })
  }

  /** The engine for runs; created on first use and kept until the tool is left. */
  const getEngine = React.useCallback(() => {
    if (!plan) throw new Error("The model isn’t ready.")
    engine.current ??= new AiEngine(plan, setBackend)
    return engine.current
  }, [plan])

  return { plan, state, backend, persistent, download, cancelDownload, remove, getEngine }
}

export type AiModelHandle = ReturnType<typeof useAiModel>

function missingState(missing: RemoteFile[], plan: AiPlan) {
  return { status: "missing" as const, bytes: missing.reduce((sum, file) => sum + file.bytes, 0), engine: missing.some((file) => file.url !== plan.model.url) }
}
