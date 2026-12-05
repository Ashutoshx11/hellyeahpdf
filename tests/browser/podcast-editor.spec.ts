import { existsSync } from "node:fs"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"
import JSZip from "jszip"
import { expect, test, type BrowserContext, type Locator, type Page } from "./support/test"

import { LoudnessMeter } from "../../lib/audio/loudness"
import { encodeWav } from "../../lib/speech/model/wav"
import { readId3 } from "../../features/podcast-editor/model/id3"
import { makeWav, readWav, type Part, type Wav } from "./support/audio"
import { pixelsAt, probe, serveMediabunny } from "./support/media"

// Test audio is written here as WAV (tones and silences of known length and level), so the exported mix can be
// checked sample by sample against what the clips should add up to.

const RATE = 48_000

const errors = new WeakMap<Page, string[]>()

test.beforeEach(async ({ page, context }) => {
  const list: string[] = []
  errors.set(page, list)
  page.on("pageerror", (error) => list.push(error.message))
  await serveMediabunny(context)
})

test.afterEach(async ({ page }) => expect(errors.get(page)).toEqual([]))

/* ------------------------------------------------------------ helpers */

type Upload = { name: string; buffer: Buffer; mimeType: string }

const wavFile = (name: string, parts: Part[], options?: { channels?: number }): Upload => ({ name, buffer: makeWav(parts, options), mimeType: "audio/wav" })

/** The samples makeWav writes, as the 16-bit values read back. */
function samplesOf(parts: Part[]) {
  const total = parts.reduce((sum, part) => sum + Math.round(part.seconds * RATE), 0)
  const out = new Float32Array(total)
  let frame = 0
  for (const part of parts) {
    const count = Math.round(part.seconds * RATE)
    for (let index = 0; index < count; index++, frame++) out[frame] = Math.round((part.amplitude ?? 0) * Math.sin((2 * Math.PI * (part.hz ?? 440) * index) / RATE) * 32767) / 32768
  }
  return out
}

async function open(page: Page) {
  await page.goto("/tools/podcast-editor")
  await expect(page.getByRole("button", { name: "Add audio to Host" })).toBeVisible()
}

/** Adds recordings to a track and waits until they're read and on it. */
async function addAudio(page: Page, track: string, files: Upload[]) {
  const before = await clipsOn(page, track).count()
  const chooser = page.waitForEvent("filechooser")
  await page.getByRole("button", { name: `Add audio to ${track}` }).click()
  await (await chooser).setFiles(files)
  await expect(clipsOn(page, track)).toHaveCount(before + files.length, { timeout: 30_000 })
}

const lane = (page: Page, track: string) => page.getByLabel(`${track} track`, { exact: true })
const clipsOn = (page: Page, track: string) => lane(page, track).getByTestId("clip")

async function ready(page: Page) {
  await expect(page.getByTestId("clip-loading")).toHaveCount(0, { timeout: 30_000 })
}

async function starts(page: Page, track: string) {
  return clipsOn(page, track).evaluateAll((items) => items.map((item) => Number((item as HTMLElement).dataset.start)))
}

async function durations(page: Page, track: string) {
  return clipsOn(page, track).evaluateAll((items) => items.map((item) => Number((item as HTMLElement).dataset.duration)))
}

/** Drags a clip (or one of its edges) sideways by `dx` pixels. */
async function drag(page: Page, clip: Locator, dx: number, edge?: "start" | "end") {
  const box = (await clip.boundingBox())!
  const x = edge === "start" ? box.x + 3 : edge === "end" ? box.x + box.width - 3 : box.x + box.width / 2
  const y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  for (let step = 1; step <= 8; step++) await page.mouse.move(x + (dx * step) / 8, y)
  await page.mouse.up()
}

const tab = (page: Page, name: string) => page.getByRole("tab", { name, exact: true }).click()
/** The open tab's panel: the left panel edits (Clip, Episode, Chapters), the right one publishes (Transcript, Audiogram, Export). */
const panel = (page: Page, name: string) => page.getByRole("tabpanel", { name, exact: true })

async function download(page: Page, click: () => Promise<void>, timeout = 60_000) {
  const [file] = await Promise.all([page.waitForEvent("download", { timeout }), click()])
  return { name: file.suggestedFilename(), bytes: new Uint8Array(await readFile((await file.path())!)) }
}

