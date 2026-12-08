import { readFile } from "node:fs/promises"
import JSZip from "jszip"
import { expect, test, type Page } from "./support/test"

import { makeAudio, makeVideo, MEDIABUNNY_URL, pixelsAt, probe, serveMediabunny } from "./support/media"

// A full product video in the Screen Recorder: several takes, a title card, background music ducked under the
// voice and a split screen, exported to MP4 and read back; a Look, a caption style and a speed ramp across takes;
// and the Recordings list.

const errors = new WeakMap<Page, string[]>()

test.beforeEach(async ({ page, context }) => {
  const list: string[] = []
  errors.set(page, list)
  page.on("pageerror", (error) => list.push(error.message))
  await serveMediabunny(context)
})

test.afterEach(async ({ page }) => expect(errors.get(page)).toEqual([]))

async function open(page: Page) {
  await page.goto("/tools/screen-recorder")
  await expect(page.getByTestId("record-setup")).toBeVisible()
}

/** The left panel's tabs: Fill (wallpapers, gradients, colours), Frame (Looks, window, style, 3D, crop) and Webcam. */
const lookTab = (page: Page, name: "Fill" | "Frame" | "Webcam") => page.getByRole("tab", { name, exact: true }).click()

/** A solid #111827 background (the "Ink" colour tile). */
async function inkBackground(page: Page) {
  await lookTab(page, "Fill")
  await page.getByRole("radiogroup", { name: "Colour", exact: true }).getByRole("radio", { name: "Ink" }).click()
}

async function importFile(page: Page, buffer: Buffer, name = "demo.mp4") {
  await page.locator('input[aria-label="Choose a screen recording or project"]').setInputFiles({ name, mimeType: "video/mp4", buffer })
  await expect(page.getByTestId("preview-canvas")).toHaveAttribute("data-ready", "true")
}

async function exportMp4(page: Page) {
  await page.getByTestId("export").click()
  const dialog = page.getByRole("dialog", { name: "Export video" })
  await dialog.getByRole("button", { name: "720p" }).click()
  await dialog.getByRole("button", { name: "Export MP4" }).click()
  const result = dialog.getByTestId("export-result")
  await expect(result).toBeVisible({ timeout: 150_000 })
  const [download] = await Promise.all([page.waitForEvent("download"), dialog.getByRole("button", { name: /^Download/ }).click()])
  return { result, bytes: new Uint8Array(await readFile((await download.path())!)) }
}

const solid = (page: Page, color: string, seconds: number, audio: "opus" | null = null, tone = 440) =>
  makeVideo(page, { container: "mp4", video: "avc", audio, width: 1280, height: 720, seconds, fps: 30, pattern: "solid", color, tone })

const near = (a: number[], b: number[], tolerance = 40) => a.every((value, index) => Math.abs(value - b[index]) <= tolerance)

/** The level (amplitude of a sine at that pitch, by the Goertzel algorithm) of each pitch in a result's first channel between two times. */
async function bandLevels(page: Page, bytes: Uint8Array, start: number, end: number, pitches: number[]): Promise<number[]> {
  return page.evaluate(async ({ base64, url, start, end, pitches }) => {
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
    return pitches.map((pitch) => {
      const k = (2 * Math.PI * pitch) / rate
      let s1 = 0
      let s2 = 0
      for (const value of values) {
        const s0 = value + 2 * Math.cos(k) * s1 - s2
        s2 = s1
        s1 = s0
      }
      const power = s1 * s1 + s2 * s2 - 2 * Math.cos(k) * s1 * s2
      return (2 * Math.sqrt(Math.max(0, power))) / Math.max(1, values.length)
    })
  }, { base64: Buffer.from(bytes).toString("base64"), url: MEDIABUNNY_URL, start, end, pitches })
}

