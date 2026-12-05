/**
 * The preview: plays the timeline on a canvas in real time and shows exact frames when paused.
 *
 * Each video or sound clip near the playhead gets its own <video>/<audio> element (the same file can be in two clips
 * at once during a crossfade). Every frame, the compositing plan at the playhead (model/compose.ts) is drawn by the
 * shared renderer (render/draw.ts), the same one the export uses. Sound goes through Web Audio: each element feeds a
 * GainNode set from the plan's gains (volume, fades, transitions, mutes), and the AudioContext's clock drives the
 * playhead, so picture and sound follow one clock; an element that drifts more than a fraction of a second from it is
 * re-seeked. While paused (and when scrubbing or shuttling backwards), each visible video is seeked to the exact source
 * time and the frame is drawn once every seek has landed; scrubs that arrive meanwhile are coalesced to the latest.
 */

import { clipsBetween, planFrame, voicesAt, type FramePlan, type MediaLayer } from "../model/compose"
import { findClip, projectDuration, type VideoProject } from "../model/document"
import { drawFrame, imageSource, type Backdrop, type PictureSource } from "../render/draw"
import { loadWallpaper, wallpaper } from "@/lib/graphics/wallpapers"
import type { MediaStore } from "./media-store"

type Element = {
  clipId: string
  assetId: string
  element: HTMLMediaElement
  gain: GainNode | null
  /** Whether a seek is in flight. */
  seeking: Promise<void> | null
}

type ImageEntry = { bitmap: ImageBitmap; width: number; height: number } | "loading" | "failed"

/** Re-seek a playing element when it's this far from where the clock says it should be. */
const DRIFT = 0.2
/** Longest wait for a seek before drawing what there is. */
const SEEK_TIMEOUT = 3000

export class PreviewPlayer {
  private context: CanvasRenderingContext2D
  private elements = new Map<string, Element>()
  private images = new Map<string, ImageEntry>()
  /** The project's wallpaper picture, once decoded (keyed by wallpaper id). */
  private backdrop: { id: string; picture: Backdrop | null } | null = null
  private audio: AudioContext | null = null
  private listeners = new Set<() => void>()
  private frame = 0
  private clock: { at: number; time: number; audio: boolean } | null = null
  private rendering = false
  private pending: number | null = null
  private disposed = false

  time = 0
  /** Playback rate: 0 paused, 1 playing, 2 or 4 fast forward, negative shuttling backwards. */
  rate = 0
  /** Milliseconds the last paused frame took from request to drawn. */
  lastRenderMs = 0

  constructor(private canvas: HTMLCanvasElement, private doc: VideoProject, private media: MediaStore) {
    const context = canvas.getContext("2d", { alpha: false })
    if (!context) throw new Error("This browser can’t draw the preview.")
    this.context = context
  }

