/**
 * Recording: the screen, a window or a tab with getDisplayMedia (with its sound where the browser shares it), and
 * the microphone and camera with getUserMedia, each recorded by its own MediaRecorder so they stay separate,
 * editable tracks. Every second's worth is written to IndexedDB as it arrives (lib/takes.ts), unless the person
 * switched "Keep files after reload" off.
 */

import { makeId, type SourceKind } from "../model/project.ts"
import { appendChunk, beginTake, discardTake, type TakeMeta } from "./takes.ts"

/** `cameraOnly`: record just the webcam (and the microphone), for talking-head clips; it takes the screen's place. */
export type CaptureOptions = { systemAudio: boolean; mic: boolean; camera: boolean; cameraOnly?: boolean }

export type Support = { screen: boolean; recorder: boolean; devices: boolean }

export function support(): Support {
  const media = typeof navigator !== "undefined" ? navigator.mediaDevices : undefined
  return {
    screen: typeof media?.getDisplayMedia === "function",
    recorder: typeof MediaRecorder !== "undefined",
    devices: typeof media?.getUserMedia === "function",
  }
}

/** Why the browser refused, in words: a cancelled picker, a blocked permission, a missing or busy device. */
export function describeCaptureError(error: unknown, what: "screen" | "mic" | "camera") {
  const name = error instanceof DOMException || error instanceof Error ? error.name : ""
  const device = what === "screen" ? "screen sharing" : what === "mic" ? "the microphone" : "the camera"
  if (name === "NotAllowedError" || name === "SecurityError") {
    return what === "screen"
      ? "Screen sharing was cancelled or blocked. Choose a screen, window or tab to record, or allow screen sharing for this site in the browser’s settings."
      : `The browser blocked ${device}. Allow it for this site (the icon in the address bar), or record without it.`
  }
  if (name === "NotFoundError" || name === "OverconstrainedError") return `No ${what === "mic" ? "microphone" : "camera"} was found. Plug one in, or record without it.`
  if (name === "NotReadableError" || name === "AbortError") return `${device[0].toUpperCase()}${device.slice(1)} is in use by another app, or the system blocked it.`
  return `${device[0].toUpperCase()}${device.slice(1)} couldn’t start.`
}

const VIDEO_TYPES = ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm;codecs=vp9", "video/webm", "video/mp4"]
const AUDIO_TYPES = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"]

function pickType(types: string[]) {
  return types.find((type) => MediaRecorder.isTypeSupported(type)) ?? ""
}

export type Streams = { screen: MediaStream; mic: MediaStream | null; camera: MediaStream | null; warnings: string[] }

/** Asks for the screen first (the picker), then the microphone and camera. Throws a worded Error for the screen. */
export async function acquire(options: CaptureOptions): Promise<Streams> {
  if (options.cameraOnly) return acquireCamera(options)
  let screen: MediaStream
  try {
    screen = await navigator.mediaDevices.getDisplayMedia({
      video: { frameRate: { ideal: 30, max: 60 } },
      audio: options.systemAudio,
      // Chrome's hints: offer to share tab and system audio, and don't offer this tab itself first.
      ...({ systemAudio: options.systemAudio ? "include" : "exclude", selfBrowserSurface: "exclude", surfaceSwitching: "include" } as object),
    } as DisplayMediaStreamOptions)
  } catch (error) {
    throw new Error(describeCaptureError(error, "screen"))
  }
  const warnings: string[] = []
  if (options.systemAudio && !screen.getAudioTracks().length) warnings.push("No sound came with the shared screen. Browsers share sound only from a tab (and from the whole screen on Windows and ChromeOS), and only when “Share audio” is ticked.")
  let mic: MediaStream | null = null
  let camera: MediaStream | null = null
  if (options.mic) {
    try { mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }) } catch (error) { warnings.push(describeCaptureError(error, "mic")) }
  }
  if (options.camera) {
    try { camera = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } } }) } catch (error) { warnings.push(describeCaptureError(error, "camera")) }
  }
  return { screen, mic, camera, warnings }
}

/** Camera-only takes: the webcam is recorded where the screen would be, so the whole editor works on it. */
async function acquireCamera(options: CaptureOptions): Promise<Streams> {
  let camera: MediaStream
  try {
    camera = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } } })
  } catch (error) {
    throw new Error(describeCaptureError(error, "camera"))
  }
  const warnings: string[] = []
  let mic: MediaStream | null = null
  if (options.mic) {
    try { mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }) } catch (error) { warnings.push(describeCaptureError(error, "mic")) }
  }
  return { screen: camera, mic, camera: null, warnings }
}

export function stopStreams(streams: Streams | null) {
  for (const stream of [streams?.screen, streams?.mic, streams?.camera]) stream?.getTracks().forEach((track) => track.stop())
}

export type Take = { id: string; blobs: Partial<Record<SourceKind, Blob>>; offsets: Partial<Record<SourceKind, number>>; seconds: number }

type Track = { kind: SourceKind; recorder: MediaRecorder; parts: Blob[]; started: number; seq: number }

