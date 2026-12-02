/**
 * Playback through Web Audio. The worker mixes the episode half a second at a time from the playhead (the same
 * mixing code as export), and each block is scheduled on an AudioContext running at 48 kHz to start exactly where
 * the last one ends, so blocks join sample for sample. About a second and a half is kept scheduled ahead.
 *
 * The position reported is what's being heard: the context's output timestamp when the browser gives one, which
 * accounts for the output latency, so the playhead line stays on the sound.
 */

import { PROJECT_RATE } from "../model/document"
import type { PodcastWorker } from "./client"

const BLOCK = PROJECT_RATE / 2
const AHEAD = 1.5
/** The first block starts this long after play, so it's scheduled in time. */
const LEAD = 0.06

export class Player {
  private context: AudioContext | null = null
  private output: GainNode | null = null
  private sources: AudioBufferSourceNode[] = []
  private timer: number | null = null
  private run = 0
  private startTime = 0
  private startFrame = 0
  private endFrame = 0
  private nextFrame = 0
  private key = ""
  private pending = false
  private readonly worker: PodcastWorker
  onEnded: (() => void) | null = null
  onError: ((error: Error) => void) | null = null

  constructor(worker: PodcastWorker) {
    this.worker = worker
  }

  get playing() {
    return this.timer !== null
  }

  /** Starts playing the mix `key` (already sent to the worker) from `seconds`, up to `endFrame`. */
  async play(key: string, seconds: number, endFrame: number) {
    this.stop()
    const context = (this.context ??= new AudioContext({ sampleRate: PROJECT_RATE, latencyHint: "interactive" }))
    if (context.state !== "running") await context.resume()
    const run = ++this.run
    this.output = context.createGain()
    this.output.connect(context.destination)
    this.key = key
    this.startFrame = Math.max(0, Math.min(endFrame, Math.round(seconds * PROJECT_RATE)))
    this.nextFrame = this.startFrame
    this.endFrame = endFrame
    this.startTime = context.currentTime + LEAD
    this.timer = window.setInterval(() => this.tick(run), 50)
    this.tick(run)
  }

  private tick(run: number) {
    const context = this.context
    if (!context || run !== this.run) return
    if (this.heardFrame() >= this.endFrame) {
      this.stop()
      this.onEnded?.()
      return
    }
    if (this.pending || this.nextFrame >= this.endFrame) return
    const aheadUntil = this.startFrame + Math.round((context.currentTime - this.startTime + AHEAD) * PROJECT_RATE)
    if (this.nextFrame > aheadUntil) return
    const start = this.nextFrame
    const frames = Math.min(BLOCK, this.endFrame - start)
    this.pending = true
    this.worker.mix<Float32Array[]>(this.key, start, frames, 2, "f32").then((channels) => {
      this.pending = false
      if (run !== this.run || !this.output) return
      const buffer = context.createBuffer(2, frames, PROJECT_RATE)
      channels.forEach((channel, index) => buffer.copyToChannel(channel as Float32Array<ArrayBuffer>, index))
      const node = context.createBufferSource()
      node.buffer = buffer
      node.connect(this.output)
      const when = this.startTime + (start - this.startFrame) / PROJECT_RATE
      // A block that arrives late starts part way through, still in step with the clock.
      const late = Math.max(0, context.currentTime - when)
      node.start(Math.max(when, context.currentTime), late)
      node.onended = () => { this.sources = this.sources.filter((item) => item !== node) }
      this.sources.push(node)
      this.nextFrame = start + frames
      this.tick(run)
    }, (error: Error) => {
      this.pending = false
      if (run !== this.run) return
      this.stop()
      this.onError?.(error)
    })
  }

  /** The output frame being heard now. */
  private heardFrame() {
    const context = this.context
    if (!context) return this.startFrame
    let time = context.currentTime
    const stamp = typeof context.getOutputTimestamp === "function" ? context.getOutputTimestamp() : null
    if (stamp?.contextTime !== undefined && stamp.performanceTime !== undefined && stamp.contextTime > 0) time = stamp.contextTime + (performance.now() - stamp.performanceTime) / 1000
    return this.startFrame + Math.max(0, Math.round((time - this.startTime) * PROJECT_RATE))
  }

  /** Seconds of the episode being heard (the playhead). */
  get position() {
    return Math.min(this.endFrame, this.heardFrame()) / PROJECT_RATE
  }

  stop() {
    this.run++
    if (this.timer !== null) window.clearInterval(this.timer)
    this.timer = null
    this.pending = false
    for (const source of this.sources) {
      try { source.stop() } catch { /* already ended */ }
    }
    this.sources = []
    this.output?.disconnect()
    this.output = null
  }

  dispose() {
    this.stop()
    void this.context?.close().catch(() => undefined)
    this.context = null
  }
}