async function exportAs(page: Page, format: "WAV" | "MP3" | "M4A" | "OGG" | "FLAC", channels: "Stereo" | "Mono" = "Stereo", timeout = 60_000) {
  await tab(page, "Export")
  await page.getByRole("button", { name: format, exact: true }).click()
  await panel(page, "Export").getByRole("button", { name: channels, exact: true }).click()
  return download(page, () => page.getByRole("button", { name: `Export ${format}` }).click(), timeout)
}

const exportWav = async (page: Page, channels: "Stereo" | "Mono" = "Stereo") => readWav((await exportAs(page, "WAV", channels)).bytes)

/** Largest difference between the export and the expected signal from `from` to `to` seconds (every channel). */
function maxError(wav: Wav, expected: (frame: number) => number, from: number, to: number) {
  let worst = 0
  for (const channel of wav.samples) {
    for (let frame = Math.round(from * RATE); frame < Math.round(to * RATE); frame++) worst = Math.max(worst, Math.abs(channel[frame] - expected(frame)))
  }
  return worst
}

const at = (samples: Float32Array, frame: number) => (frame >= 0 && frame < samples.length ? samples[frame] : 0)

/** How loud `part` is inside the export, in dB: the least-squares gain of `part` in what's left after `minus`. */
function gainDb(wav: Wav, part: (frame: number) => number, minus: (frame: number) => number, from: number, to: number) {
  let dot = 0
  let power = 0
  for (let frame = Math.round(from * RATE); frame < Math.round(to * RATE); frame++) {
    const reference = part(frame)
    dot += (wav.samples[0][frame] - minus(frame)) * reference
    power += reference * reference
  }
  return 20 * Math.log10(dot / power)
}

function lufs(wav: Wav) {
  const meter = new LoudnessMeter(wav.rate, wav.channels)
  meter.push(wav.samples)
  return meter.integrated()
}

/* ------------------------------------------------------------ the timeline and the mix */

test("builds a two-voice episode with music: move, trim, split, undo, crossfade, mute and solo, and the WAV is that mix", async ({ page }) => {
  test.setTimeout(120_000)
  const hostParts = [{ seconds: 4, amplitude: 0.2, hz: 440 }]
  const guestParts = [{ seconds: 4, amplitude: 0.2, hz: 660 }]
  const musicParts = [{ seconds: 8, amplitude: 0.1, hz: 220 }]
  const host = samplesOf(hostParts)
  const music = samplesOf(musicParts)

  await open(page)
  await addAudio(page, "Host", [wavFile("host.wav", hostParts)])
  await addAudio(page, "Guest", [wavFile("guest.wav", guestParts)])
  await addAudio(page, "Music", [wavFile("music.wav", musicParts, { channels: 2 })])
  await ready(page)
  expect(await starts(page, "Host")).toEqual([0])
  expect(await starts(page, "Guest")).toEqual([0])
  expect(await durations(page, "Music")).toEqual([8])

  // Drag the guest along: it snaps to the end of the host's clip.
  await drag(page, clipsOn(page, "Guest").first(), 76)
  expect(await starts(page, "Guest")).toEqual([4])
  // Trim the music's end back by about two seconds.
  await drag(page, clipsOn(page, "Music").first(), -40, "end")
  const [musicLength] = await durations(page, "Music")
  expect(musicLength).toBeGreaterThan(5.9)
  expect(musicLength).toBeLessThan(6.1)

  // Split the host at 2 s with the keyboard, then undo and redo it.
  await clipsOn(page, "Host").first().click()
  await page.getByRole("button", { name: "Go to start" }).click()
  await page.keyboard.press("ArrowRight")
  await page.keyboard.press("ArrowRight")
  await expect(page.getByTestId("playhead")).toHaveAttribute("data-time", "2.000")
  await page.keyboard.press("s")
  expect(await starts(page, "Host")).toEqual([0, 2])
  await page.keyboard.press("Control+z")
  expect(await starts(page, "Host")).toEqual([0])
  await page.keyboard.press("Control+Shift+z")
  expect(await starts(page, "Host")).toEqual([0, 2])

  // Overlap the two halves by half a second: an equal-power crossfade.
  await clipsOn(page, "Host").first().click()
  await tab(page, "Clip")
  await page.getByRole("spinbutton", { name: "Crossfade with next" }).fill("0.5")
  await page.getByRole("spinbutton", { name: "Crossfade with next" }).press("Enter")
  await page.getByRole("button", { name: "Crossfade", exact: true }).click()
  expect(await starts(page, "Host")).toEqual([0, 1.5])

  // The app's own shortcuts still work in the editor.
  await page.keyboard.press("Control+k")
  await expect(page.getByRole("dialog", { name: "Search everything" })).toBeVisible()
  await page.keyboard.press("Escape")

  // Mute the guest: the export is host + music, then music alone, then silence.
  await page.getByRole("button", { name: "Mute Guest" }).click()
  let wav = await exportWav(page)
  expect(wav).toMatchObject({ rate: RATE, channels: 2 })
  expect(Math.abs(wav.seconds - 8)).toBeLessThan(0.001)
  const tolerance = 4 / 32768
  // Before the crossfade: host and music sample for sample.
  expect(maxError(wav, (frame) => at(host, frame) + at(music, frame), 0.1, 1.45)).toBeLessThan(tolerance)
  // After it, the second half plays the host from 2 s on.
  expect(maxError(wav, (frame) => at(host, frame + RATE / 2) + at(music, frame), 2.05, 3.45)).toBeLessThan(tolerance)
  // Equal-power crossfade: in the middle each half is at -3 dB, and the same tone in phase adds up to +3 dB.
  const middle = Math.round(1.75 * RATE)
  expect(maxError(wav, (frame) => Math.SQRT1_2 * (at(host, frame) + at(host, frame + RATE / 2)) + at(music, frame), 1.75, 1.75 + 1 / RATE)).toBeLessThan(0.002)
  expect(Math.abs(wav.samples[0][middle])).toBeLessThan(1)
  expect(maxError(wav, (frame) => at(music, frame), 4.05, musicLength - 0.05)).toBeLessThan(tolerance)
  expect(maxError(wav, () => 0, musicLength + 0.01, 8)).toBe(0)

  // Solo the music: only the music plays.
  await page.getByRole("button", { name: "Solo Music" }).click()
  wav = await exportWav(page)
  expect(maxError(wav, (frame) => at(music, frame), 0.05, musicLength - 0.05)).toBeLessThan(tolerance)
})