/**
 * Records the streams together: start, pause, resume, stop. `stop()` resolves with one file per track and how
 * many seconds after the screen each other track started.
 */
export class Session {
  readonly id = makeId()
  private tracks: Track[] = []
  private writes: Promise<unknown> = Promise.resolve()
  private startedAt = 0
  private pausedAt = 0
  private pausedFor = 0
  private stopping: Promise<Take> | null = null
  state: "idle" | "recording" | "paused" | "stopped" = "idle"
  /** Set when saving a piece to this browser's storage failed (the take is still kept in memory). */
  storageError = false

  constructor(private streams: Streams, private persist: boolean, private onEnded: () => void) {}

  /** Seconds recorded so far, pauses left out. */
  get seconds() {
    if (!this.startedAt) return 0
    const now = this.state === "paused" ? this.pausedAt : performance.now()
    return Math.max(0, (now - this.startedAt - this.pausedFor) / 1000)
  }

  async start() {
    const { screen, mic, camera } = this.streams
    const plan: [SourceKind, MediaStream | null, string, number | undefined][] = [
      ["screen", screen, pickType(VIDEO_TYPES), 8_000_000],
      ["camera", camera ? new MediaStream(camera.getVideoTracks()) : null, pickType(VIDEO_TYPES.filter((type) => !type.includes("opus"))) || pickType(VIDEO_TYPES), 2_500_000],
      ["mic", mic, pickType(AUDIO_TYPES), undefined],
    ]
    const meta: TakeMeta = { id: this.id, startedAt: Date.now(), types: {}, offsets: {} }
    for (const [kind, stream, mimeType, bits] of plan) {
      if (!stream) continue
      const recorder = new MediaRecorder(stream, { ...(mimeType ? { mimeType } : {}), ...(bits ? { videoBitsPerSecond: bits } : {}), audioBitsPerSecond: 128_000 })
      const track: Track = { kind, recorder, parts: [], started: 0, seq: 0 }
      recorder.ondataavailable = (event) => {
        if (!event.data.size) return
        track.parts.push(event.data)
        if (this.persist) {
          const seq = track.seq++
          this.writes = this.writes.then(() => appendChunk(this.id, kind, seq, event.data)).catch(() => { this.storageError = true })
        }
      }
      recorder.onstart = () => { track.started = performance.now() }
      meta.types[kind] = recorder.mimeType || mimeType || (kind === "mic" ? "audio/webm" : "video/webm")
      this.tracks.push(track)
    }
    // Stopping the share from the browser's own bar ends the take.
    screen.getVideoTracks()[0]?.addEventListener("ended", () => { if (this.state === "recording" || this.state === "paused") this.onEnded() })
    if (this.persist) await beginTake(meta).catch(() => { this.storageError = true })
    this.startedAt = performance.now()
    for (const track of this.tracks) track.recorder.start(1000)
    this.state = "recording"
    // The start times settle once every recorder reports; kept with the take for recovery.
    void Promise.all(this.tracks.map((track) => new Promise<void>((resolve) => (track.started ? resolve() : track.recorder.addEventListener("start", () => resolve(), { once: true })))))
      .then(() => { if (this.persist) return beginTake({ ...meta, offsets: this.offsets() }) })
      .catch(() => undefined)
  }

  private offsets() {
    const screen = this.tracks.find((track) => track.kind === "screen")?.started ?? 0
    const offsets: Partial<Record<SourceKind, number>> = {}
    for (const track of this.tracks) offsets[track.kind] = track.started && screen ? Math.round((track.started - screen)) / 1000 : 0
    return offsets
  }

  pause() {
    if (this.state !== "recording") return
    this.tracks.forEach((track) => track.recorder.state === "recording" && track.recorder.pause())
    this.pausedAt = performance.now()
    this.state = "paused"
  }

  resume() {
    if (this.state !== "paused") return
    this.tracks.forEach((track) => track.recorder.state === "paused" && track.recorder.resume())
    this.pausedFor += performance.now() - this.pausedAt
    this.state = "recording"
  }

  stop(): Promise<Take> {
    this.stopping ??= (async () => {
      const seconds = this.seconds
      if (this.state === "paused") this.resume()
      await Promise.all(this.tracks.map((track) => new Promise<void>((resolve) => {
        if (track.recorder.state === "inactive") return resolve()
        track.recorder.addEventListener("stop", () => resolve(), { once: true })
        track.recorder.stop()
      })))
      this.state = "stopped"
      stopStreams(this.streams)
      await this.writes
      const blobs: Partial<Record<SourceKind, Blob>> = {}
      for (const track of this.tracks) if (track.parts.length) blobs[track.kind] = new Blob(track.parts, { type: track.recorder.mimeType || track.parts[0].type })
      return { id: this.id, blobs, offsets: this.offsets(), seconds }
    })()
    return this.stopping
  }

  /** Stops and throws the take away. */
  async discard() {
    await this.stop().catch(() => undefined)
    await discardTake(this.id).catch(() => undefined)
  }
}
