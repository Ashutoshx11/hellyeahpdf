import { readFile } from "node:fs/promises"
import { expect, test, type Page } from "./support/test"

import { longestSilence, makeWav, readWav, rms } from "./support/audio"
import { makeVideo, probe, serveMediabunny } from "./support/media"

// Test audio is WAV written in the test (tones and silences of known lengths and levels); results are read back
// sample by sample (WAV) or with Mediabunny in the page (everything else), so the checks are on real files.

declare global {
  interface Window {
    __workers: Record<string, number>
  }
}

const errors = new WeakMap<Page, string[]>()

test.beforeEach(async ({ page, context }) => {
  const list: string[] = []
  errors.set(page, list)
  page.on("pageerror", (error) => list.push(error.message))
  await serveMediabunny(context)
  await page.addInitScript(() => {
    window.__workers = {}
    const NativeWorker = window.Worker
    window.Worker = class extends NativeWorker {
      private label: string
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options)
        this.label = options?.name ?? "unnamed"
        window.__workers[this.label] = (window.__workers[this.label] ?? 0) + 1
      }
      terminate() {
        if (this.label) { window.__workers[this.label]--; this.label = "" }
        return super.terminate()
      }
    }
  })
})

test.afterEach(async ({ page }) => expect(errors.get(page)).toEqual([]))

const workers = (page: Page) => page.evaluate(() => (window.__workers["hellyeah-media"] ?? 0) + (window.__workers["hellyeah-audio"] ?? 0))

async function open(page: Page, path: string) {
  await page.goto(path)
  await page.waitForFunction(() => {
    const input = document.querySelector('input[aria-label="Choose audio files"]')
    return Boolean(input && Object.keys(input).some((key) => key.startsWith("__reactProps")))
  })
}

type Upload = { name: string; buffer: Buffer; mimeType?: string }

const wavFile = (name: string, ...args: Parameters<typeof makeWav>): Upload => ({ name, buffer: makeWav(...args), mimeType: "audio/wav" })

async function add(page: Page, files: Upload[]) {
  await page.locator('input[aria-label="Choose audio files"]').setInputFiles(files.map((file) => ({ mimeType: "application/octet-stream", ...file })))
}

async function downloadFrom(page: Page, click: () => Promise<void>) {
  const [download] = await Promise.all([page.waitForEvent("download"), click()])
  return { name: download.suggestedFilename(), bytes: new Uint8Array(await readFile((await download.path())!)) }
}

const text = (bytes: Uint8Array, from: number, length: number) => Buffer.from(bytes.subarray(from, from + length)).toString("latin1")
const row = (page: Page, name: string) => page.locator(`li[data-audio-name="${name}"]`)
const clipRow = (page: Page, name: string) => page.locator(`li[data-clip-name="${name}"]`)

/** Typing into a number field: select what's there and replace it. */
const fieldOf = (page: Page, label: string) => page.getByRole("spinbutton", { name: new RegExp(`^${label.replace(/[()]/g, "\\$&")}`) })

async function type(page: Page, label: string, value: string) {
  const field = fieldOf(page, label)
  await field.fill(value)
  await expect(field).toHaveValue(value)
}

/* ------------------------------------------------------------ compress & convert */

