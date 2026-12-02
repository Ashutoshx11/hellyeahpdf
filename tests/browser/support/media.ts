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
      const data = new Float32Array(rate * spec.seconds * 2)
      for (let i = 0; i < rate * spec.seconds; i++) {
        const value = Math.sin((2 * Math.PI * 440 * i) / rate) * 0.3
        data[i] = value
        data[rate * spec.seconds + i] = value
      }
      const sample = new M.AudioSample({ data, format: "f32-planar", numberOfChannels: 2, sampleRate: rate, timestamp: 0 })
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
