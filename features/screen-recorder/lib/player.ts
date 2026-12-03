/**
 * The live preview: plays the edit on a canvas, drawn every frame by the same renderer the export uses
 * (render/draw.ts). The screen recording's <video> element is the clock; when it reaches a cut it jumps to the next
 * kept part, and each part plays at its speed (the browser keeps the pitch). The camera and microphone follow it,
 * re-seeked when they drift. Sound goes through Web Audio gains so volumes above 100% work as in the export.
 * While paused, every element is seeked to the exact time and the frame is drawn once they've all landed.
 */

import { outputSize } from "../model/layout"
import type { ScreenProject } from "../model/project"
import { segmentSpeedAt } from "../model/ramps"
import { programDuration, segmentFrom, sourceToProgram } from "../model/timeline"
import { drawComposition, makeScene, pictureOf, type Picture, type Pictures, type Scene } from "../render/draw"
import type { MediaStore } from "./media-store"

const DRIFT = 0.15
const SEEK_TIMEOUT = 2500

type Element = { kind: "screen" | "camera" | "mic"; element: HTMLMediaElement; offset: number; gain: GainNode | null; sourceId: string }

export class ScreenPlayer {
  private context: CanvasRenderingContext2D
  private scene: Scene
  private elements: Element[] = []
  private images = new Map<string, Picture>()
  private loadingImages = new Set<string>()
  private bitmaps: ImageBitmap[] = []
  private audio: AudioContext | null = null
  private listeners = new Set<() => void>()
  private frame = 0
  private pending: number | null = null
  private seeking = false
  private layer: OffscreenCanvas | null = null
  private disposed = false
  time = 0
  playing = false
  /** Show the whole frame, ignoring zooms (while a zoom's target is picked). */
  private wide = false

  constructor(private canvas: HTMLCanvasElement, doc: ScreenProject, private media: MediaStore, private resolution = 720) {
    const context = canvas.getContext("2d", { alpha: false })
    if (!context) throw new Error("This browser can’t draw the preview.")
    this.context = context
    this.scene = makeScene(doc)
    this.time = doc.trim.start
    this.syncElements()
    this.resize()
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }
  getTime = () => this.time
  getPlaying = () => this.playing

  private emit() {
    this.listeners.forEach((listener) => listener())
  }

  get doc() {
    return this.scene.doc
  }

  get duration() {
    return programDuration(this.scene.segs)
  }

  /** The canvas's size in pixels, for a preview this many pixels on its short side. */
  setResolution(resolution: number) {
    if (resolution === this.resolution) return
    this.resolution = resolution
    this.resize()
  }

  private resize() {
    const size = outputSize(this.doc.style, this.resolution)
    if (this.canvas.width !== size.width || this.canvas.height !== size.height) {
      this.canvas.width = size.width
      this.canvas.height = size.height
      this.layer = null
    }
    this.requestDraw()
  }

  setWide(wide: boolean) {
    if (wide === this.wide) return
    this.wide = wide
    this.requestDraw()
  }

  setDoc(doc: ScreenProject) {
    if (doc === this.scene.doc) return
    const before = this.scene.doc
    this.scene = makeScene(doc)
    if (before.sources !== doc.sources) this.syncElements()
    this.applyVolumes()
    if (before.style.aspect !== doc.style.aspect) this.resize()
    this.time = Math.min(Math.max(this.time, doc.trim.start), doc.trim.end)
    if (!this.playing) this.requestDraw()
  }

  /** One media element per source, made when the source appears and dropped when it goes. */
  private syncElements() {
    const wanted = (["screen", "camera", "mic"] as const).flatMap((kind) => {
      const source = this.doc.sources[kind]
      return source ? [{ kind, source }] : []
    })
    for (const entry of [...this.elements]) {
      const keep = wanted.find((item) => item.kind === entry.kind && item.source.id === entry.sourceId)
      if (keep) { entry.offset = keep.source.offset; continue }
      entry.element.pause()
      entry.element.removeAttribute("src")
      entry.element.load()
      entry.gain?.disconnect()
      this.elements = this.elements.filter((item) => item !== entry)
    }
    for (const { kind, source } of wanted) {
      if (this.elements.some((entry) => entry.kind === kind)) continue
      const url = this.media.url(source.id)
      if (!url) continue
      const element = document.createElement(kind === "mic" ? "audio" : "video")
      element.preload = "auto"
      element.src = url
      element.muted = kind === "camera"
      if (element instanceof HTMLVideoElement) element.playsInline = true
      element.addEventListener("loadeddata", () => this.requestDraw())
      this.elements.push({ kind, element, offset: source.offset, gain: null, sourceId: source.id })
    }
    this.connectAudio()
  }

