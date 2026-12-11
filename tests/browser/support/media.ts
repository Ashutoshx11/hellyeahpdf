import { readFile } from "node:fs/promises"
import { join } from "node:path"
import type { BrowserContext, Page } from "@playwright/test"

// Test videos are made in the page by Mediabunny (the same library the app uses) from a canvas and an
// oscillator, so no binary fixtures are committed. The library is served to the page from node_modules.

const bundle = join(process.cwd(), "node_modules", "mediabunny", "dist", "bundles", "mediabunny.min.mjs")
export const MEDIABUNNY_URL = "/__test__/mediabunny.mjs"

export async function serveMediabunny(context: BrowserContext) {
  const body = await readFile(bundle)
  await context.route(`**${MEDIABUNNY_URL}`, (route) => route.fulfill({ body, contentType: "text/javascript" }))
}

export type VideoSpec = {
  container: "mp4" | "webm" | "mov" | "mkv"
  video: "avc" | "vp9" | "vp8"
  audio?: "opus" | "aac" | null
  width: number
  height: number
  seconds: number
  fps: number
  /** Bits per second; high by default so compressing has something to remove. */
  bitrate?: number
  /**
   * "quadrants" paints four flat colours (red top left, green top right, blue bottom left, white bottom right) so
   * crops and pads can be checked pixel by pixel; "corner" is a still screen where only a small box near the top
   * right corner changes, from 2 s to 3.5 s (like typing into a search field); "pointer" is a light app with a mouse
   * pointer that moves to (0.6, 0.5) from 1 to 2 s, where a button turns blue at 2.6 s, then to (0.3, 0.7) from 3 to
   * 3.8 s, where a panel opens at 4.4 s (two clicks); "thirds" is red for the first third of the clip, green for the
   * second and blue for the last, so the order of time can be read from the colour; the default is moving shapes and
   * noise.
   */
  pattern?: "noise" | "quadrants" | "solid" | "corner" | "box" | "pointer" | "thirds"
  /** For "solid": the colour every frame is filled with; for "box": the colour of a box over the middle 40% of a black frame. */
  color?: string
  /** Pitch of the test tone, 440 Hz by default. */
  tone?: number
  /** Seconds of no audio track at the start (the sound starts later than the picture), 0 by default. */
  audioStart?: number
}

