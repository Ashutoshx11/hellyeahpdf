/**
 * The page's side of an AI tool: one worker holding one model session, kept between runs (loading a model
 * takes seconds) and terminated to cancel or when the tool is left. Nothing here touches browser APIs until
 * it's called.
 */

import type { AiJob, AiResult } from "../model/ai-jobs.ts"
import type { Backend } from "../model/ai-models.ts"
import type { AiPlan } from "./ai-plan.ts"
import type { AiReply, AiRequest } from "./ai-protocol.ts"
import { CancelledError } from "./engine.ts"
import { readFile } from "./model-store.ts"

type Pending = { id: string; resolve: (result: AiResult) => void; reject: (error: Error) => void; onProgress: (value: number) => void }

export class AiEngine {
  private worker: Worker | null = null
  private loading: Promise<Backend> | null = null
  private rejectLoad: ((error: Error) => void) | null = null
  private pending: Pending | null = null
  /** Bumped by dispose, so a load that was reading files when cancelled doesn't start a worker afterwards. */
  private generation = 0
  private readonly plan: AiPlan
  private readonly onBackend: (backend: Backend) => void

  constructor(plan: AiPlan, onBackend: (backend: Backend) => void = () => {}) {
    this.plan = plan
    this.onBackend = onBackend
  }

  /** Runs one image; the first call starts the worker and loads the model. */
  async run(file: Blob, job: AiJob, onProgress: (value: number) => void = () => {}): Promise<AiResult> {
    if (this.pending) throw new Error("The AI engine is busy.")
    onProgress(0.01)
    await this.load()
    const worker = this.worker
    if (!worker) throw new CancelledError()
    return new Promise<AiResult>((resolve, reject) => {
      const id = crypto.randomUUID()
      this.pending = { id, resolve, reject, onProgress }
      worker.postMessage({ type: "run", id, file, job } satisfies AiRequest)
    })
  }

  private load() {
    this.loading ??= (async () => {
      const generation = this.generation
      // Read before starting the worker, so a missing file fails without spinning one up.
      const [script, glue, wasm, model] = await Promise.all([this.plan.runtime.script, this.plan.runtime.glue, this.plan.runtime.wasm, this.plan.model].map(readFile))
      if (generation !== this.generation) throw new CancelledError()
      const worker = this.start()
      return new Promise<Backend>((resolve, reject) => {
        this.rejectLoad = reject
        worker.addEventListener("message", (event: MessageEvent<AiReply>) => {
          if (event.data.type === "loaded") {
            this.rejectLoad = null
            this.onBackend(event.data.backend)
            resolve(event.data.backend)
          } else if (event.data.type === "load-error") {
            this.rejectLoad = null
            this.stopWorker()
            reject(new Error(event.data.message))
          }
        })
        const request: AiRequest = { type: "load", tool: this.plan.tool, model, runtime: { script, glue, wasm }, backend: this.plan.backend }
        worker.postMessage(request, [model, script, glue, wasm])
      })
    })()
    // A failed or cancelled load is tried again from scratch next time.
    this.loading.catch(() => { this.loading = null })
    return this.loading
  }

  private start() {
    const worker = new Worker(new URL("./ai.worker.ts", import.meta.url), { type: "module", name: `hellyeah-ai-${this.plan.tool}` })
    this.worker = worker
    worker.addEventListener("message", (event: MessageEvent<AiReply>) => {
      const reply = event.data
      const pending = this.pending
      if (!("id" in reply) || !pending || reply.id !== pending.id) return
      if (reply.type === "progress") return pending.onProgress(reply.value)
      this.pending = null
      if (reply.type === "done") pending.resolve(reply.result)
      else pending.reject(new Error(reply.message))
    })
    worker.addEventListener("error", (event) => {
      event.preventDefault()
      const pending = this.pending
      const rejectLoad = this.rejectLoad
      this.stopWorker()
      const error = new Error("The AI engine stopped unexpectedly, probably out of memory. Try a smaller image or close other tabs.")
      pending?.reject(error)
      rejectLoad?.(error)
    })
    return worker
  }

  private stopWorker() {
    this.worker?.terminate()
    this.worker = null
    this.pending = null
    this.loading = null
    this.rejectLoad = null
  }

  /** Stops now, freeing the model and every buffer. A run or load in progress rejects with CancelledError. */
  dispose() {
    this.generation++
    const pending = this.pending
    const rejectLoad = this.rejectLoad
    this.stopWorker()
    pending?.reject(new CancelledError())
    rejectLoad?.(new CancelledError())
  }
}