test("ducking lowers the music by the set amount under the voice, loudness hits its target, and MP3 and M4A are real files", async ({ page }) => {
  test.setTimeout(240_000)
  const hostParts = [{ seconds: 2 }, { seconds: 2, amplitude: 0.3, hz: 440 }, { seconds: 3 }]
  const musicParts = [{ seconds: 7, amplitude: 0.1, hz: 220 }]
  const host = samplesOf(hostParts)
  const music = samplesOf(musicParts)

  await open(page)
  await addAudio(page, "Host", [wavFile("voice.wav", hostParts)])
  await addAudio(page, "Music", [wavFile("bed.wav", musicParts)])

  await tab(page, "Episode")
  await page.getByRole("switch", { name: /Lower music under voices/ }).click()
  // Defaults: 12 dB, 0.3 s attack (started early), 0.4 s hold, 0.8 s release.
  let wav = await exportWav(page, "Mono")
  expect(wav.channels).toBe(1)
  const musicOnly = (frame: number) => at(music, frame)
  const voice = (frame: number) => at(host, frame)
  expect(gainDb(wav, musicOnly, voice, 0.5, 1.5)).toBeCloseTo(0, 1)
  expect(gainDb(wav, musicOnly, voice, 2.05, 3.95)).toBeGreaterThan(-12.2)
  expect(gainDb(wav, musicOnly, voice, 2.05, 3.95)).toBeLessThan(-11.8)
  expect(gainDb(wav, musicOnly, voice, 5.5, 6.9)).toBeCloseTo(0, 1)
  // It's already down when the voice starts: the attack begins before it.
  expect(gainDb(wav, musicOnly, voice, 1.99, 2.0)).toBeLessThan(-11)

  // Normalise to the podcast target in stereo: -16 LUFS, measured on the export with BS.1770.
  await tab(page, "Episode")
  await panel(page, "Episode").getByRole("button", { name: "Stereo", exact: true }).click()
  await page.getByRole("button", { name: "Normalise to -16 LUFS" }).click()
  await expect(page.getByTestId("notice")).toContainText("Measured", { timeout: 60_000 })
  await expect(page.getByTestId("master-gain")).not.toHaveText("+0.00 dB")
  wav = await exportWav(page, "Stereo")
  expect(Math.abs(lufs(wav) - -16)).toBeLessThan(1)
  // Mono: -19 LUFS.
  await tab(page, "Episode")
  await panel(page, "Episode").getByRole("button", { name: "Mono", exact: true }).click()
  await page.getByRole("button", { name: "Normalise to -19 LUFS" }).click()
  await expect(page.getByTestId("loudness-status")).toContainText("normalised to -19 LUFS", { timeout: 60_000 })
  wav = await exportWav(page, "Mono")
  expect(Math.abs(lufs(wav) - -19)).toBeLessThan(1)

  // A chapter, then MP3 (with the chapter in its ID3 tag) and M4A.
  await tab(page, "Chapters")
  await page.getByRole("button", { name: "Add at playhead" }).click()
  const mp3 = await exportAs(page, "MP3", "Stereo", 180_000)
  expect(mp3.name).toBe("untitled-episode.mp3")
  expect(Buffer.from(mp3.bytes.subarray(0, 3)).toString("latin1")).toBe("ID3")
  const tag = readId3(mp3.bytes)!
  expect(tag.title).toBe("Untitled episode")
  expect(tag.chapters).toEqual([{ id: "ch0", start: 0, end: 7, title: "Chapter 1" }])
  const afterTag = 10 + (((mp3.bytes[6] & 0x7f) << 21) | ((mp3.bytes[7] & 0x7f) << 14) | ((mp3.bytes[8] & 0x7f) << 7) | (mp3.bytes[9] & 0x7f))
  expect(mp3.bytes[afterTag]).toBe(0xff)
  expect(mp3.bytes[afterTag + 1] & 0xe0).toBe(0xe0)
  const m4a = await exportAs(page, "M4A")
  expect(m4a.name).toBe("untitled-episode.m4a")
  expect(Buffer.from(m4a.bytes.subarray(4, 8)).toString("latin1")).toBe("ftyp")
  const info = await probe(page, m4a.bytes)
  expect(info.audio).toMatchObject({ codec: "aac", channels: 2, sampleRate: RATE })
  expect(Math.abs(info.duration - 7)).toBeLessThan(0.1)
})