test("two takes, an intro card and music ducked under the voice export as one MP4", async ({ page }) => {
  test.setTimeout(240_000)
  await open(page)
  // Take A: red, with a 440 Hz "voice" (its own sound; it has no microphone). Take B: blue and silent.
  await importFile(page, await solid(page, "#ff0000", 3, "opus", 440), "take-a.mp4")
  await inkBackground(page)
  await page.locator('input[aria-label="Choose a video to add as a take"]').setInputFiles({ name: "take-b.mp4", mimeType: "video/mp4", buffer: await solid(page, "#0000ff", 3) })
  await expect(page.getByTestId("clip-item")).toHaveCount(2)
  await expect(page.getByTestId("document-summary")).toContainText("2 takes")

  // An intro card with its own text on a dark background.
  await page.getByTestId("add-menu").click()
  await page.getByRole("menuitem", { name: /Intro card/ }).click()
  await expect(page.getByTestId("clip-item")).toHaveCount(3)
  await expect(page.getByTestId("clip-item").first()).toHaveAttribute("data-kind", "title")
  const editor = page.getByTestId("clip-editor")
  await editor.getByTestId("title-text").fill("Hello world")
  await editor.getByTestId("title-subtitle").fill("")
  await editor.getByRole("button", { name: "Colour", exact: true }).click()
  await expect(page.getByTestId("clip-item").nth(1)).toHaveAttribute("data-start", "3.000")

  await page.keyboard.press("Escape")

  // Music: a 2 s, 1000 Hz tone, looped under the whole video.
  await page.locator('input[aria-label="Choose background music"]').setInputFiles({ name: "music.webm", mimeType: "audio/webm", buffer: await makeAudio(page, { seconds: 2, tone: 1000 }) })
  await expect(page.getByTestId("music-waveform")).toBeVisible()
  await page.getByRole("tab", { name: "Audio" }).click()
  await expect(page.getByTestId("music-name")).toHaveText("music.webm")
  await expect(page.getByTestId("save-status")).toHaveAttribute("data-state", "saved")

  // The preview shows the title card at the start.
  await page.getByTestId("play").focus()
  await page.keyboard.press("Home")
  await expect(page.getByTestId("preview-canvas")).toHaveAttribute("data-clip", "title")

  const { result, bytes } = await exportMp4(page)
  const info = await probe(page, bytes)
  expect(info.video?.width).toBe(1280)
  expect(info.audio?.codec).toBe("aac")
  // 3 s intro + 3 s + 3 s.
  expect(info.duration).toBeGreaterThan(8.9)
  expect(info.duration).toBeLessThan(9.2)
  expect(Number(await result.getAttribute("data-frames"))).toBe(270)

  // The intro shows the title: white text on the dark card, nothing of either take.
  const grid: [number, number][] = []
  for (let x = 380; x <= 900; x += 4) for (let y = 300; y <= 420; y += 6) grid.push([x, y])
  const intro = await pixelsAt(page, bytes, 1.5, grid)
  const white = intro.filter(([r, g, b]) => r > 200 && g > 200 && b > 200).length
  const dark = intro.filter((pixel) => near(pixel, [11, 13, 18], 30)).length
  expect(white).toBeGreaterThan(40)
  expect(dark).toBeGreaterThan(grid.length * 0.4)
  expect(intro.some(([r, g, b]) => r > 180 && g < 80 && b < 80)).toBe(false)
  // Then take A (red), then take B (blue).
  const [a] = await pixelsAt(page, bytes, 4.5, [[640, 360]])
  expect(near(a, [255, 0, 0], 60)).toBe(true)
  const [b] = await pixelsAt(page, bytes, 7.5, [[640, 360]])
  expect(near(b, [0, 0, 255], 60)).toBe(true)

  // Sound: the music alone under the intro; under take A's voice the music is ducked by about 14 dB.
  const [musicOpen, voiceInIntro] = await bandLevels(page, bytes, 1.2, 2.6, [1000, 440])
  const [musicDucked, voice] = await bandLevels(page, bytes, 3.3, 5.7, [1000, 440])
  expect(musicOpen).toBeGreaterThan(0.12)
  expect(musicOpen).toBeLessThan(0.24)
  expect(voiceInIntro).toBeLessThan(0.02)
  expect(voice).toBeGreaterThan(0.2)
  const duck = 20 * Math.log10(musicDucked / musicOpen)
  expect(duck).toBeLessThan(-11)
  expect(duck).toBeGreaterThan(-17)
})