test("compress & convert: M4A, OGG, FLAC and WAV out, with the size before and after, and the real format", async ({ page }) => {
  test.setTimeout(180_000)
  await open(page, "/tools/compress-audio")
  // 4 s of 48 kHz stereo: about 770 KB as WAV.
  await add(page, [wavFile("tone.wav", [{ seconds: 4, amplitude: 0.3, hz: 440 }], { channels: 2 })])
  await expect(row(page, "tone.wav")).toHaveAttribute("data-audio-status", "ready")
  await expect(row(page, "tone.wav")).toContainText("0:04 · PCM · 48 kHz stereo")

  // M4A (AAC) at 96 kb/s, mono.
  await page.getByRole("button", { name: "M4A (AAC)", exact: true }).click()
  await page.getByRole("button", { name: "96 kb/s", exact: true }).click()
  await page.getByRole("button", { name: "Mono", exact: true }).click()
  await expect(page.getByTestId("audio-estimate")).toContainText("about 47 KB after")
  await page.getByRole("button", { name: "Convert 1 file" }).click()
  await expect(row(page, "tone.wav")).toHaveAttribute("data-audio-status", "done", { timeout: 60_000 })
  await expect(row(page, "tone.wav")).toContainText(/→ .* \(−\d+%\)/)
  await expect(page.getByTestId("audio-total")).toContainText("for 1 file")
  const m4a = await downloadFrom(page, () => page.getByRole("button", { name: "Download tone.m4a" }).click())
  expect(text(m4a.bytes, 4, 4)).toBe("ftyp")
  const m4aInfo = await probe(page, m4a.bytes)
  expect(m4aInfo.video).toBeNull()
  expect(m4aInfo.audio).toMatchObject({ codec: "aac", channels: 1 })
  expect(m4aInfo.duration).toBeGreaterThan(3.9)
  expect(m4aInfo.duration).toBeLessThan(4.15)
  expect(m4a.bytes.length).toBeLessThan(80_000)

  // OGG (Opus).
  await page.getByRole("button", { name: "OGG (Opus)", exact: true }).click()
  await expect(row(page, "tone.wav")).toHaveAttribute("data-audio-status", "ready")
  await page.getByRole("button", { name: "Keep", exact: true }).last().click()
  await page.getByRole("button", { name: "Convert 1 file" }).click()
  await expect(row(page, "tone.wav")).toHaveAttribute("data-audio-status", "done", { timeout: 60_000 })
  const ogg = await downloadFrom(page, () => page.getByRole("button", { name: "Download tone.ogg" }).click())
  expect(text(ogg.bytes, 0, 4)).toBe("OggS")
  const oggInfo = await probe(page, ogg.bytes)
  expect(oggInfo.audio).toMatchObject({ codec: "opus", channels: 2 })
  expect(oggInfo.duration).toBeGreaterThan(3.9)
  expect(oggInfo.duration).toBeLessThan(4.15)

  // FLAC goes through ffmpeg, which says so.
  await page.getByRole("button", { name: "FLAC", exact: true }).click()
  await expect(page.getByTestId("engine-note")).toContainText("Compatibility (ffmpeg)")
  await page.getByRole("button", { name: "Convert 1 file" }).click()
  await expect(row(page, "tone.wav")).toHaveAttribute("data-audio-status", "done", { timeout: 120_000 })
  await expect(row(page, "tone.wav").locator("[data-path]")).toHaveAttribute("data-path", "ffmpeg")
  const flac = await downloadFrom(page, () => page.getByRole("button", { name: "Download tone.flac" }).click())
  expect(text(flac.bytes, 0, 4)).toBe("fLaC")
  const flacInfo = await probe(page, flac.bytes)
  expect(flacInfo.audio).toMatchObject({ codec: "flac", channels: 2, sampleRate: 48_000 })
  expect(flacInfo.duration).toBeGreaterThan(3.95)
  expect(flacInfo.duration).toBeLessThan(4.05)

  // WAV at 16 kHz mono: a smaller WAV, resampled.
  await page.getByRole("button", { name: "WAV", exact: true }).click()
  await page.getByRole("button", { name: "16 kHz", exact: true }).click()
  await page.getByRole("button", { name: "Mono", exact: true }).click()
  await page.getByRole("button", { name: "Convert 1 file" }).click()
  await expect(row(page, "tone.wav")).toHaveAttribute("data-audio-status", "done", { timeout: 60_000 })
  const wav = readWav((await downloadFrom(page, () => page.getByRole("button", { name: "Download tone-compressed.wav" }).click())).bytes)
  expect(wav).toMatchObject({ rate: 16_000, channels: 1 })
  expect(Math.abs(wav.seconds - 4)).toBeLessThan(0.02)
  expect(rms(wav, 1, 3)).toBeGreaterThan(0.19)
})