/** A voice-like test signal: a second of hiss only, then a buzzy 140 Hz "vowel" pulsing at 4 Hz, with the hiss. */
function noisyVoice(seconds = 3) {
  const samples = new Float32Array(RATE * seconds)
  let seed = 7
  const random = () => ((seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648) / 2_147_483_648) - 0.5
  for (let index = 0; index < samples.length; index++) {
    const t = index / RATE
    let voice = 0
    if (t >= 1) {
      for (let harmonic = 1; harmonic <= 12; harmonic++) voice += Math.sin(2 * Math.PI * 140 * harmonic * t) / harmonic
      voice *= 0.25 * (0.5 + 0.5 * Math.sin(2 * Math.PI * 4 * t))
    }
    samples[index] = voice + random() * 0.1
  }
  return samples
}

const rmsOf = (samples: Float32Array, from: number, to: number) => {
  let sum = 0
  for (let index = Math.round(from * RATE); index < Math.round(to * RATE); index++) sum += samples[index] ** 2
  return Math.sqrt(sum / (Math.round(to * RATE) - Math.round(from * RATE)))
}

test("remove silence cuts a clip's pauses and noise reduction lowers its noise floor", async ({ page }) => {
  test.setTimeout(180_000)
  await open(page)
  // 1 s tone, 2 s silence, 1 s tone: the 2 s pause is cut but for 0.1 s each side.
  await addAudio(page, "Host", [wavFile("talk.wav", [{ seconds: 1, amplitude: 0.3 }, { seconds: 2 }, { seconds: 1, amplitude: 0.3 }])])
  await addAudio(page, "Host", [wavFile("after.wav", [{ seconds: 1, amplitude: 0.3, hz: 880 }])])
  expect(await starts(page, "Host")).toEqual([0, 4])
  await clipsOn(page, "Host").first().click()
  await tab(page, "Clip")
  await expect(panel(page, "Clip")).toContainText("1 pause found, 1.8 s in all")
  await page.getByRole("button", { name: "Remove pauses" }).click()
  await expect(page.getByTestId("notice")).toContainText("Removed 1 pause: 1.8 s shorter")
  const lengths = await durations(page, "Host")
  expect(lengths).toHaveLength(3)
  expect(lengths[0] + lengths[1]).toBeCloseTo(2.2, 2)
  // The clip after it moved up by what was cut.
  expect((await starts(page, "Host"))[2]).toBeCloseTo(2.2, 2)
  await page.keyboard.press("Control+z")
  expect(await durations(page, "Host")).toEqual([4, 1])

  // Noise reduction on a noisy clip: the hiss before the voice drops by more than 10 dB.
  await page.getByRole("button", { name: "Remove Host track" }).click().catch(() => undefined)
  const noisy = noisyVoice()
  await addAudio(page, "Guest", [{ name: "noisy.wav", mimeType: "audio/wav", buffer: Buffer.from(encodeWav([noisy], RATE)) }])
  await page.getByRole("button", { name: "Solo Guest" }).click()
  await clipsOn(page, "Guest").first().click()
  await page.getByRole("button", { name: "Reduce noise" }).click()
  await expect(page.getByTestId("notice")).toContainText("Noise reduced", { timeout: 120_000 })
  await expect(clipsOn(page, "Guest").first()).toHaveAccessibleName(/noise reduced/)
  const wav = await exportWav(page, "Mono")
  expect(wav.seconds).toBeCloseTo(3, 2)
  const before = rmsOf(noisy, 0.1, 0.9)
  const after = rmsOf(wav.samples[0], 0.1, 0.9)
  expect(20 * Math.log10(after / before)).toBeLessThan(-10)
  // The voice is still there.
  expect(rmsOf(wav.samples[0], 1.2, 2.8)).toBeGreaterThan(rmsOf(noisy, 1.2, 2.8) / 4)
})