test("reordering takes keeps each take's zoom with it, and a crossfade blends the takes", async ({ page }) => {
  test.setTimeout(120_000)
  await open(page)
  await importFile(page, await solid(page, "#ff0000", 3), "take-a.mp4")
  await page.locator('input[aria-label="Choose a video to add as a take"]').setInputFiles({ name: "take-b.mp4", mimeType: "video/mp4", buffer: await solid(page, "#0000ff", 3) })
  await expect(page.getByTestId("clip-item")).toHaveCount(2)
  // A zoom on take B, 1 s into it.
  await page.getByTestId("play").focus()
  await page.keyboard.press("End")
  for (let step = 0; step < 2; step++) await page.keyboard.press("Shift+ArrowLeft")
  await page.getByRole("button", { name: "Zoom", exact: true }).click()
  await page.keyboard.press("Escape")
  const zoom = page.locator('[data-lane="zoom"]')
  await expect(zoom).toHaveAttribute("data-start", "4.000")

  // Move take B first: its zoom goes with it.
  await page.getByTestId("clip-item").nth(1).click()
  await page.getByRole("button", { name: "Move earlier" }).click()
  await expect(page.getByTestId("clip-item").first()).toHaveAttribute("data-end", "3.000")
  await expect(zoom).toHaveAttribute("data-start", "1.000")
  // Undo puts it back.
  await page.keyboard.press("Control+z")
  await expect(zoom).toHaveAttribute("data-start", "4.000")

  // The preview plays on from take A into take B.
  await page.getByTestId("play").focus()
  await page.keyboard.press("Home")
  await page.getByTestId("play").click()
  await expect.poll(async () => Number(await page.getByTestId("preview-canvas").getAttribute("data-time")), { timeout: 15_000 }).toBeGreaterThan(3.8)
  await page.getByTestId("play").click()
  const pixel = await page.getByTestId("preview-canvas").evaluate((canvas: HTMLCanvasElement) => [...canvas.getContext("2d")!.getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data].slice(0, 3))
  expect(near(pixel, [0, 0, 255], 60)).toBe(true)

  // A 1 s crossfade into take B: halfway through it, the frame is half red and half blue.
  await page.getByTestId("clip-item").nth(1).click()
  await page.getByTestId("clip-editor").getByRole("button", { name: "Crossfade" }).click()
  await page.keyboard.press("Escape")
  const { bytes } = await exportMp4(page)
  const info = await probe(page, bytes)
  expect(info.duration).toBeGreaterThan(5.9)
  expect(info.duration).toBeLessThan(6.2)
  const [mid] = await pixelsAt(page, bytes, 3.0, [[640, 360]])
  expect(mid[0]).toBeGreaterThan(70)
  expect(mid[0]).toBeLessThan(190)
  expect(mid[2]).toBeGreaterThan(70)
  expect(mid[2]).toBeLessThan(190)
  const [before] = await pixelsAt(page, bytes, 2.0, [[640, 360]])
  expect(near(before, [255, 0, 0], 60)).toBe(true)
})

test("split screen puts the screen and the camera side by side in the export", async ({ page }) => {
  test.setTimeout(180_000)
  await open(page)
  await importFile(page, await solid(page, "#ff0000", 4))
  await inkBackground(page)
  await lookTab(page, "Webcam")
  await page.locator('input[aria-label="Choose a camera video"]').setInputFiles({ name: "camera.mp4", mimeType: "video/mp4", buffer: await makeVideo(page, { container: "mp4", video: "avc", width: 320, height: 320, seconds: 4, fps: 30, pattern: "solid", color: "#00ff00" }) })
  await expect(page.getByRole("button", { name: "Split screen" })).toBeVisible()
  // Split from 2 s to the end.
  await page.getByTestId("play").focus()
  await page.keyboard.press("Home")
  await page.keyboard.press("Shift+ArrowRight")
  await page.keyboard.press("Shift+ArrowRight")
  await page.getByRole("button", { name: "Split screen" }).click()
  const split = page.locator('[data-lane="layout"]')
  await expect(split).toHaveCount(1)
  await expect(split).toHaveAttribute("data-start", "2.000")
  await expect(page.getByTestId("item-editor")).toContainText("Side by side")

  const { bytes } = await exportMp4(page)
  // Before the split: the camera bubble sits in the bottom right corner over the red screen.
  const before = await pixelsAt(page, bytes, 0.8, [[450, 360], [1040, 360], [640, 70]])
  expect(near(before[0], [255, 0, 0], 60)).toBe(true)
  expect(near(before[1], [255, 0, 0], 60)).toBe(true)
  // During it: screen on the left (x 58–850), camera on the right (x 866–1222), both 137–583 high, background around.
  const during = await pixelsAt(page, bytes, 3.2, [[450, 360], [1040, 360], [640, 70], [1040, 100], [858, 360]])
  expect(near(during[0], [255, 0, 0], 60)).toBe(true)
  expect(near(during[1], [0, 255, 0], 60)).toBe(true)
  expect(near(during[2], [17, 24, 39])).toBe(true)
  expect(near(during[3], [17, 24, 39])).toBe(true)
  expect(near(during[4], [17, 24, 39], 60)).toBe(true)
})