test("compress: the original is kept when the same format comes out no smaller; normalising sets the level; a video's sound works", async ({ page }) => {
  test.setTimeout(120_000)
  await open(page, "/tools/compress-audio")
  // Stereo 1 kHz at 0.05 peak: about -26 LUFS. The podcast target (-16) means +10 dB, with room before -1 dBFS.
  await add(page, [wavFile("quiet.wav", [{ seconds: 3, amplitude: 0.05, hz: 1000 }], { channels: 2 })])
  await expect(row(page, "quiet.wav")).toHaveAttribute("data-audio-status", "ready")

  await page.getByRole("button", { name: "WAV", exact: true }).click()
  await page.getByRole("button", { name: "Convert 1 file" }).click()
  await expect(row(page, "quiet.wav")).toHaveAttribute("data-audio-status", "done", { timeout: 60_000 })
  await expect(row(page, "quiet.wav")).toContainText("the original is kept")
  const kept = await downloadFrom(page, () => page.getByRole("button", { name: "Download quiet.wav" }).click())
  expect(kept.name).toBe("quiet.wav")

  await page.getByRole("switch", { name: /Normalise loudness/ }).click()
  await page.getByRole("button", { name: "Convert 1 file" }).click()
  await expect(row(page, "quiet.wav")).toHaveAttribute("data-audio-status", "done", { timeout: 60_000 })
  await expect(row(page, "quiet.wav")).toContainText(/level \+(9\.[89]|10\.[01]) dB/)
  const loud = readWav((await downloadFrom(page, () => page.getByRole("button", { name: "Download quiet-compressed.wav" }).click())).bytes)
  const level = rms(loud, 0.5, 2.5) / rms(readWav(makeWav([{ seconds: 3, amplitude: 0.05, hz: 1000 }], { channels: 2 })), 0.5, 2.5)
  expect(20 * Math.log10(level)).toBeGreaterThan(9.7)
  expect(20 * Math.log10(level)).toBeLessThan(10.3)

  // A video: its soundtrack is used.
  await page.getByRole("button", { name: "Remove all files" }).click()
  await page.getByRole("switch", { name: /Normalise loudness/ }).click()
  await page.getByRole("button", { name: "M4A (AAC)", exact: true }).click()
  const clip = await makeVideo(page, { container: "webm", video: "vp9", audio: "opus", width: 320, height: 240, seconds: 2, fps: 24 })
  await add(page, [{ name: "clip.webm", buffer: clip, mimeType: "video/webm" }])
  await expect(row(page, "clip.webm")).toHaveAttribute("data-audio-status", "ready")
  await expect(row(page, "clip.webm")).toContainText("video")
  await page.getByRole("button", { name: "Convert 1 file" }).click()
  await expect(row(page, "clip.webm")).toHaveAttribute("data-audio-status", "done", { timeout: 60_000 })
  const audio = await probe(page, (await downloadFrom(page, () => page.getByRole("button", { name: "Download clip.m4a" }).click())).bytes)
  expect(audio.video).toBeNull()
  expect(audio.audio?.codec).toBe("aac")
  expect(audio.duration).toBeGreaterThan(1.9)
})

test("files that aren't audio, and videos without sound, get a clear message without the ffmpeg download", async ({ page }) => {
  await open(page, "/tools/compress-audio")
  const silent = await makeVideo(page, { container: "webm", video: "vp9", audio: null, width: 160, height: 120, seconds: 1, fps: 12 })
  await add(page, [
    { name: "notes.mp3", buffer: Buffer.from("definitely not an mp3 file ".repeat(60)), mimeType: "audio/mpeg" },
    { name: "mute.webm", buffer: silent, mimeType: "video/webm" },
    wavFile("ok.wav", [{ seconds: 1, amplitude: 0.2 }]),
  ])
  await expect(row(page, "notes.mp3")).toHaveAttribute("data-audio-status", "failed")
  await expect(row(page, "notes.mp3")).toContainText("isn’t a video or audio file")
  await expect(row(page, "mute.webm")).toContainText("This video has no sound.")
  await expect(row(page, "ok.wav")).toHaveAttribute("data-audio-status", "ready")
  await expect(page.getByRole("button", { name: "Convert 1 file" })).toBeEnabled()
  expect(await page.evaluate(() => performance.getEntriesByType("resource").some((entry) => entry.name.includes("/ffmpeg/")))).toBe(false)

  // The waveform tools say the same.
  await open(page, "/tools/remove-silence")
  await add(page, [{ name: "notes.mp3", buffer: Buffer.from("definitely not an mp3 file ".repeat(60)), mimeType: "audio/mpeg" }])
  await expect(page.getByTestId("clip-error")).toContainText("isn’t a video or audio file")
})