/** Makes a video in the page: moving shapes and noise (so it doesn't compress to nothing) and a 440 Hz tone. */
export async function makeVideo(page: Page, spec: VideoSpec) {
  const base64 = await page.evaluate(async ({ spec, url }) => {
    const M = await import(/* webpackIgnore: true */ url)
    if (spec.audio === "aac" && !(await M.canEncodeAudio("aac"))) throw new Error("This browser has no AAC encoder for fixtures")
    const format = spec.container === "mp4" ? new M.Mp4OutputFormat() : spec.container === "mov" ? new M.MovOutputFormat() : spec.container === "mkv" ? new M.MkvOutputFormat() : new M.WebMOutputFormat()
    const output = new M.Output({ format, target: new M.BufferTarget() })
    const canvas = new OffscreenCanvas(spec.width, spec.height)
    const context = canvas.getContext("2d")!
    const video = new M.CanvasSource(canvas, { codec: spec.video, bitrate: spec.bitrate ?? 6_000_000, keyFrameInterval: 1 })
    output.addVideoTrack(video, { frameRate: spec.fps })
    const audio = spec.audio ? new M.AudioSampleSource({ codec: spec.audio, bitrate: 128_000 }) : null
    if (audio) output.addAudioTrack(audio)
    await output.start()
    let seed = 11
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    const frames = Math.round(spec.seconds * spec.fps)
    for (let index = 0; index < frames; index++) {
      const t = index / spec.fps
      if (spec.pattern === "box") {
        context.fillStyle = "#000000"
        context.fillRect(0, 0, spec.width, spec.height)
        context.fillStyle = spec.color ?? "#ff0000"
        context.fillRect(spec.width * 0.3, spec.height * 0.3, spec.width * 0.4, spec.height * 0.4)
        await video.add(t, 1 / spec.fps)
        continue
      }
      if (spec.pattern === "thirds") {
        const part = Math.min(2, Math.floor((t / spec.seconds) * 3))
        context.fillStyle = ["#ff0000", "#00ff00", "#0000ff"][part]
        context.fillRect(0, 0, spec.width, spec.height)
        await video.add(t, 1 / spec.fps)
        continue
      }
      if (spec.pattern === "solid") {
        context.fillStyle = spec.color ?? "#ff0000"
        context.fillRect(0, 0, spec.width, spec.height)
        await video.add(t, 1 / spec.fps)
        continue
      }
      if (spec.pattern === "corner") {
        const { width: w, height: h } = spec
        context.fillStyle = "#1f2937"; context.fillRect(0, 0, w, h)
        context.fillStyle = "#e5e7eb"; context.fillRect(w * 0.05, h * 0.25, w * 0.5, h * 0.6)
        context.fillStyle = "#3b82f6"; context.fillRect(w * 0.6, h * 0.4, w * 0.3, h * 0.08)
        context.fillStyle = "#374151"; context.fillRect(w * 0.82, h * 0.04, w * 0.14, h * 0.16)
        // "Typing": a light bar that fills the box from the left, a little more every frame.
        if (t >= 2 && t < 3.5) {
          context.fillStyle = "#f9fafb"
          context.fillRect(w * 0.825, h * 0.05, w * 0.13 * ((t - 2) / 1.5 + 1 / 45), h * 0.14)
        }
        await video.add(t, 1 / spec.fps)
        continue
      }
      if (spec.pattern === "pointer") {
        const { width: w, height: h } = spec
        const ease = (from: number, to: number, a: number, b: number) => from + (to - from) * Math.min(1, Math.max(0, (t - a) / (b - a)))
        const [px, py] = t < 3 ? [ease(0.2, 0.6, 1, 2), ease(0.2, 0.5, 1, 2)] : [ease(0.6, 0.3, 3, 3.8), ease(0.5, 0.7, 3, 3.8)]
        context.fillStyle = "#e5e7eb"; context.fillRect(0, 0, w, h)
        context.fillStyle = "#cbd5e1"; context.fillRect(0, 0, w, h * 0.08)
        context.fillStyle = t >= 2.6 ? "#2563eb" : "#f8fafc"; context.fillRect(w * 0.52, h * 0.45, w * 0.16, h * 0.1)
        if (t >= 4.4) { context.fillStyle = "#334155"; context.fillRect(w * 0.08, h * 0.15, w * 0.5, h * 0.45) }
        // The pointer: a black arrow with a white edge, 24 px tall.
        const arrow = [[0, 0], [0, 15.6], [3.7, 12.2], [6.3, 18], [8.9, 16.9], [6.4, 11.3], [11.2, 11.3]]
        context.save()
        context.translate(px * w, py * h)
        context.scale(24 / 18, 24 / 18)
        context.beginPath()
        arrow.forEach(([x, y], at) => (at ? context.lineTo(x, y) : context.moveTo(x, y)))
        context.closePath()
        context.lineWidth = 1.5
        context.strokeStyle = "#ffffff"
        context.fillStyle = "#000000"
        context.fill()
        context.stroke()
        context.restore()
        await video.add(t, 1 / spec.fps)
        continue
      }
      if (spec.pattern === "quadrants") {
        const halfW = spec.width / 2
        const halfH = spec.height / 2
        context.fillStyle = "#ff0000"; context.fillRect(0, 0, halfW, halfH)
        context.fillStyle = "#00ff00"; context.fillRect(halfW, 0, halfW, halfH)
        context.fillStyle = "#0000ff"; context.fillRect(0, halfH, halfW, halfH)
        context.fillStyle = "#ffffff"; context.fillRect(halfW, halfH, halfW, halfH)
        await video.add(t, 1 / spec.fps)
        continue
      }
      const gradient = context.createLinearGradient(0, 0, spec.width, spec.height)
      gradient.addColorStop(0, `hsl(${(t * 90) % 360} 70% 40%)`)
      gradient.addColorStop(1, `hsl(${(t * 90 + 180) % 360} 70% 60%)`)
      context.fillStyle = gradient
      context.fillRect(0, 0, spec.width, spec.height)
      for (let dot = 0; dot < 400; dot++) {
        context.fillStyle = `hsl(${random() * 360} 80% ${30 + random() * 50}%)`
        context.fillRect(random() * spec.width, random() * spec.height, 2 + random() * 12, 2 + random() * 12)
      }
      context.fillStyle = "#fff"
      context.beginPath()
      context.arc((t / spec.seconds) * spec.width, spec.height / 2, spec.height / 6, 0, Math.PI * 2)
      context.fill()
      await video.add(t, 1 / spec.fps)
    }
    if (audio) {
      const rate = 48_000
      const start = spec.audioStart ?? 0
      const length = Math.round(rate * (spec.seconds - start))
      const data = new Float32Array(length * 2)
      for (let i = 0; i < length; i++) {
        const value = Math.sin((2 * Math.PI * (spec.tone ?? 440) * i) / rate) * 0.3
        data[i] = value
        data[length + i] = value
      }
      const sample = new M.AudioSample({ data, format: "f32-planar", numberOfChannels: 2, sampleRate: rate, timestamp: start })
      await audio.add(sample)
      sample.close()
    }
    await output.finalize()
    const bytes = new Uint8Array(output.target.buffer)
    let binary = ""
    for (let offset = 0; offset < bytes.length; offset += 0x8000) binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000))
    return btoa(binary)
  }, { spec, url: MEDIABUNNY_URL })
  return Buffer.from(base64, "base64")
}