test("Recordings keeps saved projects with their size and deletes one only after a confirm", async ({ page }) => {
  test.setTimeout(120_000)
  await open(page)
  await importFile(page, await solid(page, "#ff0000", 2), "launch-demo.mp4")
  await page.getByTestId("open-recordings").click()
  const dialog = page.getByTestId("recordings")
  await expect(dialog.getByTestId("recordings-empty")).toBeVisible()
  await expect(dialog.getByTestId("storage-used")).toContainText("Recordings use")
  await dialog.getByTestId("save-to-recordings").click()
  const rows = dialog.getByTestId("recording-row")
  await expect(rows).toHaveCount(1)
  await expect(rows.first().getByTestId("recording-name")).toHaveText("launch-demo")
  await expect(rows.first()).toContainText("1 take")
  await expect(rows.first()).toContainText(/\d+(\.\d+)? (KB|MB)/)
  await expect(rows.first().locator("img")).toHaveCount(1)

  // Close and reopen: it's still there; opening it brings the project back.
  await page.keyboard.press("Escape")
  await page.getByTestId("open-recordings").click()
  await expect(rows).toHaveCount(1)
  await rows.first().getByRole("button", { name: "Open launch-demo" }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByTestId("editor-notice")).toContainText("Opened “launch-demo”")

  // Delete asks first; Keep leaves it; Delete removes it.
  await page.getByTestId("open-recordings").click()
  await rows.first().getByTestId("delete-recording").click()
  await expect(rows.first().getByTestId("confirm-delete")).toBeVisible()
  await rows.first().getByRole("button", { name: "Keep" }).click()
  await expect(rows).toHaveCount(1)
  await rows.first().getByTestId("delete-recording").click()
  await rows.first().getByTestId("confirm-delete").click()
  await expect(rows).toHaveCount(0)
  await expect(dialog.getByTestId("recordings-empty")).toBeVisible()
  await page.keyboard.press("Escape")
  await page.getByTestId("open-recordings").click()
  await expect(dialog.getByTestId("recordings-empty")).toBeVisible()
})

/** Saves the open project, changes its project.json, and opens it again. */
async function editProject(page: Page, change: (project: Record<string, unknown>) => void) {
  await page.getByTestId("project-menu").click()
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByTestId("save-project").click()])
  const zip = await JSZip.loadAsync(await readFile((await download.path())!))
  const json = JSON.parse(await zip.file("project.json")!.async("string"))
  change(json.project)
  zip.file("project.json", JSON.stringify(json))
  const buffer = await zip.generateAsync({ type: "nodebuffer" })
  await page.locator('input[aria-label="Choose a project file to open"]').setInputFiles({ name: "demo.hyscreen", mimeType: "application/zip", buffer })
  await expect(page.getByTestId("preview-canvas")).toHaveAttribute("data-ready", "true")
}

