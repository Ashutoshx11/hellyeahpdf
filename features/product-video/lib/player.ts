/**
 * The preview: draws the document at the playhead on a canvas with the same renderer as the export, plays it in
 * real time with requestAnimationFrame, and plays the fitted music through Web Audio, in step with the picture.
 */

import { documentDuration, renderLaunchFrame, renderTypographyFrame } from "@/lib/motion/render"
import type { LaunchProject, Music, TypographyProject } from "@/lib/motion/project"
import { renderMusic } from "@/lib/motion/timing"

import type { MediaLibrary, Pcm } from "./media-library"

type Doc = LaunchProject | TypographyProject

/** The song cut, looped and faded to the video, at the song's rate. */
export async function fittedMusic(library: MediaLibrary, music: Music | null, length: number): Promise<Pcm | null> {
  if (!music || length <= 0) return null
  const song = await library.song(music.assetId)?.catch(() => null)
  if (!song) return null
  return { sampleRate: song.sampleRate, channels: renderMusic(song.channels, song.sampleRate, length, music) }
}

/** Seconds into the project for the idle poster frame; by then the first scene's text has animated in. */
const POSTER_TIME = 2.5

export class MotionPlayer {
  private frame = 0
  private startedAt = 0
  private startTime = 0
  private audio: AudioContext | null = null
  private node: AudioBufferSourceNode | null = null
  private music: { key: string; buffer: AudioBuffer | null } = { key: "", buffer: null }
  private listeners = new Set<() => void>()
  private redraw = () => this.draw()
  time = 0
  playing = false
  doc: Doc
  /** Until the user plays or seeks, the idle preview shows a poster frame (the opening title fully in) instead of
   * the empty first frame, the way a video player shows a poster. Playback still starts at 0:00. */
  private touched = false

  constructor(private canvas: HTMLCanvasElement, private library: MediaLibrary, doc: Doc) {
    this.doc = doc
  }

  get duration() {
    return documentDuration(this.doc)
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  private emit() {
    for (const listener of this.listeners) listener()
  }

  setDoc(doc: Doc) {
    this.doc = doc
    if (this.time > this.duration) this.time = this.duration
    void this.prepareMusic()
    if (!this.playing) this.draw()
  }

  /** Draws the frame at the playhead at the canvas's current pixel size. */
  draw() {
    const ctx = this.canvas.getContext("2d")
    if (!ctx) return
    const size = { width: this.canvas.width, height: this.canvas.height }
    const source = this.library.source(this.redraw)
    this.library.beginFrame()
    const time = !this.touched && !this.playing && this.time === 0 ? Math.min(POSTER_TIME, this.duration / 2) : this.time
    const t = Math.min(time, Math.max(0, this.duration - 1 / 60))
    if (this.doc.kind === "launch") renderLaunchFrame(ctx, size, this.doc, source, t)
    else {
      ctx.clearRect(0, 0, size.width, size.height)
      renderTypographyFrame(ctx, size, this.doc, source, t)
    }
    this.library.endFrame()
  }

  private async prepareMusic() {
    if (this.doc.kind !== "launch" || !this.doc.music) { this.music = { key: "", buffer: null }; return }
    const length = this.duration
    const key = JSON.stringify([this.doc.music, length.toFixed(3)])
    if (this.music.key === key) return
    this.music = { key, buffer: null }
    const pcm = await fittedMusic(this.library, this.doc.music, length)
    if (!pcm || this.music.key !== key) return
    const buffer = new AudioBuffer({ length: pcm.channels[0].length, numberOfChannels: pcm.channels.length, sampleRate: pcm.sampleRate })
    pcm.channels.forEach((channel, index) => buffer.copyToChannel(channel as Float32Array<ArrayBuffer>, index))
    this.music = { key, buffer }
    if (this.playing) this.startAudio()
  }

  private startAudio() {
    this.stopAudio()
    const buffer = this.music.buffer
    if (!buffer) return
    this.audio ??= new AudioContext()
    void this.audio.resume()
    const node = this.audio.createBufferSource()
    node.buffer = buffer
    node.connect(this.audio.destination)
    node.start(0, Math.min(this.time, buffer.duration))
    this.node = node
  }

  private stopAudio() {
    try { this.node?.stop() } catch { /* already stopped */ }
    this.node?.disconnect()
    this.node = null
  }

  play() {
    if (this.playing) return
    this.touched = true
    if (this.time >= this.duration - 0.05) this.time = 0
    this.playing = true
    this.library.playing = true
    this.startedAt = performance.now()
    this.startTime = this.time
    void this.prepareMusic().then(() => { if (this.playing && !this.node) this.startAudio() })
    const tick = () => {
      if (!this.playing) return
      this.time = this.startTime + (performance.now() - this.startedAt) / 1000
      if (this.time >= this.duration) {
        this.time = this.duration
        this.pause()
        return
      }
      this.draw()
      this.emit()
      this.frame = requestAnimationFrame(tick)
    }
    this.frame = requestAnimationFrame(tick)
    this.emit()
  }

  pause() {
    cancelAnimationFrame(this.frame)
    this.playing = false
    this.library.playing = false
    this.stopAudio()
    this.draw()
    this.emit()
  }

  toggle() {
    if (this.playing) this.pause()
    else this.play()
  }

  seek(time: number) {
    this.touched = true
    this.time = Math.min(Math.max(0, time), this.duration)
    if (this.playing) {
      this.startTime = this.time
      this.startedAt = performance.now()
      this.startAudio()
    } else this.draw()
    this.emit()
  }

  dispose() {
    cancelAnimationFrame(this.frame)
    this.playing = false
    this.library.playing = false
    this.stopAudio()
    void this.audio?.close()
    this.listeners.clear()
  }
}