/** Makes a sound file in the page: a sine tone, Opus in WebM. */
export async function makeAudio(page: Page, spec: { seconds: number; tone: number }) {
  const base64 = await page.evaluate(async ({ spec, url }) => {
    const M = await import(/* webpackIgnore: true */ url)
    const output = new M.Output({ format: new M.WebMOutputFormat(), target: new M.BufferTarget() })
    const audio = new M.AudioSampleSource({ codec: "opus", bitrate: 96_000 })
    output.addAudioTrack(audio)
    await output.start()
    const rate = 48_000
    const frames = Math.round(rate * spec.seconds)
    const data = new Float32Array(frames * 2)
    for (let i = 0; i < frames; i++) {
      const value = Math.sin((2 * Math.PI * spec.tone * i) / rate) * 0.3
      data[i] = value
      data[frames + i] = value
    }
    const sample = new M.AudioSample({ data, format: "f32-planar", numberOfChannels: 2, sampleRate: rate, timestamp: 0 })
    await audio.add(sample)
    sample.close()
    await output.finalize()
    const bytes = new Uint8Array(output.target.buffer)
    let binary = ""
    for (let offset = 0; offset < bytes.length; offset += 0x8000) binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000))
    return btoa(binary)
  }, { spec, url: MEDIABUNNY_URL })
  return Buffer.from(base64, "base64")
}

export type Probed = { container: string; duration: number; video: { codec: string | null; width: number; height: number } | null; audio: { codec: string | null; channels: number; sampleRate: number } | null }

