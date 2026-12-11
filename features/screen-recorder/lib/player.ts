/**
 * The live preview: plays the edit on a canvas, drawn every frame by the same renderer the export uses
 * (render/frame.ts → render/draw.ts). Each take has its own <video> and <audio> elements; the playing take's
 * screen video is the clock (a title card, which has no video, runs on the wall clock). When the clock reaches a
 * cut it jumps to the next kept part, and at the end of a take the next take's elements take over; each part plays
 * at its speed (the browser keeps the pitch). The camera and microphone follow the screen, re-seeked when they
 * drift. Sound goes through Web Audio gains, so volumes above 100%, the dip across a crossfade and the background
 * music's fades and ducking (model/music.ts) sound as they will in the export.
 * While paused, the elements in view are seeked to the exact time and the frame is drawn once they've all landed.
 */

import { clickSamples, clickSoundTimes, cursorOf } from "../model/cursor"
import { outputSize, wallpaper } from "../model/layout"
import { musicGain, musicPosition, planMusic, type MusicPlan } from "../model/music"
import type { ScreenProject, SourceKind } from "../model/project"
import { segmentSpeedAt } from "../model/ramps"
import { blendAt, clipAt, isTake, joinGain, placedSources, type Placed } from "../model/takes"
import { programDuration, programToSource, segmentFrom, sourceToProgram } from "../model/timeline"
import { pictureOf, wallpaperKey, type Picture, type Pictures } from "../render/draw"
import { loadWallpaper } from "@/lib/graphics/wallpapers"
import { drawFrame, makeComposition, type Composition } from "../render/clips"
import type { Peaks } from "../worker/protocol"
import type { MediaStore } from "./media-store"

const DRIFT = 0.15
const SEEK_TIMEOUT = 2500
/** Seconds before a join that the next take's elements are made ready. */
const PRELOAD = 1.5

type Element = { key: string; clipId: string; kind: SourceKind; element: HTMLMediaElement; offset: number; duration: number; gain: GainNode | null; sourceId: string; hasAudio: boolean }
type MusicElement = { element: HTMLAudioElement; gain: GainNode | null; id: string }

export class ScreenPlayer {
  private context: CanvasRenderingContext2D
  private composition: Composition
  private elements: Element[] = []
  private music: MusicElement | null = null
  private musicPlan: MusicPlan | null = null
  private peaks: Record<string, Peaks> = {}
  private images = new Map<string, Picture>()
  private loadingImages = new Set<string>()
  private bitmaps: ImageBitmap[] = []
  private audio: AudioContext | null = null
  private listeners = new Set<() => void>()
  private frame = 0
  private pending: number | null = null
  private seeking = false
  private layer: OffscreenCanvas | null = null
  private blendLayer: OffscreenCanvas | null = null
  private disposed = false
  private active: string | null = null
  private wall = 0
  private program = 0
  /** Program time up to which click sounds have been played. */
  private heard = 0
  private clickBuffer: { key: string; buffer: AudioBuffer } | null = null
  time = 0
  playing = false
  /** Show the whole frame, ignoring zooms (while a zoom's target is picked). */
  private wide = false

  constructor(private canvas: HTMLCanvasElement, doc: ScreenProject, private media: MediaStore, private resolution = 720) {
    const context = canvas.getContext("2d", { alpha: false })
    if (!context) throw new Error("This browser can’t draw the preview.")
    this.context = context
    this.composition = makeComposition(doc)
    this.time = doc.trim.start
    this.syncElements()
    this.planMusic()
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
    return this.composition.doc
  }

  private get segs() {
    return this.composition.scene.segs
  }