test("an audiogram is an MP4 of the chosen part with moving bars and the sound, and making one can be cancelled", async ({ page }) => {
  test.setTimeout(240_000)
  await open(page)
  // Tone, silence, tone: the bars are up, then down, then up.
  await addAudio(page, "Host", [wavFile("bars.wav", [{ seconds: 1, amplitude: 0.3 }, { seconds: 1 }, { seconds: 1, amplitude: 0.3 }])])
  await tab(page, "Audiogram")
  await expect(page.getByTestId("audiogram-length")).toHaveText("3.0 s")
  await page.getByRole("button", { name: "Make video" }).click()
  await expect(page.getByTestId("audiogram-result")).toBeVisible({ timeout: 180_000 })
  const video = await download(page, () => page.getByRole("button", { name: "Download MP4" }).click())
  expect(video.name).toBe("untitled-episode-audiogram.mp4")
  const info = await probe(page, video.bytes)
  expect(info.video).toMatchObject({ codec: "avc", width: 1080, height: 1080 })
  expect(info.audio).toMatchObject({ codec: "aac" })
  expect(Math.abs(info.duration - 3)).toBeLessThan(0.1)
  // A row across the bars, well above the centre line: lit while the tone plays, dark in the pause.
  const row: [number, number][] = Array.from({ length: 228 }, (_, index) => [90 + index * 4, 400])
  const lit = async (time: number) => (await pixelsAt(page, video.bytes, time, row)).filter(([r, g, b]) => r + g + b > 450).length
  expect(await lit(0.5)).toBeGreaterThan(0)
  expect(await lit(1.7)).toBe(0)
  expect(await lit(2.5)).toBeGreaterThan(0)

  // Cancel stops it and says so.
  await page.getByRole("button", { name: "WebM (VP9, Opus)" }).click()
  await page.getByRole("button", { name: "Make video" }).click()
  await page.getByTestId("task").getByRole("button", { name: "Cancel" }).click()
  await expect(page.getByTestId("notice")).toContainText("Making the audiogram: cancelled.")
  await expect(page.getByTestId("task")).toHaveCount(0)
})

