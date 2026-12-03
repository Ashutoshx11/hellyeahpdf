/**
 * The media a project uses, on the page: the Blobs (for autosave, project files and the export) and what the
 * preview draws from them: pictures as ImageBitmaps and clips as muted <video> elements seeked to the frame's time.
 * Music is decoded to PCM once. Nothing leaves the device.
 */

import { clipTime, type MediaFrame, type MediaSource } from "@/lib/motion/render"
import type { MediaAsset, MediaKind } from "@/lib/motion/project"

import { makeId } from "../model/templates"

export type Pcm = { sampleRate: number; channels: Float32Array[] }

const MAX_BYTES = 1024 * 1024 * 1024

function kindOf(file: Blob & { name?: string }): MediaKind | null {
  if (file.type.startsWith("image/")) return "image"
  if (file.type.startsWith("video/")) return "video"
  if (file.type.startsWith("audio/")) return "audio"
  const extension = file.name?.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? ""
  if (["png", "jpg", "jpeg", "webp", "gif", "avif", "svg"].includes(extension)) return "image"
  if (["mp4", "m4v", "webm", "mov"].includes(extension)) return "video"
  if (["mp3", "wav", "m4a", "aac", "ogg", "oga", "opus", "flac"].includes(extension)) return "audio"
  return null
}

function videoElement(blob: Blob) {
  const video = document.createElement("video")
  video.muted = true
  video.playsInline = true
  video.preload = "auto"
  video.src = URL.createObjectURL(blob)
  return video
}

function waitFor(target: HTMLMediaElement, event: string) {
  return new Promise<void>((resolve, reject) => {
    const ok = () => { cleanup(); resolve() }
    const fail = () => { cleanup(); reject(new Error("unreadable")) }
    const cleanup = () => { target.removeEventListener(event, ok); target.removeEventListener("error", fail) }
    target.addEventListener(event, ok)
    target.addEventListener("error", fail)
  })
}

export async function decodeSong(blob: Blob): Promise<Pcm> {
  const context = new OfflineAudioContext(2, 1, 48_000)
  const buffer = await context.decodeAudioData(await blob.arrayBuffer())
  const channels = Array.from({ length: Math.min(2, buffer.numberOfChannels) }, (_, index) => buffer.getChannelData(index))
  return { sampleRate: buffer.sampleRate, channels }
}

export class MediaLibrary {
  private blobs = new Map<string, Blob>()
  private images = new Map<string, MediaFrame>()
  private videos = new Map<string, { element: HTMLVideoElement; duration: number }>()
  private songs = new Map<string, Promise<Pcm>>()
  private used = new Set<string>()
  private listeners = new Set<() => void>()
  version = 0
  /** Set by the player: while playing, clips play along instead of seeking every frame. */
  playing = false

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  private changed() {
    this.version++
    for (const listener of this.listeners) listener()
  }

  get(id: string) {
    return this.blobs.get(id)
  }

  all() {
    return new Map(this.blobs)
  }

  /** Reads a file the person added, returning its description for the document. */
  async add(file: File, only?: MediaKind[]): Promise<MediaAsset> {
    const kind = kindOf(file)
    if (!kind || (only && !only.includes(kind))) throw new Error(`“${file.name}” isn’t ${only?.includes("audio") ? "a music file" : only?.includes("video") ? "a picture or a video" : "a picture"} this tool can use.`)
    if (file.size > MAX_BYTES) throw new Error(`“${file.name}” is over 1 GB. Try a shorter or smaller file.`)
    const id = makeId()
    const asset: MediaAsset = { id, name: file.name, type: file.type || "application/octet-stream", size: file.size, kind, width: 1, height: 1, duration: 0 }
    if (kind === "image") {
      const frame = await this.decodeImage(file).catch(() => null)
      if (!frame) throw new Error(`“${file.name}” couldn’t be read. Try a PNG or JPEG.`)
      this.images.set(id, frame)
      Object.assign(asset, { width: frame.width, height: frame.height })
    } else if (kind === "video") {
      const element = videoElement(file)
      try {
        await waitFor(element, "loadeddata")
      } catch {
        throw new Error(`“${file.name}” can’t be played in this browser. Try an MP4 (H.264) or WebM clip.`)
      }
      this.videos.set(id, { element, duration: element.duration })
      Object.assign(asset, { width: element.videoWidth, height: element.videoHeight, duration: element.duration })
    } else {
      const song = decodeSong(file)
      this.songs.set(id, song)
      try {
        const pcm = await song
        asset.duration = pcm.channels[0].length / pcm.sampleRate
      } catch {
        this.songs.delete(id)
        throw new Error(`“${file.name}” couldn’t be decoded. Try an MP3, M4A or WAV.`)
      }
    }
    this.blobs.set(id, file)
    this.changed()
    return asset
  }

  private async decodeImage(blob: Blob): Promise<MediaFrame> {
    const bitmap = await createImageBitmap(blob)
    return { source: bitmap, width: bitmap.width, height: bitmap.height, still: true }
  }

  /** Restores saved media (autosave or a project file). */
  async load(blobs: Map<string, Blob>, media: Record<string, MediaAsset>) {
    for (const [id, blob] of blobs) {
      const asset = media[id]
      if (!asset) continue
      this.blobs.set(id, blob)
      if (asset.kind === "image") {
        const frame = await this.decodeImage(blob).catch(() => null)
        if (frame) this.images.set(id, frame)
      } else if (asset.kind === "video") {
        const element = videoElement(blob)
        this.videos.set(id, { element, duration: asset.duration })
        void waitFor(element, "loadeddata").then(() => this.changed(), () => undefined)
      }
    }
    this.changed()
  }

  /** Forgets everything (a new or opened project). */
  clear() {
    for (const frame of this.images.values()) (frame.source as ImageBitmap).close?.()
    for (const { element } of this.videos.values()) { URL.revokeObjectURL(element.src); element.removeAttribute("src"); element.load() }
    this.blobs.clear()
    this.images.clear()
    this.videos.clear()
    this.songs.clear()
    this.changed()
  }

  song(id: string): Promise<Pcm> | null {
    const cached = this.songs.get(id)
    if (cached) return cached
    const blob = this.blobs.get(id)
    if (!blob) return null
    const song = decodeSong(blob)
    this.songs.set(id, song)
    song.catch(() => this.songs.delete(id))
    return song
  }

  /** Called before drawing a frame; clips not drawn in it are paused afterwards. */
  beginFrame() {
    this.used.clear()
  }

  endFrame() {
    for (const [id, { element }] of this.videos) if (!this.used.has(id) && !element.paused) element.pause()
  }

  /** What the renderer draws from, on the page. `onReady` is called when a clip has seeked to the asked-for frame. */
  source(onReady: () => void): MediaSource {
    return {
      frame: (id, time) => {
        const image = this.images.get(id)
        if (image) return image
        const video = this.videos.get(id)
        if (!video) return null
        this.used.add(id)
        const { element } = video
        const duration = Number.isFinite(element.duration) ? element.duration : video.duration
        const target = clipTime(time, duration)
        if (this.playing) {
          if (element.paused) void element.play().catch(() => undefined)
          if (Math.abs(element.currentTime - target) > 0.25) element.currentTime = target
        } else {
          if (!element.paused) element.pause()
          if (Math.abs(element.currentTime - target) > 0.02 && !element.seeking) {
            element.currentTime = target
            element.addEventListener("seeked", onReady, { once: true })
          }
        }
        if (element.readyState < 2) return null
        return { source: element, width: element.videoWidth, height: element.videoHeight, still: false }
      },
    }
  }
}