/** Reads a result back with Mediabunny in the page: container, duration, tracks. */
export async function probe(page: Page, bytes: Uint8Array): Promise<Probed> {
  return page.evaluate(async ({ base64, url }) => {
    const M = await import(/* webpackIgnore: true */ url)
    const data = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))
    const input = new M.Input({ source: new M.BufferSource(data), formats: M.ALL_FORMATS })
    const format = await input.getFormat()
    const video = await input.getPrimaryVideoTrack()
    const audio = await input.getPrimaryAudioTrack()
    return {
      container: format.name,
      duration: await input.computeDuration(),
      video: video ? { codec: await video.getCodec(), width: await video.getDisplayWidth(), height: await video.getDisplayHeight() } : null,
      audio: audio ? { codec: await audio.getCodec(), channels: await audio.getNumberOfChannels(), sampleRate: await audio.getSampleRate() } : null,
    }
  }, { base64: Buffer.from(bytes).toString("base64"), url: MEDIABUNNY_URL })
}

/** Colours at points of the frame shown at `time` in a result, read back with Mediabunny in the page. */
export async function pixelsAt(page: Page, bytes: Uint8Array, time: number, points: [number, number][]): Promise<[number, number, number][]> {
  return page.evaluate(async ({ base64, url, time, points }) => {
    const M = await import(/* webpackIgnore: true */ url)
    const data = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))
    const input = new M.Input({ source: new M.BufferSource(data), formats: M.ALL_FORMATS })
    const track = await input.getPrimaryVideoTrack()
    const sink = new M.CanvasSink(track)
    const wrapped = await sink.getCanvas(time)
    const context = (wrapped.canvas as OffscreenCanvas).getContext("2d")!
    return points.map(([x, y]) => {
      const [r, g, b] = context.getImageData(x, y, 1, 1).data
      return [r, g, b] as [number, number, number]
    })
  }, { base64: Buffer.from(bytes).toString("base64"), url: MEDIABUNNY_URL, time, points })
}

/** Which flat colour a pixel is, allowing for compression: "red", "green", "blue", "white", "black", or the raw value. */
export function colourName([r, g, b]: [number, number, number]) {
  const high = (value: number) => value > 170
  const low = (value: number) => value < 90
  if (high(r) && low(g) && low(b)) return "red"
  if (low(r) && high(g) && low(b)) return "green"
  if (low(r) && low(g) && high(b)) return "blue"
  if (high(r) && low(g) && high(b)) return "magenta"
  if (high(r) && high(g) && high(b)) return "white"
  if (r < 40 && g < 40 && b < 40) return "black"
  return `rgb(${r},${g},${b})`
}

/** Loudness (RMS) and pitch (from upward zero crossings) of a result's first channel between two times. */
export async function audioStats(page: Page, bytes: Uint8Array, start: number, end: number): Promise<{ rms: number; frequency: number }> {
  return page.evaluate(async ({ base64, url, start, end }) => {
    const M = await import(/* webpackIgnore: true */ url)
    const data = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))
    const input = new M.Input({ source: new M.BufferSource(data), formats: M.ALL_FORMATS })
    const track = await input.getPrimaryAudioTrack()
    const values: number[] = []
    let rate = 48_000
    for await (const sample of new M.AudioSampleSink(track).samples(start, end)) {
      rate = sample.sampleRate
      const from = Math.max(0, Math.round((start - sample.timestamp) * rate))
      const to = Math.min(sample.numberOfFrames, Math.round((end - sample.timestamp) * rate))
      if (to > from) {
        const plane = new Float32Array(to - from)
        sample.copyTo(plane, { planeIndex: 0, format: "f32-planar", frameOffset: from, frameCount: to - from })
        values.push(...plane)
      }
      sample.close()
    }
    let sum = 0
    let crossings = 0
    for (let index = 0; index < values.length; index++) {
      sum += values[index] ** 2
      if (index && values[index - 1] < 0 && values[index] >= 0) crossings++
    }
    return { rms: Math.sqrt(sum / Math.max(1, values.length)), frequency: crossings / (values.length / rate) }
  }, { base64: Buffer.from(bytes).toString("base64"), url: MEDIABUNNY_URL, start, end })
}