/* ------------------------------------------------------------ trim & merge */

/** Four seconds whose level says where it's from: 0.1, 0.3, 0.5, then 0.7, a second each. */
const steps = () => wavFile("steps.wav", [0.1, 0.3, 0.5, 0.7].map((amplitude) => ({ seconds: 1, amplitude, hz: 500 })), { rate: 48_000 })

test("trim: exact boundaries from the number fields and the keyboard, fades, and playback of the selection", async ({ page }) => {
  await open(page, "/tools/trim-audio")
  await add(page, [steps()])
  await expect(clipRow(page, "steps.wav")).toHaveAttribute("data-clip-status", "ready")
  await expect(page.getByRole("group", { name: "Waveform of steps.wav" })).toBeVisible()
  await expect(page.getByTestId("output-length")).toContainText("Output 0:04.0")

  await type(page, "Start (seconds)", "1")
  await type(page, "End (seconds)", "3")
  await expect(page.getByTestId("output-length")).toContainText("Output 0:02.0")
  await page.getByRole("button", { name: "WAV", exact: true }).click()
  await page.getByRole("button", { name: "Export clip" }).click()
  await expect(page.getByTestId("export-result")).toBeVisible({ timeout: 60_000 })
  const cut = await downloadFrom(page, () => page.getByRole("button", { name: "Download steps-trimmed.wav" }).click())
  const wav = readWav(cut.bytes)
  expect(Math.abs(wav.frames - 96_000)).toBeLessThanOrEqual(2)
  // Starts in the 0.3 second, ends in the 0.5 one, and changes over right in the middle.
  expect(rms(wav, 0.05, 0.95)).toBeCloseTo(0.3 / Math.SQRT2, 2)
  expect(rms(wav, 1.05, 1.95)).toBeCloseTo(0.5 / Math.SQRT2, 2)

  // The handles nudge by 0.1 s, or a second with Shift.
  const start = page.getByRole("slider", { name: "Start" })
  await start.focus()
  for (let press = 0; press < 5; press++) await page.keyboard.press("ArrowRight")
  await expect(start).toHaveAttribute("aria-valuenow", "1.5")
  await page.getByRole("slider", { name: "End" }).focus()
  await page.keyboard.press("Shift+ArrowLeft")
  await expect(fieldOf(page, "End (seconds)")).toHaveValue("2")
  await expect(page.getByTestId("output-length")).toContainText("Output 0:00.5")

  // Playing the selection moves the playhead, then stops by itself at the end.
  await page.getByRole("button", { name: "Play selection" }).click()
  await expect(page.getByTestId("waveform-playhead")).toBeVisible()
  await expect(page.getByRole("button", { name: "Play selection" })).toBeVisible({ timeout: 5_000 })

  // A 0.2 s fade in: the first samples are near silent, the middle is full.
  await type(page, "Fade in", "0.2")
  await page.getByRole("button", { name: "Export clip" }).click()
  await expect(page.getByTestId("export-result")).toBeVisible({ timeout: 60_000 })
  const faded = readWav((await downloadFrom(page, () => page.getByRole("button", { name: "Download steps-trimmed.wav" }).click())).bytes)
  expect(Math.abs(faded.frames - 24_000)).toBeLessThanOrEqual(2)
  expect(rms(faded, 0, 0.02)).toBeLessThan(0.01)
  expect(rms(faded, 0.25, 0.45)).toBeCloseTo(0.3 / Math.SQRT2, 2)
})