test("autosaves and comes back after a reload, saves and reopens a .hypodcast project, and refuses damaged ones", async ({ page }) => {
  test.setTimeout(120_000)
  const hostParts = [{ seconds: 2, amplitude: 0.2, hz: 440 }]
  const musicParts = [{ seconds: 3, amplitude: 0.1, hz: 220 }]
  const host = samplesOf(hostParts)
  const music = samplesOf(musicParts)

  await open(page)
  await addAudio(page, "Host", [wavFile("host.wav", hostParts)])
  await addAudio(page, "Music", [wavFile("music.wav", musicParts)])
  await drag(page, clipsOn(page, "Host").first(), 20)
  const [hostStart] = await starts(page, "Host")
  expect(hostStart).toBeGreaterThan(0.9)
  await tab(page, "Chapters")
  await page.getByRole("button", { name: "Add at playhead" }).click()
  await expect(page.getByTestId("save-status")).toHaveAttribute("data-state", "saved")

  await page.reload()
  await expect(clipsOn(page, "Host")).toHaveCount(1)
  await ready(page)
  expect(await starts(page, "Host")).toEqual([hostStart])
  await expect(page.getByTestId("chapter-marker")).toHaveCount(1)
  let wav = await exportWav(page, "Mono")
  const shift = Math.round(hostStart * RATE)
  expect(maxError(wav, (frame) => at(host, frame - shift) + at(music, frame), 0, 3)).toBeLessThan(4 / 32768)

  // Save as a project file, start a new episode, and open the file again.
  const project = await download(page, () => page.getByRole("button", { name: "Save project" }).click())
  expect(project.name).toBe("untitled-episode.hypodcast")
  expect(Buffer.from(project.bytes.subarray(0, 2)).toString()).toBe("PK")
  page.once("dialog", (dialog) => void dialog.accept())
  await page.getByRole("button", { name: "New episode" }).click()
  await expect(page.getByTestId("clip")).toHaveCount(0)
  const projectInput = page.locator('input[aria-label="Choose a project file to open"]')
  await projectInput.setInputFiles({ name: "untitled-episode.hypodcast", mimeType: "application/zip", buffer: Buffer.from(project.bytes) })
  await expect(page.getByTestId("notice")).toContainText("Opened “untitled-episode.hypodcast”")
  expect(await starts(page, "Host")).toEqual([hostStart])
  await expect(page.getByTestId("chapter-marker")).toHaveCount(1)
  wav = await exportWav(page, "Mono")
  expect(wav.seconds).toBeCloseTo(Math.max(3, hostStart + 2), 3)

  // Damaged files are refused with a reason, and what's open stays.
  const refusal = page.getByTestId("notice")
  await projectInput.setInputFiles({ name: "broken.hypodcast", mimeType: "application/zip", buffer: Buffer.from("not a zip") })
  await expect(refusal).toHaveAttribute("role", "alert")
  await expect(refusal).toContainText("isn’t a Podcast Editor project")
  const zip = await JSZip.loadAsync(project.bytes)
  const media = Object.keys(zip.files).filter((path) => path.startsWith("media/") && !zip.files[path].dir)
  zip.remove(media[0])
  await projectInput.setInputFiles({ name: "missing.hypodcast", mimeType: "application/zip", buffer: await zip.generateAsync({ type: "nodebuffer" }) })
  await expect(refusal).toContainText("This project is damaged")
  const json = JSON.parse(await (await JSZip.loadAsync(project.bytes)).file("project.json")!.async("string"))
  json.document.clips[0].duration = 999
  const bad = await JSZip.loadAsync(project.bytes)
  bad.file("project.json", JSON.stringify(json))
  await projectInput.setInputFiles({ name: "long.hypodcast", mimeType: "application/zip", buffer: await bad.generateAsync({ type: "nodebuffer" }) })
  await expect(refusal).toContainText("This project is damaged")
  expect(await starts(page, "Host")).toEqual([hostStart])
})

/* ------------------------------------------------------------ transcript */

// Whisper's files come from Hugging Face once and are then served from tests/.cache (as in speech.spec.ts).
const modelCache = join(process.cwd(), "tests", ".cache", "huggingface")

async function serveWhisper(context: BrowserContext) {
  const traffic: string[] = []
  await context.route(/^https:\/\/huggingface\.co\//, async (route) => {
    const url = new URL(route.request().url())
    const headers = route.request().headers()
    const range = headers["range"]?.match(/^bytes=(\d+)-(\d+)$/)
    traffic.push(url.pathname)
    const path = join(modelCache, decodeURIComponent(url.pathname))
    if (!existsSync(path)) {
      delete headers["range"]
      const response = await route.fetch({ maxRedirects: 10, headers })
      if (!response.ok()) return route.fulfill({ response })
      await mkdir(dirname(path), { recursive: true })
      await writeFile(path, await response.body())
    }
    const body = await readFile(path)
    if (range) {
      const [from, to] = [Number(range[1]), Math.min(Number(range[2]), body.length - 1)]
      return route.fulfill({ status: 206, body: body.subarray(from, to + 1), headers: { "content-type": "application/octet-stream", "content-range": `bytes ${from}-${to}/${body.length}`, "access-control-allow-origin": "*" } })
    }
    await route.fulfill({ status: 200, body, headers: { "content-type": "application/octet-stream", "content-length": String(body.length), "access-control-allow-origin": "*" } })
  })
  return traffic
}