test("a Look, a caption style and a speed ramp apply across takes: the laptop frame and its tilt show in take B", async ({ page }) => {
  test.setTimeout(240_000)
  await open(page)
  // Take A: 3 s of red. Take B: 4 s of blue, with a 440 Hz tone. On the project's axis A is 0–3 s and B 3–7 s.
  await importFile(page, await solid(page, "#ff0000", 3), "take-a.mp4")
  await page.locator('input[aria-label="Choose a video to add as a take"]').setInputFiles({ name: "take-b.mp4", mimeType: "video/mp4", buffer: await solid(page, "#0000ff", 4, "opus") })
  await expect(page.getByTestId("clip-item")).toHaveCount(2)

  // Keynote: a laptop frame, turned left for the whole video. Then a flat colour background (#111827) to measure against.
  await lookTab(page, "Frame")
  await page.getByTestId("look-keynote").click()
  await expect(page.getByTestId("look-keynote")).toHaveAttribute("aria-checked", "true")
  await inkBackground(page)
  await expect(page.getByTestId("save-status")).toHaveAttribute("data-state", "saved")

  // A burned-in caption in a magenta box at the top, said during take B; and on take B 4× from its start to 5 s,
  // easing back to 1× over 2 s (4–6 s). No ramp across the join at 3 s, where take A (1×) ends.
  const look = { position: "top", x: 0.5, y: 0.5, font: "sans", bold: true, fontSize: 0.08, color: "#ffffff", backdrop: "box", boxColor: "#ff00ff", boxOpacity: 1, maxLines: 1, highlight: false, highlightColor: "#00ff00" }
  await editProject(page, (project) => {
    expect((project.clips as unknown[]).length).toBe(2)
    project.transcript = { words: [{ start: 3.2, end: 5, text: "take", phrase: 0 }, { start: 5, end: 6.8, text: "two", phrase: 0 }], language: "en", model: "Whisper Tiny", source: "screen" }
    const style = project.style as { captions: Record<string, unknown> }
    style.captions = { burn: true, style: { fontSize: 0.08, color: "#ffffff", background: true, position: "top" }, look }
    project.speeds = [{ id: "ramp-b", start: 3, end: 5, speed: 4, ramp: 2 }]
  })
  await expect(page.getByTestId("clip-item")).toHaveCount(2)
  // The Look's frame survived the round trip (the gallery no longer marks Keynote, since the background changed).
  await lookTab(page, "Frame")
  await expect(page.getByRole("radio", { name: "Laptop" })).toHaveAttribute("aria-checked", "true")

  // A: 3 s. B: 3–4 s at 4× (0.25 s), the ramp 4×→1× over 4–6 s (2·ln 4 / 3 s), 6–7 s at 1×.
  const expected = 3 + 0.25 + (2 * Math.log(4)) / 3 + 1
  const { result, bytes } = await exportMp4(page)
  expect(Math.abs(Number(await result.getAttribute("data-duration")) - expected)).toBeLessThan(0.04)
  const info = await probe(page, bytes)
  expect(Math.abs(info.duration - expected)).toBeLessThan(0.08)

  const BG = [17, 24, 39]
  const MAGENTA = [255, 0, 255]
  /** How tall the frame is down one column (from the first pixel that isn't the background to the last). */
  const height = async (time: number, x: number) => {
    const ys = Array.from({ length: 72 }, (_, index) => index * 10 + 5)
    const pixels = await pixelsAt(page, bytes, time, ys.map((y) => [x, y] as [number, number]))
    const inside = ys.filter((_, index) => !near(pixels[index], BG, 14))
    return inside.length ? inside[inside.length - 1] - inside[0] : 0
  }

  // Take A (program 1.5 s): red in the laptop's screen, no caption yet.
  const [a, aTop] = await pixelsAt(page, bytes, 1.5, [[640, 330], [640, 48]])
  expect(near(a, [255, 0, 0], 60), `take A ${a}`).toBe(true)
  expect(near(aTop, MAGENTA)).toBe(false)

  // Take B, in the ramp (3.6 s) and after it (4.6 s): blue in the screen and the caption's box at the top.
  for (const time of [3.6, 4.6]) {
    const [b, box] = await pixelsAt(page, bytes, time, [[640, 330], [640, 48]])
    expect(near(b, [0, 0, 255], 60), `take B at ${time}: ${b}`).toBe(true)
    expect(near(box, MAGENTA, 50), `caption box at ${time}: ${box}`).toBe(true)
  }

  // The frame: down the middle of take B's frame there's the laptop's dark bezel and base, not just the screen.
  const middle = await pixelsAt(page, bytes, 4.6, Array.from({ length: 70 }, (_, index): [number, number] => [640, 60 + index * 9]))
  const frame = middle.filter((pixel) => !near(pixel, BG, 14) && !near(pixel, [0, 0, 255], 60) && !near(pixel, MAGENTA, 60) && Math.max(...pixel) < 140)
  expect(frame.length, "laptop bezel and base").toBeGreaterThan(3)
  // The tilt: turned left, the left side is further from the eye, so shorter than the right, in take B as in take A.
  for (const time of [1.5, 4.6]) {
    const left = await height(time, 330)
    const right = await height(time, 950)
    expect(left, `left side at ${time}`).toBeGreaterThan(200)
    expect(right, `right side at ${time}`).toBeGreaterThan(left + 20)
  }
})