test("merge: clips at different rates joined in the chosen order, with a crossfade or a gap, to the expected length", async ({ page }) => {
  test.setTimeout(120_000)
  await open(page, "/tools/trim-audio")
  await add(page, [
    wavFile("low.wav", [{ seconds: 2, amplitude: 0.2, hz: 300 }], { rate: 44_100, channels: 1 }),
    wavFile("high.wav", [{ seconds: 1.5, amplitude: 0.6, hz: 600 }], { rate: 48_000, channels: 2 }),
  ])
  await expect(clipRow(page, "low.wav")).toHaveAttribute("data-clip-status", "ready")
  await expect(clipRow(page, "high.wav")).toHaveAttribute("data-clip-status", "ready")
  await expect(page.getByTestId("output-length")).toContainText("Output 0:03.5 from 2 clips · 48 kHz stereo")

  // Move "high" first with the keyboard.
  await page.getByRole("button", { name: /^Reorder high\.wav/ }).focus()
  await page.keyboard.press("ArrowUp")
  await expect(page.locator("li[data-clip-name]").first()).toHaveAttribute("data-clip-name", "high.wav")
  await expect(page.getByText("high.wav moved to position 1 of 2.")).toBeAttached()

  await page.getByRole("button", { name: "Gap", exact: true }).click()
  await type(page, "Gap length", "0.25")
  await page.getByRole("button", { name: "WAV", exact: true }).click()
  await expect(page.getByTestId("output-length")).toContainText("Output 0:03.7")
  await page.getByRole("button", { name: "Merge 2 clips" }).click()
  await expect(page.getByTestId("export-result")).toBeVisible({ timeout: 60_000 })
  const gapped = readWav((await downloadFrom(page, () => page.getByRole("button", { name: "Download high-merged.wav" }).click())).bytes)
  expect(gapped).toMatchObject({ rate: 48_000, channels: 2 })
  expect(Math.abs(gapped.seconds - 3.75)).toBeLessThan(0.002)
  // High first, then the quarter-second gap, then low (upsampled from 44.1 kHz, both channels).
  expect(rms(gapped, 0.2, 1.3)).toBeCloseTo(0.6 / Math.SQRT2, 2)
  expect(rms(gapped, 1.53, 1.72)).toBeLessThan(0.001)
  expect(rms(gapped, 2, 3.5, 1)).toBeCloseTo(0.2 / Math.SQRT2, 2)

  // A one-second crossfade overlaps them: 2.5 s, and M4A comes out at that length too.
  await page.getByRole("button", { name: "Crossfade", exact: true }).click()
  await type(page, "Crossfade length", "0.5")
  await page.getByRole("button", { name: "M4A (AAC)", exact: true }).click()
  await expect(page.getByTestId("output-length")).toContainText("Output 0:03.0")
  await page.getByRole("button", { name: "Merge 2 clips" }).click()
  await expect(page.getByTestId("export-result")).toBeVisible({ timeout: 60_000 })
  const merged = await probe(page, (await downloadFrom(page, () => page.getByRole("button", { name: "Download high-merged.m4a" }).click())).bytes)
  expect(merged.audio).toMatchObject({ codec: "aac", channels: 2 })
  expect(merged.duration).toBeGreaterThan(2.97)
  expect(merged.duration).toBeLessThan(3.1)
})

test("on a phone the clip details wrap instead of being cut off", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await open(page, "/tools/trim-audio")
  await add(page, [
    wavFile("a-recording-with-a-long-name.wav", [{ seconds: 2, amplitude: 0.2, hz: 300 }], { rate: 44_100, channels: 1 }),
    wavFile("second.wav", [{ seconds: 1, amplitude: 0.2, hz: 300 }], { rate: 48_000, channels: 2 }),
  ])
  const details = clipRow(page, "a-recording-with-a-long-name.wav").getByTestId("clip-details")
  await expect(details).toContainText("44.1 kHz")
  const box = await details.evaluate((element) => ({ scroll: element.scrollWidth, client: element.clientWidth, overflow: getComputedStyle(element).textOverflow }))
  expect(box.overflow).not.toBe("ellipsis")
  expect(box.scroll).toBeLessThanOrEqual(box.client)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})