test("transcribes the episode after consent, lines phrases up with the timeline, and exports SRT, VTT and TXT", async ({ page, context }) => {
  test.setTimeout(300_000)
  const traffic = await serveWhisper(context)
  await open(page)
  const speech = await readFile(join(process.cwd(), "tests", "fixtures", "speech", "jfk.ogg"))
  await addAudio(page, "Guest", [wavFile("intro.wav", [{ seconds: 2 }])])
  await addAudio(page, "Host", [{ name: "jfk.ogg", mimeType: "audio/ogg", buffer: speech }])
  // The speech starts two seconds in, after the guest's silent intro.
  await drag(page, clipsOn(page, "Host").first(), 40)
  expect(await starts(page, "Host")).toEqual([2])

  await tab(page, "Transcript")
  await page.getByRole("button", { name: "Tiny", exact: true }).click()
  await page.getByRole("button", { name: "Transcribe episode" }).click()
  const dialog = page.getByRole("dialog", { name: "Download the speech model?" })
  await expect(dialog).toBeVisible({ timeout: 60_000 })
  expect(traffic).toEqual([])
  await dialog.getByRole("button", { name: /^Download/ }).click()
  const list = page.getByTestId("transcript")
  await expect(list).toContainText(/ask not what/i, { timeout: 240_000 })
  await expect(list).toContainText(/your country/i)

  // Phrases are on the timeline's clock (the mix from 0), end inside the episode, and clicking one goes there.
  const cues = list.getByRole("button")
  const ends = await cues.evaluateAll((items) => items.map((item) => Number((item as HTMLElement).dataset.end)))
  expect(Math.max(...ends)).toBeGreaterThan(10)
  expect(Math.max(...ends)).toBeLessThanOrEqual(Number(await page.getByTestId("duration").getAttribute("data-seconds")) + 0.01)
  const last = cues.last()
  await page.getByRole("button", { name: "Go to start" }).click()
  await last.click()
  const target = Number(await last.getAttribute("data-start"))
  expect(Math.abs(Number(await page.getByTestId("playhead").getAttribute("data-time")) - target)).toBeLessThan(0.002)

  const srt = await download(page, () => page.getByRole("button", { name: "SRT" }).click())
  expect(srt.name).toBe("untitled-episode.srt")
  expect(Buffer.from(srt.bytes).toString("utf8")).toMatch(/^1\n00:00:\d\d,\d{3} --> /)
  const vtt = await download(page, () => page.getByRole("button", { name: "VTT" }).click())
  expect(Buffer.from(vtt.bytes).toString("utf8").startsWith("WEBVTT")).toBe(true)
  const txt = await download(page, () => page.getByRole("button", { name: "TXT" }).click())
  expect(Buffer.from(txt.bytes).toString("utf8")).toMatch(/country/i)

  // An edit makes the transcript out of date, and says so.
  await page.getByRole("button", { name: "Mute Guest" }).click()
  await page.getByRole("button", { name: "Mute Guest" }).click()
  await drag(page, clipsOn(page, "Host").first(), 20)
  await expect(panel(page, "Transcript")).toContainText("changed since this was transcribed")
})

/* ------------------------------------------------------------ layout */

test("fits a phone screen: the timeline scrolls inside itself and the tools are reachable", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await open(page)
  await addAudio(page, "Host", [wavFile("long.wav", [{ seconds: 60, amplitude: 0.1 }])])
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  const timeline = page.getByTestId("timeline")
  expect(await timeline.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true)
  await tab(page, "Export")
  await expect(page.getByRole("button", { name: "Export MP3" })).toBeInViewport({ ratio: 0.1 }).catch(async () => {
    await page.getByRole("button", { name: "Export MP3" }).scrollIntoViewIfNeeded()
    await expect(page.getByRole("button", { name: "Export MP3" })).toBeInViewport()
  })
})

/** The page's sideways overflow, and any on-screen button or field under 40 px on a side. */
async function layoutProblems(page: Page) {
  return page.evaluate(() => {
    const small = [...document.querySelectorAll<HTMLElement>("main button, main select, main input:not([type=file]):not([type=checkbox]):not([type=range])")]
      .filter((element) => { const box = element.getBoundingClientRect(); return box.width > 0 && box.height > 0 && (box.width < 40 || box.height < 40) })
      .map((element) => `${element.getAttribute("aria-label") ?? element.textContent?.trim()} ${Math.round(element.getBoundingClientRect().width)}×${Math.round(element.getBoundingClientRect().height)}`)
    return { overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth, small }
  })
}