  get playing() {
    return this.rate !== 0
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  getTime = () => this.time
  getRate = () => this.rate

  private emit() {
    this.listeners.forEach((listener) => listener())
  }

  setDoc(doc: VideoProject) {
    if (doc === this.doc) return
    this.doc = doc
    // Clips that were deleted lose their elements; a paused preview redraws.
    for (const [clipId, entry] of this.elements) if (!findClip(doc, clipId) || doc.assets[entry.assetId] === undefined) this.release(clipId)
    if (this.time > projectDuration(doc)) this.time = projectDuration(doc)
    if (!this.playing) this.requestRender(this.time)
  }

  /** Whether the camera (zoom regions) shows; off while a region's target is placed on the whole frame. */
  private camera = true

  setCamera(on: boolean) {
    if (on === this.camera) return
    this.camera = on
    if (!this.playing) this.requestRender(this.time)
  }

  /** The canvas was resized: draw again. */
  refresh() {
    if (!this.playing) this.requestRender(this.time)
  }

  /* ------------------------------------------------------------ sources */

  private elementFor(clipId: string) {
    const existing = this.elements.get(clipId)
    if (existing) return existing
    const found = findClip(this.doc, clipId)
    if (!found || found.clip.kind === "text" || found.clip.kind === "image") return null
    const url = this.media.url(found.clip.assetId)
    if (!url) return null
    const element = found.clip.kind === "audio" ? new Audio() : document.createElement("video")
    element.preload = "auto"
    element.crossOrigin = "anonymous"
    if (element instanceof HTMLVideoElement) element.playsInline = true
    // Silent until it's routed through Web Audio (or when there's no Web Audio).
    element.muted = true
    element.src = url
    const entry: Element = { clipId, assetId: found.clip.assetId, element, gain: null, seeking: null }
    this.route(entry)
    this.elements.set(clipId, entry)
    return entry
  }

  private route(entry: Element) {
    if (!this.audio || entry.gain) return
    try {
      const source = this.audio.createMediaElementSource(entry.element)
      const gain = this.audio.createGain()
      gain.gain.value = 0
      source.connect(gain).connect(this.audio.destination)
      entry.gain = gain
      entry.element.muted = false
    } catch {
      // Already routed, or the browser refused: it stays muted rather than playing at the wrong volume.
    }
  }

  private release(clipId: string) {
    const entry = this.elements.get(clipId)
    if (!entry) return
    entry.element.pause()
    entry.element.removeAttribute("src")
    entry.element.load()
    entry.gain?.disconnect()
    this.elements.delete(clipId)
  }

  private image(assetId: string): PictureSource | null {
    const entry = this.images.get(assetId)
    const asset = this.doc.assets[assetId]
    if (entry && typeof entry === "object") return imageSource(entry.bitmap, entry.width, entry.height, asset?.width ?? entry.width, asset?.height ?? entry.height)
    if (entry) return null
    const blob = this.media.get(assetId)
    if (!blob || !asset) return null
    this.images.set(assetId, "loading")
    // Big photos are shrunk for the preview; the export draws the original.
    const scale = Math.min(1, 1920 / Math.max(asset.width, asset.height))
    const options: ImageBitmapOptions = scale < 1 ? { resizeWidth: Math.round(asset.width * scale), resizeHeight: Math.round(asset.height * scale), resizeQuality: "high" } : {}
    void createImageBitmap(blob, options).then((bitmap) => {
      if (this.disposed) return bitmap.close()
      this.images.set(assetId, { bitmap, width: bitmap.width, height: bitmap.height })
      if (!this.playing) this.requestRender(this.time)
    }, () => this.images.set(assetId, "failed"))
    return null
  }

  /** Images still being decoded for a plan. */
  private imagesLoading(plan: FramePlan) {
    return plan.layers.some((layer) => layer.type === "media" && layer.kind === "image" && this.images.get(layer.assetId) === "loading")
  }

  private sourceFor = (layer: MediaLayer): PictureSource | null => {
    if (layer.kind === "image") return this.image(layer.assetId)
    const entry = this.elements.get(layer.clipId)
    const video = entry?.element
    if (!(video instanceof HTMLVideoElement) || video.readyState < 2 || !video.videoWidth) return null
    const asset = this.doc.assets[layer.assetId]
    return imageSource(video, video.videoWidth, video.videoHeight, asset?.width ?? video.videoWidth, asset?.height ?? video.videoHeight)
  }

  private get scale() {
    return this.canvas.width / this.doc.width
  }

  /** The wallpaper's picture when it's decoded; starts decoding it (and redraws when it lands) when not. */
  private wallpaperPicture(id: string | null): Backdrop | null {
    if (!id) return null
    if (this.backdrop?.id === id) return this.backdrop.picture
    this.backdrop = { id, picture: null }
    void loadWallpaper(wallpaper(id)).then((picture) => {
      if (this.disposed || this.backdrop?.id !== id) return
      this.backdrop = { id, picture }
      if (!this.playing) this.requestRender(this.time)
    }, () => undefined)
    return null
  }

  private draw(plan: FramePlan) {
    drawFrame(this.context, plan, this.sourceFor, this.scale, this.wallpaperPicture(plan.wallpaper))
    this.canvas.dataset.time = plan.time.toFixed(3)
  }

  /* ------------------------------------------------------------ paused frames */

  private seekElement(entry: Element, time: number) {
    const element = entry.element
    const target = Math.max(0, Math.min(time, Number.isFinite(element.duration) ? element.duration - 0.001 : time))
    const ready = element.readyState >= 2 && !element.seeking
    if (ready && Math.abs(element.currentTime - target) < 0.0005) return Promise.resolve()
    return new Promise<void>((resolve) => {
      let finished = false
      const done = () => {
        if (finished) return
        finished = true
        window.clearTimeout(timer)
        element.removeEventListener("seeked", onSeeked)
        element.removeEventListener("loadeddata", onLoaded)
        element.removeEventListener("error", done)
        resolve()
      }
      const onSeeked = () => { if (element.readyState >= 2) done() }
      // A fresh element: seek once it knows its length, then wait for that frame.
      const onLoaded = () => { element.currentTime = target }
      const timer = window.setTimeout(done, SEEK_TIMEOUT)
      element.addEventListener("seeked", onSeeked)
      element.addEventListener("error", done)
      if (element.readyState >= 1) element.currentTime = target
      else element.addEventListener("loadeddata", onLoaded, { once: true })
    })
  }

  /** Draws the exact frame at `time` once every visible video has seeked there. Requests while busy collapse to the latest. */
  requestRender(time: number) {
    if (this.disposed) return
    if (this.rendering) { this.pending = time; return }
    this.rendering = true
    const started = performance.now()
    void this.renderPaused(time).finally(() => {
      this.rendering = false
      this.lastRenderMs = performance.now() - started
      this.canvas.dataset.renderMs = this.lastRenderMs.toFixed(0)
      if (this.pending !== null) {
        const next = this.pending
        this.pending = null
        this.requestRender(next)
      }
    })
  }

  private async renderPaused(time: number) {
    const plan = planFrame(this.doc, time, { camera: this.camera })
    const waits: Promise<void>[] = []
    const visible = new Set<string>()
    for (const layer of plan.layers) {
      if (layer.type !== "media") continue
      if (layer.kind === "image") { this.image(layer.assetId); continue }
      visible.add(layer.clipId)
      const entry = this.elementFor(layer.clipId)
      if (!entry) continue
      entry.element.pause()
      waits.push(this.seekElement(entry, layer.sourceTime))
    }
    // Elements far from here are let go, so scrubbing a long timeline doesn't pile them up.
    const near = clipsBetween(this.doc, time - 2, time + 2)
    for (const clipId of [...this.elements.keys()]) if (!near.has(clipId)) this.release(clipId)
    for (const [clipId, entry] of this.elements) if (!visible.has(clipId)) entry.element.pause()
    await Promise.all(waits)
    if (this.disposed) return
    this.draw(plan)
    this.canvas.dataset.ready = String(!this.imagesLoading(plan) && plan.layers.every((layer) => layer.type !== "media" || this.sourceFor(layer) !== null))
  }

  /* ------------------------------------------------------------ playing */

  private now() {
    return this.clock?.audio && this.audio ? this.audio.currentTime : performance.now() / 1000
  }

  private currentTime() {
    if (!this.clock) return this.time
    return this.clock.time + (this.now() - this.clock.at) * this.rate
  }

  private async ensureAudio() {
    if (!this.audio) {
      try {
        this.audio = new AudioContext({ latencyHint: "interactive" })
        for (const entry of this.elements.values()) this.route(entry)
      } catch {
        this.audio = null
      }
    }
    if (this.audio && this.audio.state !== "running") await this.audio.resume().catch(() => undefined)
  }

  /** Plays forward at `rate` (1, 2 or 4), or shuttles backwards at a negative rate (pictures only). */
  play(rate = 1) {
    if (this.disposed) return
    const duration = projectDuration(this.doc)
    if (duration <= 0) return
    if (rate > 0 && this.time >= duration - 0.001) this.time = 0
    if (rate < 0 && this.time <= 0) return
    this.time = this.currentTime()
    this.rate = rate
    // The clock starts now; the AudioContext's own clock once it's running.
    this.clock = { at: performance.now() / 1000, time: this.time, audio: false }
    void this.ensureAudio().then(() => {
      if (!this.playing || !this.audio || this.audio.state !== "running") return
      this.clock = { at: this.audio.currentTime, time: this.currentTime(), audio: true }
    })
    cancelAnimationFrame(this.frame)
    this.frame = requestAnimationFrame(this.tick)
    this.emit()
  }

  pause() {
    if (!this.playing) return
    this.time = Math.max(0, Math.min(projectDuration(this.doc), this.currentTime()))
    this.rate = 0
    this.clock = null
    cancelAnimationFrame(this.frame)
    for (const entry of this.elements.values()) {
      entry.element.pause()
      if (entry.gain && this.audio) entry.gain.gain.setValueAtTime(0, this.audio.currentTime)
    }
    this.requestRender(this.time)
    this.emit()
  }

  toggle() {
    if (this.playing) this.pause()
    else this.play(1)
  }

  /** Moves the playhead. While playing, playback carries on from there. */
  seek(time: number) {
    const target = Math.max(0, Math.min(projectDuration(this.doc), Number.isFinite(time) ? time : 0))
    this.time = target
    if (this.playing) {
      this.clock = { at: this.now(), time: target, audio: Boolean(this.clock?.audio) }
      for (const entry of this.elements.values()) entry.element.pause()
    } else this.requestRender(target)
    this.emit()
  }

  private tick = () => {
    if (!this.playing || this.disposed) return
    const duration = projectDuration(this.doc)
    let time = this.currentTime()
    if (time >= duration || (this.rate < 0 && time <= 0)) {
      time = Math.max(0, Math.min(duration, time))
      this.time = time
      this.pause()
      return
    }
    this.time = time
    if (this.rate < 0) {
      // Backwards: exact frames, as fast as seeking allows; no sound.
      this.requestRender(time)
    } else {
      this.syncAndDraw(time)
    }
    this.emit()
    this.frame = requestAnimationFrame(this.tick)
  }

  private syncAndDraw(time: number) {
    const plan = planFrame(this.doc, time, { camera: this.camera })
    const gains = new Map<string, number>()
    for (const voice of voicesAt(this.doc, time)) gains.set(voice.clipId, (gains.get(voice.clipId) ?? 0) + voice.gain)
    const wanted = new Map<string, number>()
    for (const layer of plan.layers) if (layer.type === "media" && layer.kind === "video") wanted.set(layer.clipId, layer.sourceTime)
    for (const voice of voicesAt(this.doc, time)) if (!wanted.has(voice.clipId)) wanted.set(voice.clipId, voice.sourceTime)
    for (const layer of plan.layers) if (layer.type === "media" && layer.kind === "image") this.image(layer.assetId)

    const audioTime = this.audio?.currentTime ?? 0
    for (const [clipId, sourceTime] of wanted) {
      const entry = this.elementFor(clipId)
      const found = findClip(this.doc, clipId)
      if (!entry || !found || found.clip.kind === "text") continue
      const element = entry.element
      const speed = found.clip.kind === "image" ? 1 : found.clip.speed
      const rate = speed * this.rate
      if (Math.abs(element.playbackRate - rate) > 1e-3) element.playbackRate = rate
      if ("preservesPitch" in element) element.preservesPitch = true
      const past = Number.isFinite(element.duration) && sourceTime >= element.duration
      if (sourceTime < 0 || past) {
        // A crossfade's run-on before or after the source: hold the edge frame, silently.
        if (!element.paused) element.pause()
      } else if (element.paused) {
        if (Math.abs(element.currentTime - sourceTime) > 0.04) element.currentTime = sourceTime
        void element.play().catch(() => undefined)
      } else if (!element.seeking && Math.abs(element.currentTime - sourceTime) > DRIFT * Math.max(1, rate)) {
        element.currentTime = sourceTime
      }
      if (entry.gain && this.audio) entry.gain.gain.setTargetAtTime(this.rate === 1 ? gains.get(clipId) ?? 0 : 0, audioTime, 0.015)
    }
    // Clips coming up in the next second are loaded and parked on their first frame, so they start on time.
    const soon = clipsBetween(this.doc, time, time + 1)
    for (const clipId of soon) {
      if (wanted.has(clipId) || this.elements.has(clipId)) continue
      const found = findClip(this.doc, clipId)
      if (!found || found.clip.kind === "text" || found.clip.kind === "image") continue
      const entry = this.elementFor(clipId)
      if (entry && entry.element.readyState >= 1) entry.element.currentTime = Math.max(0, found.clip.offset)
    }
    for (const [clipId, entry] of this.elements) {
      if (wanted.has(clipId)) continue
      if (!entry.element.paused) entry.element.pause()
      if (entry.gain && this.audio) entry.gain.gain.setValueAtTime(0, audioTime)
      if (!soon.has(clipId) && !clipsBetween(this.doc, time - 1, time + 1).has(clipId)) this.release(clipId)
    }
    this.draw(plan)
  }

  dispose() {
    this.disposed = true
    cancelAnimationFrame(this.frame)
    for (const clipId of [...this.elements.keys()]) this.release(clipId)
    for (const entry of this.images.values()) if (typeof entry === "object") entry.bitmap.close()
    this.images.clear()
    void this.audio?.close().catch(() => undefined)
    this.audio = null
    this.listeners.clear()
  }
}