  private connectAudio() {
    if (!this.audio) return
    for (const entry of this.elements) {
      if (entry.kind === "camera" || entry.gain) continue
      try {
        const node = this.audio.createMediaElementSource(entry.element)
        entry.gain = this.audio.createGain()
        node.connect(entry.gain).connect(this.audio.destination)
      } catch {
        // Already connected, or the browser can't: plays at the element's own volume.
      }
    }
    this.applyVolumes()
  }

  private applyVolumes() {
    for (const entry of this.elements) {
      if (entry.kind === "camera") continue
      const volume = entry.kind === "screen" ? (this.doc.sources.screen?.hasAudio ? this.doc.style.screenVolume : 0) : this.doc.style.micVolume
      if (entry.gain) { entry.gain.gain.value = volume; entry.element.volume = 1 } else entry.element.volume = Math.min(1, volume)
    }
  }

  private screen() {
    return this.elements.find((entry) => entry.kind === "screen")?.element as HTMLVideoElement | undefined
  }

  private pictures(): Pictures {
    const picture = (kind: "screen" | "camera"): Picture | null => {
      const element = this.elements.find((entry) => entry.kind === kind)?.element as HTMLVideoElement | undefined
      return element && element.readyState >= 2 && element.videoWidth ? pictureOf(element, element.videoWidth, element.videoHeight) : null
    }
    for (const id of Object.keys(this.doc.images)) {
      if (this.images.has(id) || this.loadingImages.has(id)) continue
      const blob = this.media.get(id)
      if (!blob) continue
      this.loadingImages.add(id)
      void createImageBitmap(blob).then((bitmap) => {
        this.bitmaps.push(bitmap)
        this.images.set(id, pictureOf(bitmap, bitmap.width, bitmap.height))
        this.requestDraw()
      }, () => undefined).finally(() => this.loadingImages.delete(id))
    }
    return { screen: picture("screen"), camera: this.doc.style.camera.visible ? picture("camera") : null, images: this.images }
  }

  /**
   * Draws another version of the project (a Look's thumbnail) at the current time onto `canvas`, with the frames
   * the preview has now. No motion blur.
   */
  paintVersion(doc: ScreenProject, canvas: HTMLCanvasElement) {
    const context = canvas.getContext("2d", { alpha: false })
    if (!context) return
    drawComposition(context, makeScene(doc), this.pictures(), { width: canvas.width, height: canvas.height, time: this.time, fps: 30 })
  }

  private drawListeners = new Set<() => void>()
  /** Called after each preview frame is drawn (for thumbnails that follow it). */
  onDraw = (listener: () => void) => {
    this.drawListeners.add(listener)
    return () => { this.drawListeners.delete(listener) }
  }

  /** Draws the frame at the current time (the elements must already be there). */
  draw() {
    const { width, height } = this.canvas
    drawComposition(this.context, this.scene, this.pictures(), {
      width, height, time: this.time, fps: 60, wide: this.wide && !this.playing,
      scratch: () => (this.layer ??= typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(width, height) : null),
    })
    this.canvas.dataset.time = this.time.toFixed(3)
    this.canvas.dataset.ready = String(Boolean(this.screen()?.readyState && this.screen()!.readyState >= 2))
    this.drawListeners.forEach((listener) => listener())
  }

  /** A paused redraw: seek everything to the current time, then draw. Coalesced while a seek is in flight. */
  requestDraw() {
    if (this.disposed || this.playing) return
    if (this.seeking) { this.pending = this.time; return }
    this.seeking = true
    void this.seekAll(this.time).then(() => {
      this.seeking = false
      if (this.disposed) return
      this.draw()
      if (this.pending !== null) {
        this.pending = null
        this.requestDraw()
      }
    })
  }