for (const [width, height, theme] of [[390, 844, "dark"], [768, 1024, "light"]] as const) {
  test(`fits a ${width} px screen (${theme}): no sideways scroll, 40 px controls, and every track can still be removed`, async ({ page }) => {
    await page.addInitScript((value) => localStorage.setItem("theme", value), theme)
    await page.setViewportSize({ width, height })
    await open(page)
    await addAudio(page, "Host", [wavFile("talk.wav", [{ seconds: 20, amplitude: 0.2 }])])
    await ready(page)
    expect(await layoutProblems(page)).toEqual({ overflow: 0, small: [] })
    for (const name of ["Episode", "Chapters", "Export"]) {
      await tab(page, name)
      expect(await layoutProblems(page)).toEqual({ overflow: 0, small: [] })
    }
    await expect(page.getByRole("button", { name: "Remove Music track" })).toBeVisible()
    await page.getByRole("button", { name: "Remove Music track" }).click()
    await expect(lane(page, "Music")).toHaveCount(0)
  })
}

test("keyboard: arrow keys move between panel tabs, the ruler is a playhead slider, shortcuts wait while typing", async ({ page }) => {
  await open(page)
  await addAudio(page, "Host", [wavFile("talk.wav", [{ seconds: 12, amplitude: 0.2 }])])
  await ready(page)
  const playhead = () => page.getByTestId("playhead").getAttribute("data-time")

  // Tabs: one tab stop per panel; arrows choose a tab, wrap within their panel, and leave the playhead alone.
  const clipTab = page.getByRole("tab", { name: "Clip", exact: true })
  await clipTab.click()
  await page.keyboard.press("ArrowRight")
  await expect(page.getByRole("tab", { name: "Episode", exact: true })).toBeFocused()
  await expect(page.getByRole("tab", { name: "Episode", exact: true })).toHaveAttribute("aria-selected", "true")
  await expect(panel(page, "Episode")).toBeVisible()
  await page.keyboard.press("ArrowLeft")
  await page.keyboard.press("ArrowLeft")
  await expect(page.getByRole("tab", { name: "Chapters", exact: true })).toBeFocused()
  await page.keyboard.press("ArrowRight")
  await expect(clipTab).toBeFocused()
  await page.getByRole("tab", { name: "Transcript", exact: true }).click()
  await page.keyboard.press("ArrowLeft")
  await expect(page.getByRole("tab", { name: "Export", exact: true })).toBeFocused()
  await expect(panel(page, "Export")).toBeVisible()
  expect(await playhead()).toBe("0.000")
  for (const list of await page.getByRole("tablist").all()) expect(await list.getByRole("tab").evaluateAll((tabs) => tabs.filter((item) => item.tabIndex === 0).length)).toBe(1)

  // The ruler: arrows step a second (Shift: 5), Home and End jump.
  const slider = page.getByRole("slider", { name: "Playhead" })
  await slider.focus()
  await page.keyboard.press("ArrowRight")
  await expect(slider).toHaveAttribute("aria-valuenow", "1")
  await page.keyboard.press("Shift+ArrowRight")
  await expect(slider).toHaveAttribute("aria-valuenow", "6")
  await page.keyboard.press("End")
  await expect(slider).toHaveAttribute("aria-valuenow", "12")
  await page.keyboard.press("Home")
  await expect(slider).toHaveAttribute("aria-valuenow", "0")
  expect(await slider.evaluate((element) => getComputedStyle(element).boxShadow)).not.toBe("none")

  // Typing a track name: S and the arrows stay in the field.
  await page.keyboard.press("ArrowRight")
  const name = page.getByRole("textbox", { name: "Track name: Guest" })
  await name.click()
  await name.press("End")
  await name.press("s")
  await name.press("ArrowLeft")
  await expect(clipsOn(page, "Host")).toHaveCount(1)
  expect(await playhead()).toBe("1.000")
  await name.press("Enter")
  await expect(page.getByRole("textbox", { name: "Track name: Guests" })).toBeVisible()

  // Icon-only buttons all have names.
  expect(await page.locator("main button").evaluateAll((buttons) => buttons.filter((button) => !(button.getAttribute("aria-label") || button.textContent?.trim())).length)).toBe(0)
})