test("trim export can be cancelled, which frees the engine and the audio worker", async ({ page }) => {
  test.setTimeout(120_000)
  await open(page, "/tools/trim-audio")
  // Three minutes, so there's time to cancel.
  await add(page, [wavFile("long.wav", [{ seconds: 180, amplitude: 0.3 }], { rate: 48_000, channels: 2 })])
  await expect(clipRow(page, "long.wav")).toHaveAttribute("data-clip-status", "ready", { timeout: 60_000 })
  await expect.poll(() => workers(page)).toBe(0)
  await page.getByRole("button", { name: "OGG (Opus)", exact: true }).click()
  await page.getByRole("button", { name: "Export clip" }).click()
  await expect(page.getByRole("progressbar", { name: "Export progress" })).toBeVisible()
  await expect.poll(() => workers(page)).toBeGreaterThan(0)
  await page.getByRole("button", { name: "Cancel" }).click()
  await expect(page.getByRole("status").filter({ hasText: "Stopped." })).toBeVisible()
  await expect.poll(() => workers(page)).toBe(0)
  await expect(page.getByTestId("export-result")).toHaveCount(0)
  await expect(page.getByRole("button", { name: "Export clip" })).toBeEnabled()
})

/* ------------------------------------------------------------ remove silence */

test("remove silence: the known pauses are found and cut, a region can be kept, and the joins are crossfaded", async ({ page }) => {
  await open(page, "/tools/remove-silence")
  // Tone 1 s, silence 1 s, tone 1 s, silence 1.5 s, tone 1 s: 5.5 s with two pauses.
  await add(page, [wavFile("talk.wav", [
    { seconds: 1, amplitude: 0.4 }, { seconds: 1 }, { seconds: 1, amplitude: 0.4, hz: 330 }, { seconds: 1.5 }, { seconds: 1, amplitude: 0.4, hz: 550 },
  ])])
  await expect(page.locator("[data-clip-status=ready]")).toBeVisible()
  await expect(page.getByTestId("silence-count")).toContainText("Found 2 pauses")
  await expect(page.locator("button[data-region]")).toHaveCount(2)
  // 0.8 s + 1.3 s cut (0.1 s kept beside the sound), and 10 ms per crossfade.
  await expect(page.getByTestId("silence-summary")).toContainText("2 of 2 pauses cut · 2.1 s shorter (0:05.5 → 0:03.3)")

  await page.getByRole("button", { name: "WAV", exact: true }).click()
  await page.getByRole("button", { name: "Remove 2 pauses" }).click()
  await expect(page.getByTestId("export-result")).toBeVisible({ timeout: 60_000 })
  const both = readWav((await downloadFrom(page, () => page.getByRole("button", { name: "Download talk-no-silence.wav" }).click())).bytes)
  expect(Math.abs(both.seconds - (5.5 - 2.1 - 0.02))).toBeLessThan(0.005)
  expect(longestSilence(both)).toBeLessThan(0.25)
  // No click at the joins: no sample-to-sample step bigger than the tones themselves make.
  let step = 0
  for (let index = 1; index < both.frames; index++) step = Math.max(step, Math.abs(both.samples[0][index] - both.samples[0][index - 1]))
  expect(step).toBeLessThan(0.4 * 2 * Math.PI * 550 / 48_000 + 0.01)

  // Keep the second pause (Enter on it, from the keyboard).
  await page.locator("button[data-region='0']").focus()
  await page.keyboard.press("ArrowRight")
  await page.keyboard.press("Enter")
  await expect(page.locator("button[data-region='1']")).toHaveAttribute("aria-pressed", "false")
  await expect(page.getByTestId("silence-summary")).toContainText("1 of 2 pauses cut")
  await page.getByRole("button", { name: "Remove 1 pause" }).click()
  await expect(page.getByTestId("export-result")).toBeVisible({ timeout: 60_000 })
  const one = readWav((await downloadFrom(page, () => page.getByRole("button", { name: "Download talk-no-silence.wav" }).click())).bytes)
  expect(Math.abs(one.seconds - (5.5 - 0.8 - 0.01))).toBeLessThan(0.005)
  expect(longestSilence(one)).toBeGreaterThan(1.45)

  // A stricter minimum finds only the longer pause.
  await page.getByLabel("Pauses longer than").evaluate((input: HTMLInputElement) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "1.2")
    input.dispatchEvent(new Event("input", { bubbles: true }))
  })
  await expect(page.getByTestId("silence-count")).toContainText("Found 1 pause")

  // With "Name your file" on, the download is named in the dialog and listed in Recent files.
  await page.evaluate(() => window.localStorage.removeItem("hell-yeah-pdf-ask-file-name"))
  await page.getByRole("button", { name: "Remove 1 pause" }).click()
  await expect(page.getByTestId("export-result")).toBeVisible({ timeout: 60_000 })
  await page.getByRole("button", { name: "Download talk-no-silence.wav" }).click()
  const naming = page.getByRole("dialog", { name: "Name your file" })
  await expect(naming).toContainText(".wav")
  const downloaded = page.waitForEvent("download")
  await naming.getByRole("textbox", { name: "File name" }).fill("Episode 12 tight")
  await page.keyboard.press("Enter")
  expect((await downloaded).suggestedFilename()).toBe("Episode 12 tight.wav")
  await page.goto("/recent-files")
  await expect(page.getByRole("list", { name: "Recently downloaded files" })).toContainText("Episode 12 tight.wav")
  await expect(page.getByRole("list", { name: "Recently downloaded files" })).toContainText("Remove Silence")
})