  private async seekAll(time: number) {
    await Promise.all(this.elements.map((entry) => {
      const target = Math.max(0, time - entry.offset)
      const element = entry.element
      if (element.readyState >= 2 && Math.abs(element.currentTime - target) < 0.001) return null
      return new Promise<void>((resolve) => {
        const timer = window.setTimeout(resolve, SEEK_TIMEOUT)
        const done = () => { window.clearTimeout(timer); resolve() }
        element.addEventListener("seeked", done, { once: true })
        if (element.readyState < 1) element.addEventListener("loadedmetadata", () => { element.currentTime = target }, { once: true })
        else element.currentTime = target
      })
    }))
  }

  seek(time: number) {
    const doc = this.doc
    this.time = Math.min(Math.max(time, doc.trim.start), doc.trim.end)
    if (this.playing) {
      for (const entry of this.elements) entry.element.currentTime = Math.max(0, this.time - entry.offset)
    } else this.requestDraw()
    this.emit()
  }

  /** The program time of the playhead (time in the finished video). */
  programTime() {
    return sourceToProgram(this.scene.segs, this.time)
  }

  async play() {
    if (this.playing || this.disposed) return
    const segs = this.scene.segs
    if (!segs.length) return
    if (!segmentFrom(segs, this.time) || this.time >= segs[segs.length - 1].sourceEnd - 0.02) this.time = segs[0].sourceStart
    if (!this.audio && typeof AudioContext !== "undefined") {
      this.audio = new AudioContext()
      this.connectAudio()
    }
    await this.audio?.resume().catch(() => undefined)
    const segment = segmentFrom(segs, this.time)!
    if (this.time < segment.sourceStart) this.time = segment.sourceStart
    this.playing = true
    for (const entry of this.elements) {
      entry.element.currentTime = Math.max(0, this.time - entry.offset)
      entry.element.playbackRate = segmentSpeedAt(segment, this.time)
      if (this.time - entry.offset >= 0) void entry.element.play().catch(() => undefined)
    }
    this.emit()
    const tick = () => {
      if (!this.playing) return
      this.step()
      this.frame = requestAnimationFrame(tick)
    }
    this.frame = requestAnimationFrame(tick)
  }

  private step() {
    const screen = this.screen()
    if (!screen) return this.pause()
    const segs = this.scene.segs
    let time = screen.currentTime
    let segment = segmentFrom(segs, time)
    if (!segment || screen.ended) {
      this.time = segs.at(-1)?.sourceEnd ?? time
      this.pause()
      return
    }
    // In a cut: jump to the next kept part.
    if (time < segment.sourceStart - 0.01) {
      time = segment.sourceStart
      for (const entry of this.elements) entry.element.currentTime = Math.max(0, time - entry.offset)
    }
    segment = segmentFrom(segs, time)!
    // In a speed ramp the rate is eased every frame; the browser keeps the pitch (preservesPitch).
    const rate = segmentSpeedAt(segment, time)
    for (const entry of this.elements) {
      if (Math.abs(entry.element.playbackRate - rate) > 1e-3) entry.element.playbackRate = rate
      if (entry.kind === "screen") continue
      const target = time - entry.offset
      if (target < 0 || target > (entry.element.duration || Infinity)) { if (!entry.element.paused) entry.element.pause(); continue }
      if (entry.element.paused) void entry.element.play().catch(() => undefined)
      if (Math.abs(entry.element.currentTime - target) > DRIFT) entry.element.currentTime = target
    }
    this.time = time
    this.draw()
    this.emit()
  }

  pause() {
    if (!this.playing) return
    this.playing = false
    cancelAnimationFrame(this.frame)
    for (const entry of this.elements) entry.element.pause()
    this.emit()
    this.requestDraw()
  }

  toggle() {
    if (this.playing) this.pause()
    else void this.play()
  }

  dispose() {
    this.disposed = true
    this.pause()
    for (const entry of this.elements) {
      entry.element.removeAttribute("src")
      entry.element.load()
    }
    this.bitmaps.forEach((bitmap) => bitmap.close())
    void this.audio?.close().catch(() => undefined)
    this.listeners.clear()
  }
}