  get duration() {
    return programDuration(this.segs)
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
      this.blendLayer = null
    }
    this.requestDraw()
  }

  setWide(wide: boolean) {
    if (wide === this.wide) return
    this.wide = wide
    this.requestDraw()
  }

  setDoc(doc: ScreenProject) {
    if (doc === this.composition.doc) return
    const before = this.composition.doc
    this.composition = makeComposition(doc)
    const moved = before.sources !== doc.sources || before.clips !== doc.clips || before.music !== doc.music
    if (moved) this.syncElements()
    if (moved || before.cuts !== doc.cuts || before.speeds !== doc.speeds || before.trim !== doc.trim) this.planMusic()
    this.applyVolumes()
    if (before.style.aspect !== doc.style.aspect) this.resize()
    this.time = Math.min(Math.max(this.time, doc.trim.start), doc.trim.end)
    if (this.playing && before.clips !== doc.clips) this.activate(this.time)
    if (!this.playing) this.requestDraw()
  }

  /** The waveform data, which ducking reads the voice's level from. */
  setPeaks(peaks: Record<string, Peaks>) {
    if (peaks === this.peaks) return
    this.peaks = peaks
    this.planMusic()
  }

  private planMusic() {
    this.musicPlan = planMusic(this.doc, this.segs, this.peaks, this.duration)
  }

  /** One media element per take and file, made when it appears and dropped when it goes; and the music's. */
  private syncElements() {
    const wanted = this.composition.placed.flatMap((item) => (isTake(item) ? placedSources(item).map((source) => ({ key: `${item.clip.id}:${source.kind}`, clipId: item.clip.id, source })) : []))
    for (const entry of [...this.elements]) {
      const keep = wanted.find((item) => item.key === entry.key && item.source.id === entry.sourceId)
      if (keep) { entry.offset = keep.source.offset; continue }
      this.drop(entry.element)
      entry.gain?.disconnect()
      this.elements = this.elements.filter((item) => item !== entry)
    }
    for (const { key, clipId, source } of wanted) {
      if (this.elements.some((entry) => entry.key === key)) continue
      const url = this.media.url(source.id)
      if (!url) continue
      const element = document.createElement(source.kind === "mic" ? "audio" : "video")
      element.preload = "auto"
      element.src = url
      element.muted = source.kind === "camera"
      if (element instanceof HTMLVideoElement) element.playsInline = true
      element.addEventListener("loadeddata", () => this.requestDraw())
      this.elements.push({ key, clipId, kind: source.kind, element, offset: source.offset, duration: source.duration, gain: null, sourceId: source.id, hasAudio: source.kind === "mic" || (source.kind === "screen" && source.hasAudio) })
    }
    const music = this.doc.music
    if (this.music && this.music.id !== music?.file.id) {
      this.drop(this.music.element)
      this.music.gain?.disconnect()
      this.music = null
    }
    if (music && !this.music) {
      const url = this.media.url(music.file.id)
      if (url) {
        const element = document.createElement("audio")
        element.preload = "auto"
        element.src = url
        this.music = { element, gain: null, id: music.file.id }
      }
    }
    this.connectAudio()
  }

  private drop(element: HTMLMediaElement) {
    element.pause()
    element.removeAttribute("src")
    element.load()
  }

  private connectAudio() {
    if (!this.audio) return
    const connect = (target: { element: HTMLMediaElement; gain: GainNode | null }) => {
      if (target.gain) return
      try {
        const node = this.audio!.createMediaElementSource(target.element)
        target.gain = this.audio!.createGain()
        node.connect(target.gain).connect(this.audio!.destination)
      } catch {
        // Already connected, or the browser can't: plays at the element's own volume.
      }
    }
    for (const entry of this.elements) if (entry.kind !== "camera") connect(entry)
    if (this.music) connect(this.music)
    this.applyVolumes()
  }

  private setGain(target: { element: HTMLMediaElement; gain: GainNode | null }, volume: number) {
    if (target.gain) {
      if (Math.abs(target.gain.gain.value - volume) > 1e-4) target.gain.gain.value = volume
      if (target.element.volume !== 1) target.element.volume = 1
    } else target.element.volume = Math.max(0, Math.min(1, volume))
  }

  /** Every sound at its level for the current moment (volume, the dip across a crossfade, the music's fades and ducking). */
  private applyVolumes(program = this.program) {
    const style = this.doc.style
    const dip = joinGain(this.composition.joins, program)
    for (const entry of this.elements) {
      if (entry.kind === "camera") continue
      const volume = entry.kind === "screen" ? (entry.hasAudio ? style.screenVolume : 0) : style.micVolume
      this.setGain(entry, volume * dip)
    }
    if (this.music) this.setGain(this.music, this.musicPlan ? musicGain(this.musicPlan, program) : 0)
  }

  private of(clipId: string | null, kind: SourceKind) {
    return this.elements.find((entry) => entry.clipId === clipId && entry.kind === kind)
  }

  private picturesFor = (clipId: string | null): Pictures => {
    const picture = (kind: "screen" | "camera"): Picture | null => {
      const element = this.of(clipId, kind)?.element as HTMLVideoElement | undefined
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
    this.wantWallpaper(this.doc)
    return { screen: picture("screen"), camera: this.doc.style.camera.visible ? picture("camera") : null, images: this.images }
  }

  /** Starts loading the picture of `doc`'s wallpaper, if it has one, and draws again once it's there. */
  private wantWallpaper(doc: ScreenProject) {
    const background = doc.style.background
    if (background.kind !== "wallpaper") return
    const key = wallpaperKey(background.id)
    if (this.images.has(key) || this.loadingImages.has(key)) return
    this.loadingImages.add(key)
    void loadWallpaper(wallpaper(background.id)).then((bitmap) => {
      if (!bitmap || this.disposed) return
      this.images.set(key, pictureOf(bitmap, bitmap.width, bitmap.height))
      this.requestDraw()
    }, () => undefined).finally(() => this.loadingImages.delete(key))
  }

  /**
   * Draws another version of the project (a Look's thumbnail) at the current time onto `canvas`, with the frames
   * the preview has now (each take's own). No motion blur or crossfade.
   */
  paintVersion(doc: ScreenProject, canvas: HTMLCanvasElement) {
    const context = canvas.getContext("2d", { alpha: false })
    if (!context) return
    this.wantWallpaper(doc)
    drawFrame(context, makeComposition(doc), this.picturesFor, { width: canvas.width, height: canvas.height, time: this.time, fps: 30 })
  }

  private drawListeners = new Set<() => void>()
  /** Called after each preview frame is drawn (for thumbnails that follow it). */
  onDraw = (listener: () => void) => {
    this.drawListeners.add(listener)
    return () => { this.drawListeners.delete(listener) }
  }

  private clipAt(time: number) {
    return clipAt(this.composition.placed, time)
  }

  /** Draws the frame at the current time (the elements must already be there). */
  draw() {
    const { width, height } = this.canvas
    drawFrame(this.context, this.composition, this.picturesFor, {
      width, height, time: this.time, fps: 60, wide: this.wide && !this.playing,
      scratch: () => (this.layer ??= typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(width, height) : null),
      blendLayer: () => (this.blendLayer ??= typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(width, height) : null),
    })
    const main = this.clipAt(this.time)
    const screen = main && isTake(main) ? this.of(main.clip.id, "screen")?.element : null
    this.canvas.dataset.time = this.time.toFixed(3)
    this.canvas.dataset.clip = main?.clip.kind ?? "none"
    this.canvas.dataset.ready = String(main?.clip.kind === "title" || Boolean(screen && screen.readyState >= 2))
    this.drawListeners.forEach((listener) => listener())
  }

  /** A small JPEG of the frame on screen (for the Recordings list). */
  async snapshot(width = 320): Promise<Blob | null> {
    const height = Math.round((width * this.canvas.height) / Math.max(1, this.canvas.width))
    const copy = document.createElement("canvas")
    copy.width = width
    copy.height = height
    copy.getContext("2d")?.drawImage(this.canvas, 0, 0, width, height)
    return new Promise((resolve) => copy.toBlob(resolve, "image/jpeg", 0.8))
  }

  /** A paused redraw: seek everything in view to the current time, then draw. Coalesced while a seek is in flight. */
  requestDraw() {
    if (this.disposed || this.playing) return
    if (this.seeking) { this.pending = this.time; return }
    this.seeking = true
    void this.seekInView(this.time).then(() => {
      this.seeking = false
      if (this.disposed) return
      this.draw()
      if (this.pending !== null) {
        this.pending = null
        this.requestDraw()
      }
    })
  }

  /** The elements of the clip at `time` seeked there, and those of a clip blending in or out to its held frame. */
  private async seekInView(time: number) {
    const targets: { entry: Element; time: number }[] = []
    const main = this.clipAt(time)
    for (const entry of this.elements) if (entry.clipId === main?.clip.id) targets.push({ entry, time })
    const blend = blendAt(this.composition.joins, sourceToProgram(this.segs, time))
    if (blend) for (const entry of this.elements) if (entry.clipId === blend.clip.clip.id) targets.push({ entry, time: blend.time })
    await Promise.all(targets.map(({ entry, time: at }) => {
      const target = Math.max(0, at - entry.offset)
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
    this.program = sourceToProgram(this.segs, this.time)
    if (this.playing) this.activate(this.time)
    else this.requestDraw()
    this.emit()
  }

  /** The program time of the playhead (time in the finished video). */
  programTime() {
    return sourceToProgram(this.segs, this.time)
  }

  async play() {
    if (this.playing || this.disposed) return
    const segs = this.segs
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
    this.activate(this.time)
    // A click right at the playhead is heard too.
    this.heard = this.program - 0.05
    this.emit()
    const tick = () => {
      if (!this.playing) return
      this.step()
      this.frame = requestAnimationFrame(tick)
    }
    this.frame = requestAnimationFrame(tick)
  }

  /** Starts the clip at `time` playing from there; every other take's elements stop. */
  private activate(time: number) {
    const clip = this.clipAt(time)
    const segment = segmentFrom(this.segs, time)
    this.active = clip?.clip.id ?? null
    this.wall = performance.now()
    this.program = sourceToProgram(this.segs, time)
    for (const entry of this.elements) {
      if (entry.clipId !== this.active) { if (!entry.element.paused) entry.element.pause(); continue }
      const local = time - entry.offset
      entry.element.currentTime = Math.max(0, local)
      entry.element.playbackRate = segment ? segmentSpeedAt(segment, time) : 1
      if (local >= 0 && local < entry.duration) void entry.element.play().catch(() => undefined)
      else entry.element.pause()
    }
    this.applyVolumes(this.program)
    this.syncMusic(this.program, true)
  }

  private syncMusic(program: number, force = false) {
    const music = this.music
    const plan = this.musicPlan
    if (!music) return
    const position = plan ? musicPosition(plan.music, program) : null
    if (position === null || !this.playing) { if (!music.element.paused) music.element.pause(); return }
    if (force || Math.abs(music.element.currentTime - position) > DRIFT * 2) music.element.currentTime = position
    if (music.element.paused) void music.element.play().catch(() => undefined)
  }

  private step() {
    const segs = this.segs
    const now = performance.now()
    const placed = this.clipAt(this.time)
    const screen = placed && isTake(placed) ? this.of(placed.clip.id, "screen") : undefined
    let time: number
    // The playing take's video is the clock; a title card (or a video still loading) runs on the wall clock.
    if (screen && placed?.clip.id === this.active && screen.element.readyState >= 2 && (!screen.element.paused || screen.element.ended)) {
      time = screen.element.ended ? placed.end : screen.element.currentTime + screen.offset
    } else {
      time = programToSource(segs, this.program + ((now - this.wall) / 1000))
      if (this.program + (now - this.wall) / 1000 >= this.duration) time = segs.at(-1)?.sourceEnd ?? time
    }
    this.wall = now
    let segment = segmentFrom(segs, time)
    if (!segment || time >= (segs.at(-1)?.sourceEnd ?? 0) - 1e-3) {
      this.time = segs.at(-1)?.sourceEnd ?? time
      this.pause()
      return
    }
    // In a cut, a trimmed end or past a take's end: jump to the next kept part.
    let jumped = false
    if (time < segment.sourceStart - 0.01) { time = segment.sourceStart; jumped = true }
    segment = segmentFrom(segs, time)!
    const clip = this.clipAt(time)
    if (jumped || clip?.clip.id !== this.active) this.activate(time)
    else {
      // In a speed ramp the rate is eased every frame; the browser keeps the pitch (preservesPitch).
      const rate = segmentSpeedAt(segment, time)
      for (const entry of this.elements) {
        if (entry.clipId !== this.active) continue
        if (Math.abs(entry.element.playbackRate - rate) > 1e-3) entry.element.playbackRate = rate
        if (entry.kind === "screen" && screen) continue
        const target = time - entry.offset
        if (target < 0 || target > (entry.element.duration || entry.duration)) { if (!entry.element.paused) entry.element.pause(); continue }
        if (entry.element.paused) void entry.element.play().catch(() => undefined)
        if (Math.abs(entry.element.currentTime - target) > DRIFT) entry.element.currentTime = target
      }
    }
    this.time = time
    this.program = sourceToProgram(segs, time)
    this.playClicks(this.program)
    this.prepareNext(this.program)
    this.applyVolumes(this.program)
    this.syncMusic(this.program)
    this.draw()
    this.emit()
  }

  /** Plays the click sound for every click passed since the last frame (none after a jump). */
  private playClicks(program: number) {
    const from = this.heard
    this.heard = program
    if (!this.audio || program <= from || program - from > 0.5) return
    const style = cursorOf(this.doc.style)
    if (style.sound === "none") return
    const times = clickSoundTimes(this.doc, this.segs).filter((time) => time > from && time <= program)
    if (!times.length) return
    const key = `${style.sound}:${this.audio.sampleRate}`
    if (this.clickBuffer?.key !== key) {
      const samples = clickSamples(style.sound, this.audio.sampleRate)
      const buffer = this.audio.createBuffer(1, samples.length, this.audio.sampleRate)
      buffer.copyToChannel(samples, 0)
      this.clickBuffer = { key, buffer }
    }
    const gain = this.audio.createGain()
    gain.gain.value = style.volume
    gain.connect(this.audio.destination)
    for (let index = 0; index < times.length; index++) {
      const source = this.audio.createBufferSource()
      source.buffer = this.clickBuffer.buffer
      source.connect(gain)
      source.start()
    }
  }

  /** Keeps the take blending in or out (or coming up next) parked on the frame it will show. */
  private prepareNext(program: number) {
    const blend = blendAt(this.composition.joins, program)
    const upcoming = this.composition.joins.find((join) => join.program > program && join.program - program < PRELOAD)
    const park = (clip: Placed, time: number) => {
      if (clip.clip.id === this.active) return
      for (const entry of this.elements) {
        if (entry.clipId !== clip.clip.id) continue
        if (!entry.element.paused) entry.element.pause()
        const target = Math.max(0, time - entry.offset)
        if (!entry.element.seeking && Math.abs(entry.element.currentTime - target) > 0.04) entry.element.currentTime = target
      }
    }
    if (blend) park(blend.clip, blend.time)
    if (upcoming) park(upcoming.to, upcoming.toTime)
  }

  pause() {
    if (!this.playing) return
    this.playing = false
    cancelAnimationFrame(this.frame)
    for (const entry of this.elements) entry.element.pause()
    this.music?.element.pause()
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
    if (this.music) this.drop(this.music.element)
    this.bitmaps.forEach((bitmap) => bitmap.close())
    void this.audio?.close().catch(() => undefined)
    this.listeners.clear()
  }
}
