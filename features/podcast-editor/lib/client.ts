/**
 * The page's side of the podcast worker, and the steps built on it: reading a recording into it through the media
 * engine (a piece at a time), and mixing stretches of the episode out of it.
 */

import { alignedChunks } from "@/lib/audio/chunks"
import { MediaEngine } from "@/lib/media/engine"
import { MediaCancelledError, MediaJobError } from "@/lib/media/model/errors"
import type { MediaProgress } from "@/lib/media/model/types"

import { PROJECT_RATE } from "../model/document"
import { pcmBudgetError, pcmBytes } from "../model/episode-tools"
import type { MixPlan } from "../model/mix"
import type { AssetAnalysis, MixOutput, PodcastReply, PodcastRequest } from "./protocol"

type Body = PodcastRequest extends infer R ? (R extends { id: number } ? Omit<R, "id"> : never) : never

export class PodcastWorker {
  private worker: Worker | null = null
  private next = 0
  private waiting = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>()
  /** Called when the browser stops the worker (out of memory): every recording has to be read again. */
  onCrash: (() => void) | null = null

  call<T = void>(body: Body, transfer: Transferable[] = []): Promise<T> {
    const worker = (this.worker ??= this.start())
    const id = ++this.next
    return new Promise<T>((resolve, reject) => {
      this.waiting.set(id, { resolve: resolve as (value: unknown) => void, reject })
      worker.postMessage({ ...body, id } as PodcastRequest, transfer)
    })
  }

  private start() {
    const worker = new Worker(new URL("./podcast.worker.ts", import.meta.url), { type: "module", name: "hellyeah-podcast" })
    worker.onmessage = (event: MessageEvent<PodcastReply>) => {
      const reply = event.data
      const waiting = this.waiting.get(reply.id)
      if (!waiting) return
      this.waiting.delete(reply.id)
      if (reply.ok) waiting.resolve(reply.result)
      else waiting.reject(new MediaJobError(reply.message))
    }
    worker.onerror = (event) => {
      event.preventDefault()
      this.fail(new MediaJobError("The browser stopped the editor’s audio engine, probably because it ran out of memory. Close other tabs, or work with shorter recordings."))
      this.onCrash?.()
    }
    return worker
  }

  private fail(error: Error) {
    this.worker?.terminate()
    this.worker = null
    const waiting = [...this.waiting.values()]
    this.waiting.clear()
    waiting.forEach((entry) => entry.reject(error))
  }

  dispose() {
    this.fail(new MediaCancelledError())
  }

  /* -------------------------------------------------------- mixing */

  private sent = new Set<string>()

  /** Makes sure the worker has this plan, under `key`. */
  async usePlan(key: string, plan: MixPlan) {
    if (this.sent.has(key)) return
    await this.call({ type: "plan", key, plan })
    this.sent.add(key)
    if (this.sent.size > 6) this.sent.delete(this.sent.values().next().value!)
  }

  mix<T extends Float32Array[] | Uint8Array | undefined>(key: string, start: number, frames: number, channels: number, output: MixOutput, meter = false) {
    return this.call<T>({ type: "mix", key, start, frames, channels, output, meter })
  }
}

/** Bytes of decoded audio the worker holds, from the recordings' lengths. */
export const heldBytes = (assets: { duration: number; channels: number }[]) => assets.reduce((sum, asset) => sum + pcmBytes(asset.duration, asset.channels), 0)

export type LoadProgress = (value: number) => void

/**
 * Reads a recording into the worker: probed, decoded by the media engine half a minute at a time, converted to
 * 48 kHz and analysed. `held` is how much the worker holds already, for the memory limit.
 */
export async function loadRecording(engine: MediaEngine, worker: PodcastWorker, id: string, blob: Blob, held: number, onProgress: LoadProgress, signal?: AbortSignal): Promise<AssetAnalysis> {
  const check = () => { if (signal?.aborted) throw new MediaCancelledError() }
  const { probe } = await engine.run(blob, { kind: "probe" }, { signal })
  if (!probe.audio) throw new MediaJobError(probe.video ? "This video has no sound." : "This file has no audio in it.")
  const tooMuch = pcmBudgetError(held, probe.duration, probe.audio.channels)
  if (tooMuch) throw new MediaJobError(tooMuch)
  const rate = probe.audio.sampleRate || PROJECT_RATE
  const ranges = alignedChunks(0, probe.duration, rate, 30)
  let started = false
  try {
    for (const [index, range] of ranges.entries()) {
      check()
      const report = (progress: MediaProgress) => onProgress(Math.min(0.99, (index + (progress.stage === "processing" ? progress.value : 0)) / ranges.length))
      const { pcm } = await engine.run(blob, { kind: "decode-audio", range: { start: range.start, end: range.end } }, { onProgress: report, signal })
      const channels = pcm.channels.slice(0, 2)
      if (!started) {
        await worker.call({ type: "asset-begin", asset: id, channels: channels.length, sampleRate: pcm.sampleRate, frames: Math.ceil(probe.duration * PROJECT_RATE) })
        started = true
      }
      await worker.call({ type: "asset-chunk", asset: id, channels }, channels.map((channel) => channel.buffer as ArrayBuffer))
    }
    check()
    const analysis = await worker.call<AssetAnalysis>({ type: "asset-end", asset: id })
    if (!analysis.frames) throw new MediaJobError("This recording has no sound to read.")
    onProgress(1)
    return analysis
  } catch (error) {
    void worker.call({ type: "asset-drop", asset: id }).catch(() => undefined)
    throw error
  }
}