/* ------------------------------------------------------------ memory */

test("tool memory: files, waveforms, trims and settings survive leaving the page and a reload", async ({ page }) => {
  await open(page, "/tools/trim-audio")
  await add(page, [steps()])
  await expect(clipRow(page, "steps.wav")).toHaveAttribute("data-clip-status", "ready")
  await type(page, "Start (seconds)", "0.5")
  await page.getByRole("button", { name: "OGG (Opus)", exact: true }).click()

  await page.getByRole("navigation", { name: "Studios" }).getByRole("link", { name: "Home", exact: true }).click()
  await expect(page).toHaveURL(/\/dashboard$/)
  await page.goBack()
  await expect(clipRow(page, "steps.wav")).toHaveAttribute("data-clip-status", "ready")
  await expect(fieldOf(page, "Start (seconds)")).toHaveValue("0.5")
  await expect(page.getByRole("button", { name: "OGG (Opus)", exact: true })).toHaveAttribute("aria-pressed", "true")

  await page.reload()
  await expect(clipRow(page, "steps.wav")).toHaveAttribute("data-clip-status", "ready")
  await expect(page.getByRole("group", { name: "Waveform of steps.wav" })).toBeVisible()
  await expect(fieldOf(page, "Start (seconds)")).toHaveValue("0.5")
  await expect(page.getByRole("button", { name: "OGG (Opus)", exact: true })).toHaveAttribute("aria-pressed", "true")
  await expect(page.getByTestId("output-length")).toContainText("Output 0:03.5")

  await open(page, "/tools/compress-audio")
  await add(page, [wavFile("keep.wav", [{ seconds: 1, amplitude: 0.2 }])])
  await page.getByRole("button", { name: "FLAC", exact: true }).click()
  await expect(row(page, "keep.wav")).toHaveAttribute("data-audio-status", "ready")
  await page.reload()
  await expect(row(page, "keep.wav")).toHaveAttribute("data-audio-status", "ready")
  await expect(page.getByRole("button", { name: "FLAC", exact: true })).toHaveAttribute("aria-pressed", "true")
})

test("compress can be cancelled mid-batch: the file is untouched and no worker is left", async ({ page }) => {
  test.setTimeout(120_000)
  await open(page, "/tools/compress-audio")
  await add(page, [wavFile("one.wav", [{ seconds: 240, amplitude: 0.3 }], { channels: 2 }), wavFile("two.wav", [{ seconds: 5, amplitude: 0.3 }])])
  await expect(row(page, "one.wav")).toHaveAttribute("data-audio-status", "ready")
  await expect(row(page, "two.wav")).toHaveAttribute("data-audio-status", "ready")
  await page.getByRole("switch", { name: /Normalise loudness/ }).click()
  await page.getByRole("button", { name: "OGG (Opus)", exact: true }).click()
  await page.getByRole("button", { name: "Convert 2 files" }).click()
  await expect(row(page, "one.wav")).toHaveAttribute("data-audio-status", "working")
  await page.getByRole("button", { name: "Cancel" }).click()
  await expect(row(page, "one.wav")).toHaveAttribute("data-audio-status", "ready")
  await expect(row(page, "two.wav")).toHaveAttribute("data-audio-status", "ready")
  await expect(page.getByRole("status").filter({ hasText: "Stopped. 0 of 2 files finished" })).toBeVisible()
  await expect.poll(() => workers(page)).toBe(0)
})
