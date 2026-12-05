import { readFile } from "node:fs/promises"
import JSZip from "jszip"
import { expect, test, type Page } from "./support/test"

import { makeAudio, makeVideo, pixelsAt, probe, serveMediabunny } from "./support/media"

// The Video Editor on real files made in the page: flat-coloured clips (so blends can be checked pixel by pixel), a
// still image, a title and a music track. The preview canvas and the exported file are both read back and compared.

declare global {
  interface Window {
    __workers: Record<string, number>
  }
}

type Rgb = [number, number, number]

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

async function open(page: Page) {
  await page.goto("/tools/video-editor")
  await page.waitForFunction(() => {
    const input = document.querySelector('input[aria-label="Choose media files"]')
    return Boolean(input && Object.keys(input).some((key) => key.startsWith("__reactProps")))
  })
}

const solid = (color: string, seconds: number, tone: number) => ({ container: "mp4", video: "avc", audio: "opus", width: 640, height: 360, seconds, fps: 30, pattern: "solid", color, tone }) as const

async function png(page: Page, width: number, height: number, color: string) {
  const base64 = await page.evaluate(async ({ width, height, color }) => {
    const canvas = new OffscreenCanvas(width, height)
    const context = canvas.getContext("2d")!
    context.fillStyle = color
    context.fillRect(0, 0, width, height)
    const bytes = new Uint8Array(await (await canvas.convertToBlob({ type: "image/png" })).arrayBuffer())
    let binary = ""
    for (const byte of bytes) binary += String.fromCharCode(byte)
    return btoa(binary)
  }, { width, height, color })
  return Buffer.from(base64, "base64")
}

async function importMedia(page: Page, files: { name: string; buffer: Buffer; mimeType: string }[]) {
  const before = await page.locator("li[data-media-name]").count()
  await page.locator('input[aria-label="Choose media files"]').setInputFiles(files)
  await expect(page.locator("li[data-media-name]")).toHaveCount(before + files.length, { timeout: 30_000 })
}

const clips = (page: Page, name?: string) => page.locator(name ? `[data-clip-name="${name}"]` : "[data-clip-id]")
/** Clip start and length, each within 20 ms (a generated file's length includes its sound's last packet). */
function expectTimes(actual: number[][], expected: number[][]) {
  expect(actual.length).toBe(expected.length)
  actual.forEach((pair, index) => pair.forEach((value, at) => expect(Math.abs(value - expected[index][at]), `${actual} vs ${expected}`).toBeLessThan(0.02)))
}

const canvas = (page: Page) => page.getByTestId("preview-canvas")

async function clipTimes(page: Page, name: string) {
  return clips(page, name).evaluateAll((elements) => elements.map((element) => [Number((element as HTMLElement).dataset.start), Number((element as HTMLElement).dataset.duration)]))
}

/** Screen x of a timeline time. */
async function timeX(page: Page, time: number) {
  const ruler = (await page.getByTestId("time-ruler").boundingBox())!
  const zoom = Number(await page.getByTestId("timeline-scroller").getAttribute("data-zoom"))
  return { x: ruler.x + time * zoom, y: ruler.y + ruler.height / 2, zoom }
}

/** Moves the playhead by clicking the ruler, and waits until the paused preview has drawn that frame. */
async function seek(page: Page, time: number) {
  const { x, y } = await timeX(page, time)
  await page.mouse.click(x, y)
  await expect.poll(async () => Number(await page.getByTestId("playhead").getAttribute("data-time"))).toBeCloseTo(time, 1)
  const at = Number(await page.getByTestId("playhead").getAttribute("data-time"))
  await expect.poll(async () => {
    const [drawn, ready] = await canvas(page).evaluate((element) => [(element as HTMLCanvasElement).dataset.time, (element as HTMLCanvasElement).dataset.ready])
    return Math.abs(Number(drawn) - at) < 0.0005 && ready === "true"
  }).toBe(true)
  return at
}

/** Colours on the preview canvas at points given as fractions of its size. */
async function previewPixels(page: Page, points: [number, number][]): Promise<Rgb[]> {
  return canvas(page).evaluate((element, points) => {
    const target = element as HTMLCanvasElement
    const context = target.getContext("2d")!
    return points.map(([fx, fy]) => {
      const [r, g, b] = context.getImageData(Math.round(fx * (target.width - 1)), Math.round(fy * (target.height - 1)), 1, 1).data
      return [r, g, b] as Rgb
    })
  }, points)
}

/** How many very bright and very dark pixels a row of the preview has (a title's text and its box). */
async function rowContrast(page: Page, fy: number) {
  return canvas(page).evaluate((element, fy) => {
    const target = element as HTMLCanvasElement
    const data = target.getContext("2d")!.getImageData(0, Math.round(fy * (target.height - 1)), target.width, 1).data
    let white = 0
    let black = 0
    for (let index = 0; index < data.length; index += 4) {
      if (data[index] > 220 && data[index + 1] > 220 && data[index + 2] > 220) white++
      if (data[index] < 30 && data[index + 1] < 30 && data[index + 2] < 30) black++
    }
    return { white, black }
  }, fy)
}

function expectColor(actual: Rgb, expected: Rgb, tolerance: number, what: string) {
  const off = actual.map((value, index) => Math.abs(value - expected[index]))
  expect(Math.max(...off), `${what}: ${actual} vs ${expected}`).toBeLessThanOrEqual(tolerance)
}

async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }, alt = false) {
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  if (alt) await page.keyboard.down("Alt")
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 })
  await page.mouse.move(to.x, to.y, { steps: 4 })
  await page.mouse.up()
  if (alt) await page.keyboard.up("Alt")
}

async function centre(page: Page, selector: string, index = 0) {
  const box = (await page.locator(selector).nth(index).boundingBox())!
  return { x: box.x + box.width / 2, y: box.y + box.height / 2, box }
}

async function downloadFrom(page: Page, click: () => Promise<void>) {
  const [download] = await Promise.all([page.waitForEvent("download"), click()])
  return { name: download.suggestedFilename(), bytes: new Uint8Array(await readFile((await download.path())!)) }
}

const properties = (page: Page) => page.getByRole("region", { name: "Clip settings" })

/** Red 0–2.5 s crossfading (1 s) into blue 2.5–4.5 and 4.5–5.5 (split), a green still 5.5–7.5, a title 0–5 and a tone 0–6. */
async function buildProject(page: Page) {
  await page.getByRole("button", { name: /^720p/ }).click()
  await expect(page.getByTestId("document-summary")).toContainText("1280 × 720")
  const audioFile = await makeAudio(page, { seconds: 6, tone: 880 })
  await importMedia(page, [
    { name: "red.mp4", buffer: await makeVideo(page, solid("#ff0000", 3, 440)), mimeType: "video/mp4" },
    { name: "blue.mp4", buffer: await makeVideo(page, solid("#0000ff", 3, 660)), mimeType: "video/mp4" },
    { name: "green.png", buffer: await png(page, 640, 360, "#00ff00"), mimeType: "image/png" },
    { name: "tone.webm", buffer: audioFile, mimeType: "audio/webm" },
  ])
  await expect(page.locator('li[data-media-name="red.mp4"] [data-testid="media-duration"]')).toHaveText("0:03.0")
  await expect(page.locator('li[data-media-name="red.mp4"] img')).toBeVisible()

  // Red at the playhead (0), then trimmed by dragging its end edge from 3 s to 2.5 s.
  await page.getByRole("button", { name: "Add red.mp4 to the timeline" }).click()
  expectTimes(await clipTimes(page, "red.mp4"), [[0, 3]])
  const { zoom } = await timeX(page, 0)
  const edge = await centre(page, '[data-clip-name="red.mp4"] [data-trim="end"]')
  await drag(page, edge, { x: (await timeX(page, 2.5)).x, y: edge.y })
  expect(await clipTimes(page, "red.mp4")).toEqual([[0, 2.5]])

  // Blue lands in the free space after red; moved away (Alt: no snapping), then back, where it snaps to red's end.
  await page.getByRole("button", { name: "Add blue.mp4 to the timeline" }).click()
  expectTimes(await clipTimes(page, "blue.mp4"), [[2.5, 3]])
  const blue = await centre(page, '[data-clip-name="blue.mp4"]')
  await drag(page, blue, { x: blue.x + 1.3 * zoom, y: blue.y }, true)
  expect((await clipTimes(page, "blue.mp4"))[0][0]).toBeCloseTo(3.8, 1)
  const moved = await centre(page, '[data-clip-name="blue.mp4"]')
  await drag(page, moved, { x: moved.x - 1.25 * zoom, y: moved.y })
  expect((await clipTimes(page, "blue.mp4"))[0][0]).toBe(2.5)

  // Split blue at 4.5 s with S.
  await seek(page, 4.5)
  await page.locator('[data-clip-name="blue.mp4"]').first().click()
  await page.keyboard.press("s")
  await expect(clips(page, "blue.mp4")).toHaveCount(2)
  const pieces = await clipTimes(page, "blue.mp4")
  expect(pieces[0][0]).toBe(2.5)
  expect(pieces[1][0]).toBeCloseTo(4.5, 1)

  // A 1 s crossfade from red into blue.
  await clips(page, "blue.mp4").first().click()
  await properties(page).getByLabel("Transition", { exact: true }).selectOption("crossfade")
  await properties(page).getByLabel("Transition length").fill("1")
  await expect(clips(page, "blue.mp4").first()).toHaveAttribute("data-transition", "crossfade:1")

  // The still goes after blue; 2 s long.
  await page.getByRole("button", { name: "Add green.png to the timeline" }).click()
  const greenStart = (await clipTimes(page, "green.png"))[0][0]
  await properties(page).getByLabel("Duration").fill("2")
  expect(await clipTimes(page, "green.png")).toEqual([[greenStart, 2]])

  // A title over the first seconds, on the top track, with an opaque box; the tone on the audio track.
  await seek(page, 0)
  await page.getByRole("button", { name: "Title", exact: true }).click()
  await properties(page).getByLabel("Text", { exact: true }).fill("HELLO")
  await page.getByRole("slider", { name: "Box opacity" }).fill("1")
  await expect(clips(page, "HELLO")).toHaveAttribute("data-duration", "5.000")
  await page.getByRole("button", { name: "Add tone.webm to the timeline" }).click()
  expectTimes(await clipTimes(page, "tone.webm"), [[0, 6]])
  return { end: greenStart + 2 }
}

const BELOW_TITLE: [number, number] = [0.1, 0.9]
const RED: Rgb = [255, 0, 0]
const BLUE: Rgb = [0, 0, 255]
const GREEN: Rgb = [0, 255, 0]
const BLEND: Rgb = [128, 0, 128]

test("build a multitrack project, preview it frame-accurately, export MP4 that matches, undo and redo, and restore after reload", async ({ page }) => {
  test.setTimeout(240_000)
  await open(page)
  const { end } = await buildProject(page)
  expect(end).toBeCloseTo(7.5, 1)

  // The preview, paused, at exact times.
  const checks: [number, Rgb, string][] = [[1, RED, "red"], [2.5, BLEND, "crossfade"], [3.5, BLUE, "blue"], [6, GREEN, "still"]]
  const shown: Rgb[] = []
  for (const [time, color, what] of checks) {
    const at = await seek(page, time)
    expect(at).toBeCloseTo(time, 1)
    const [pixel] = await previewPixels(page, [BELOW_TITLE])
    expectColor(pixel, color, what === "crossfade" ? 40 : 30, `preview ${what} at ${time}`)
    shown.push(pixel)
  }
  // The title shows (white letters on its black box) while it's on, and not after.
  await seek(page, 1)
  const title = await rowContrast(page, 0.5)
  expect(title.white).toBeGreaterThan(10)
  expect(title.black).toBeGreaterThan(20)
  await seek(page, 6)
  expect(await rowContrast(page, 0.5)).toEqual({ white: 0, black: 0 })

  // Export MP4 at half size.
  await page.getByRole("button", { name: "Export", exact: true }).click()
  const dialog = page.getByRole("dialog", { name: "Export video" })
  await dialog.getByRole("button", { name: "Half" }).click()
  await dialog.getByRole("button", { name: "30", exact: true }).click()
  await expect(dialog.getByTestId("export-summary")).toContainText("640×360 · 30 fps")
  await dialog.getByRole("button", { name: "Export MP4" }).click()
  await expect(dialog.getByTestId("export-result")).toBeVisible({ timeout: 120_000 })
  const file = await downloadFrom(page, () => dialog.getByRole("button", { name: "Download Untitled-video.mp4" }).click())
  expect(file.name).toBe("Untitled-video.mp4")
  expect(await page.evaluate(() => window.__workers["hellyeah-video-export"] ?? 0)).toBe(0)
  const info = await probe(page, file.bytes)
  expect(info.video).toMatchObject({ codec: "avc", width: 640, height: 360 })
  expect(info.audio?.codec).toBe("aac")
  expect(info.duration).toBeGreaterThan(7.4)
  expect(info.duration).toBeLessThan(7.65)
  for (const [index, [time, color, what]] of checks.entries()) {
    const [pixel] = await pixelsAt(page, file.bytes, time, [[64, 324]])
    expectColor(pixel, color, what === "crossfade" ? 45 : 35, `export ${what} at ${time}`)
    // And it matches what the preview showed.
    expectColor(pixel, shown[index], 45, `export vs preview ${what}`)
  }
  await dialog.getByRole("button", { name: "Close export" }).click()

  // Undo and redo a delete.
  await clips(page, "green.png").click()
  await page.keyboard.press("Delete")
  await expect(clips(page, "green.png")).toHaveCount(0)
  await page.keyboard.press("Control+z")
  await expect(clips(page, "green.png")).toHaveCount(1)
  await page.keyboard.press("Control+Shift+z")
  await expect(clips(page, "green.png")).toHaveCount(0)
  await page.getByRole("button", { name: "Undo" }).click()
  await expect(clips(page, "green.png")).toHaveCount(1)

  // Autosave: after a reload the project, its media and the crossfade are back, and the preview draws the same.
  await expect(page.getByTestId("save-status")).toHaveAttribute("data-state", "saved")
  await page.reload()
  await expect(clips(page)).toHaveCount(6)
  await expect(page.locator("li[data-media-name]")).toHaveCount(4)
  await expect(clips(page, "blue.mp4").first()).toHaveAttribute("data-transition", "crossfade:1")
  await expect(page.getByTestId("document-summary")).toContainText("1280 × 720")
  await seek(page, 2.5)
  expectColor((await previewPixels(page, [BELOW_TITLE]))[0], BLEND, 40, "restored crossfade")
})

test("save and reopen a .hyvideo project; damaged projects are refused with the reason", async ({ page }) => {
  test.setTimeout(180_000)
  await open(page)
  await buildProject(page)
  const project = await downloadFrom(page, () => page.getByRole("button", { name: "Save project" }).click())
  expect(project.name).toBe("Untitled-video.hyvideo")
  const zip = await JSZip.loadAsync(project.bytes)
  expect(Object.values(zip.files).filter((entry) => !entry.dir && entry.name.startsWith("media/"))).toHaveLength(4)

  // A new, empty project, then the saved one opened again.
  page.once("dialog", (dialog) => void dialog.accept())
  await page.getByRole("button", { name: "New project" }).click()
  await expect(clips(page)).toHaveCount(0)
  await page.locator('input[aria-label="Choose a project file to open"]').setInputFiles({ name: "Untitled-video.hyvideo", mimeType: "application/zip", buffer: Buffer.from(project.bytes) })
  await expect(page.getByTestId("editor-notice")).toContainText("Opened “Untitled-video.hyvideo”")
  await expect(clips(page)).toHaveCount(6)
  await expect(page.locator("li[data-media-name]")).toHaveCount(4)
  await seek(page, 3.5)
  expectColor((await previewPixels(page, [BELOW_TITLE]))[0], BLUE, 30, "reopened blue")

  // Not a ZIP at all.
  await page.locator('input[aria-label="Choose a project file to open"]').setInputFiles({ name: "broken.hyvideo", mimeType: "application/zip", buffer: Buffer.from("not a project") })
  await expect(page.getByTestId("editor-notice")).toContainText("isn’t a Video Editor project")
  // A clip sped past what the engine allows.
  const json = JSON.parse(await zip.file("project.json")!.async("string"))
  json.project.tracks.find((track: { kind: string; clips: { speed: number }[] }) => track.kind === "video" && track.clips.length > 1).clips[0].speed = 10
  zip.file("project.json", JSON.stringify(json))
  const damaged = await zip.generateAsync({ type: "nodebuffer" })
  await page.locator('input[aria-label="Choose a project file to open"]').setInputFiles({ name: "damaged.hyvideo", mimeType: "application/zip", buffer: damaged })
  await expect(page.getByTestId("editor-notice")).toContainText("speed is missing or out of range")
  // A missing media file.
  const missing = await JSZip.loadAsync(project.bytes)
  missing.remove(Object.values(missing.files).find((entry) => !entry.dir && entry.name.startsWith("media/"))!.name)
  await page.locator('input[aria-label="Choose a project file to open"]').setInputFiles({ name: "missing.hyvideo", mimeType: "application/zip", buffer: await missing.generateAsync({ type: "nodebuffer" }) })
  await expect(page.getByTestId("editor-notice")).toContainText("is missing from the project file")
  // The open project is untouched by the refusals.
  await expect(clips(page)).toHaveCount(6)
})

test("export can be cancelled, and the worker is stopped", async ({ page }) => {
  test.setTimeout(120_000)
  await open(page)
  await importMedia(page, [{ name: "long.png", buffer: await png(page, 1920, 1080, "#336699"), mimeType: "image/png" }])
  await page.getByRole("button", { name: "Add long.png to the timeline" }).click()
  await clips(page, "long.png").click()
  await properties(page).getByLabel("Duration").fill("120")
  await expect(clips(page, "long.png")).toHaveAttribute("data-duration", "120.000")
  await page.getByRole("button", { name: "Export", exact: true }).click()
  const dialog = page.getByRole("dialog", { name: "Export video" })
  await dialog.getByRole("button", { name: "Export MP4" }).click()
  await expect.poll(async () => Number((await dialog.getByTestId("export-progress").textContent())?.replace("%", "") ?? 0), { timeout: 60_000 }).toBeGreaterThan(0)
  expect(await page.evaluate(() => window.__workers["hellyeah-video-export"])).toBe(1)
  await dialog.getByRole("button", { name: "Cancel export" }).click()
  await expect(dialog.getByRole("status")).toContainText("Export cancelled")
  expect(await page.evaluate(() => window.__workers["hellyeah-video-export"])).toBe(0)
  await expect(dialog.getByRole("button", { name: "Export MP4" })).toBeEnabled()
})

test("keyboard: play and pause, frame steps, Delete ignored while typing, and the app's Ctrl+K still opens search", async ({ page }) => {
  test.setTimeout(120_000)
  await open(page)
  await importMedia(page, [{ name: "clip.mp4", buffer: await makeVideo(page, solid("#ff0000", 3, 440)), mimeType: "video/mp4" }])
  await page.getByRole("button", { name: "Add clip.mp4 to the timeline" }).click()
  await page.getByRole("button", { name: "Title", exact: true }).click()
  await expect(clips(page)).toHaveCount(2)

  // Space plays; K pauses; the playhead has moved on.
  await page.locator("main").click({ position: { x: 5, y: 5 } }).catch(() => undefined)
  await clips(page, "clip.mp4").click()
  await page.keyboard.press("Space")
  await expect(page.getByTestId("play-toggle")).toHaveAccessibleName("Pause")
  await expect.poll(async () => Number(await page.getByTestId("playhead").getAttribute("data-time"))).toBeGreaterThan(0.3)
  await page.keyboard.press("k")
  await expect(page.getByTestId("play-toggle")).toHaveAccessibleName("Play")
  // Frame steps at 30 fps.
  await page.keyboard.press("Home")
  await page.keyboard.press("ArrowRight")
  await page.keyboard.press("ArrowRight")
  await expect(page.getByTestId("timecode")).toHaveText("0:00.02")
  await page.keyboard.press("ArrowLeft")
  await expect(page.getByTestId("timecode")).toHaveText("0:00.01")

  // In the title's text field, Delete and Backspace edit the text; the clip stays.
  await clips(page, "Title").click()
  const text = properties(page).getByLabel("Text", { exact: true })
  await text.click()
  await page.keyboard.press("End")
  await page.keyboard.press("Backspace")
  await page.keyboard.press("Home")
  await page.keyboard.press("Delete")
  await expect(text).toHaveValue("itl")
  await expect(clips(page)).toHaveCount(2)
  // S and Space are typed too.
  await page.keyboard.type(" s")
  await expect(text).toHaveValue(" sitl")
  await expect(clips(page)).toHaveCount(2)
  // Off the field, Delete removes the selected clip.
  await clips(page, " sitl").click()
  await page.keyboard.press("Delete")
  await expect(clips(page)).toHaveCount(1)

  // The app's search still opens with Ctrl+K.
  await page.keyboard.press("Control+k")
  await expect(page.getByRole("dialog", { name: "Search everything" })).toBeVisible()
})

test("with ten clips, scrubbing and moving clips keep each preview frame under 250 ms", async ({ page }) => {
  test.setTimeout(180_000)
  await open(page)
  await importMedia(page, [
    { name: "a.mp4", buffer: await makeVideo(page, { container: "mp4", video: "avc", audio: "opus", width: 1280, height: 720, seconds: 2, fps: 30 }), mimeType: "video/mp4" },
    { name: "b.mp4", buffer: await makeVideo(page, solid("#0000ff", 2, 660)), mimeType: "video/mp4" },
  ])
  for (let index = 0; index < 5; index++) {
    await page.getByRole("button", { name: "Add a.mp4 to the timeline" }).click()
    await page.getByRole("button", { name: "Add b.mp4 to the timeline" }).click()
  }
  await expect(clips(page)).toHaveCount(10)
  await page.getByRole("button", { name: "Fit" }).click()

  const times: number[] = []
  for (const time of [1, 5.5, 2.3, 9.1, 13.7, 0.4, 17.2, 11, 6.6, 19.5]) {
    await seek(page, time)
    times.push(Number(await canvas(page).getAttribute("data-render-ms")))
  }
  // Moving clips redraws the frame under the playhead each time.
  await seek(page, 3)
  for (let index = 0; index < 5; index++) {
    const clip = await centre(page, "[data-clip-id]", 9)
    await drag(page, clip, { x: clip.x + 20, y: clip.y }, true)
    await expect.poll(async () => canvas(page).evaluate((element) => (element as HTMLCanvasElement).dataset.ready)).toBe("true")
    times.push(Number(await canvas(page).getAttribute("data-render-ms")))
  }
  expect(Math.max(...times), `frame times: ${times.join(", ")} ms`).toBeLessThan(250)
})

test("WebM export with a clip at 2× and a dip to black, after dragging a clip in from the media bin", async ({ page }) => {
  test.setTimeout(180_000)
  await open(page)
  await page.getByRole("button", { name: /^720p/ }).click()
  await importMedia(page, [
    { name: "red.mp4", buffer: await makeVideo(page, solid("#ff0000", 3, 440)), mimeType: "video/mp4" },
    { name: "blue.mp4", buffer: await makeVideo(page, solid("#0000ff", 3, 660)), mimeType: "video/mp4" },
  ])
  await page.getByRole("button", { name: "Add red.mp4 to the timeline" }).click()
  await properties(page).getByLabel("Speed").selectOption("2")
  expectTimes(await clipTimes(page, "red.mp4"), [[0, 1.5]])

  // Dragged from the bin onto the lowest video track, just after red: it snaps to red's end.
  const lane = page.locator('[data-track-name="Video 1"]')
  const laneBox = (await lane.boundingBox())!
  const { x } = await timeX(page, 1.55)
  await page.locator('li[data-media-name="blue.mp4"]').dragTo(lane, { targetPosition: { x: x - laneBox.x, y: laneBox.height / 2 } })
  await expect(clips(page, "blue.mp4")).toHaveCount(1)
  const blueStart = (await clipTimes(page, "blue.mp4"))[0][0]
  const redEnd = (await clipTimes(page, "red.mp4"))[0][1]
  expect(blueStart).toBe(redEnd)

  await clips(page, "blue.mp4").click()
  await properties(page).getByLabel("Transition", { exact: true }).selectOption("dip")
  await properties(page).getByLabel("Transition length").fill("1")
  await expect(clips(page, "blue.mp4")).toHaveAttribute("data-transition", "dip:1")

  // At the cut the preview is black; half way into the dip it's half red.
  await seek(page, blueStart)
  expectColor((await previewPixels(page, [[0.5, 0.5]]))[0], [0, 0, 0], 20, "preview at the cut")
  await seek(page, 0.5)
  expectColor((await previewPixels(page, [[0.5, 0.5]]))[0], RED, 30, "preview red")

  await page.getByRole("button", { name: "Export", exact: true }).click()
  const dialog = page.getByRole("dialog", { name: "Export video" })
  await dialog.getByRole("button", { name: /^WebM/ }).click()
  await dialog.getByRole("button", { name: "Half" }).click()
  await dialog.getByRole("button", { name: "25", exact: true }).click()
  await dialog.getByRole("button", { name: "Export WebM" }).click()
  await expect(dialog.getByTestId("export-result")).toBeVisible({ timeout: 120_000 })
  const file = await downloadFrom(page, () => dialog.getByRole("button", { name: "Download Untitled-video.webm" }).click())
  const info = await probe(page, file.bytes)
  expect(info.video).toMatchObject({ codec: "vp9", width: 640, height: 360 })
  expect(info.audio?.codec).toBe("opus")
  expect(info.duration).toBeGreaterThan(blueStart + 2.9)
  expect(info.duration).toBeLessThan(blueStart + 3.15)
  const at = async (time: number) => (await pixelsAt(page, file.bytes, time, [[320, 180]]))[0]
  expectColor(await at(0.5), RED, 35, "export red")
  expectColor(await at(blueStart), [0, 0, 0], 25, "export at the cut")
  expectColor(await at(blueStart + 2), BLUE, 35, "export blue")
})

/* ------------------------------------------------------------ phones, tablets and the keyboard */

/** The page's widest point, and any on-screen button or field under 40 px on a side. */
async function layoutProblems(page: Page) {
  return page.evaluate(() => {
    const small = [...document.querySelectorAll<HTMLElement>("main button, main select, main input:not([type=file]):not([type=checkbox]):not([type=range])")]
      .filter((element) => { const box = element.getBoundingClientRect(); return box.width > 0 && box.height > 0 && (box.width < 40 || box.height < 40) })
      .map((element) => `${element.getAttribute("aria-label") ?? element.textContent?.trim()} ${Math.round(element.getBoundingClientRect().width)}×${Math.round(element.getBoundingClientRect().height)}`)
    return { overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth, small }
  })
}

for (const [width, height, theme] of [[390, 844, "light"], [768, 1024, "dark"]] as const) {
  test(`fits a ${width} px screen (${theme}): no sideways scroll, 40 px controls, the timeline scrolls inside itself and Export fits`, async ({ page }) => {
    test.setTimeout(120_000)
    await page.addInitScript((value) => localStorage.setItem("theme", value), theme)
    await page.setViewportSize({ width, height })
    await open(page)
    await importMedia(page, [{ name: "clip.mp4", buffer: await makeVideo(page, solid("#ff0000", 3, 440)), mimeType: "video/mp4" }])
    await page.getByRole("button", { name: "Add clip.mp4 to the timeline" }).click()
    await expect(clips(page)).toHaveCount(1)

    expect(await layoutProblems(page)).toEqual({ overflow: 0, small: [] })
    const scroller = page.getByTestId("timeline-scroller")
    expect(await scroller.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true)
    // Every track's controls are on screen next to its lane.
    for (const name of ["Mute Video 1", "Hide Video 1", "Lock Video 1", "Mute Audio 1"]) await expect(page.getByRole("button", { name })).toBeInViewport({ ratio: 1 }).catch(async () => {
      await page.getByRole("button", { name }).scrollIntoViewIfNeeded()
      await expect(page.getByRole("button", { name })).toBeInViewport({ ratio: 1 })
    })

    await page.getByRole("button", { name: "Export", exact: true }).click()
    expect(await layoutProblems(page)).toEqual({ overflow: 0, small: [] })
    const box = (await page.getByRole("dialog", { name: "Export video" }).boundingBox())!
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.y).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(width)
    expect(box.y + box.height).toBeLessThanOrEqual(height)
  })
}

test("keyboard: the ruler is a playhead slider, the export dialog keeps and returns focus, focus rings show", async ({ page }) => {
  test.setTimeout(120_000)
  await open(page)
  await importMedia(page, [{ name: "clip.mp4", buffer: await makeVideo(page, solid("#ff0000", 3, 440)), mimeType: "video/mp4" }])
  await page.getByRole("button", { name: "Add clip.mp4 to the timeline" }).click()
  await expect(clips(page)).toHaveCount(1)

  const slider = page.getByRole("slider", { name: "Playhead" })
  await slider.focus()
  await page.keyboard.press("End")
  await expect.poll(async () => Number(await slider.getAttribute("aria-valuenow"))).toBeGreaterThan(2.9)
  await page.keyboard.press("Home")
  await expect(slider).toHaveAttribute("aria-valuenow", "0")
  // The 0:00 label starts clear of the playhead parked at the start, and isn't cut off by the scroller's edge.
  const zero = (await slider.locator('[data-ruler-label="0"]').boundingBox())!
  const line = (await page.getByTestId("playhead").boundingBox())!
  const scroller = (await page.getByTestId("timeline-scroller").boundingBox())!
  expect(zero.x).toBeGreaterThan(line.x + line.width)
  expect(zero.x).toBeGreaterThan(scroller.x)
  await page.keyboard.press("Shift+ArrowRight")
  await expect(slider).toHaveAttribute("aria-valuenow", "1")
  await page.keyboard.press("ArrowLeft")
  await expect(slider).toHaveAttribute("aria-valuenow", "0.97")
  await expect(slider).toBeFocused()
  expect(await slider.evaluate((element) => getComputedStyle(element).boxShadow)).not.toBe("none")

  // Shortcuts stay out of the way while typing: S and the arrows edit the project name, not the timeline.
  await page.keyboard.press("Escape")
  const name = page.getByRole("textbox", { name: "Project name" })
  await name.fill("Trip")
  await name.press("s")
  await name.press("ArrowLeft")
  await expect(clips(page)).toHaveCount(1)
  await expect(slider).toHaveAttribute("aria-valuenow", "0.97")
  await expect(name).toHaveValue("Trips")

  // Tab reaches the toolbar; Export opens a dialog that keeps Tab inside and gives focus back when it closes.
  const exportButton = page.getByRole("button", { name: "Export", exact: true })
  await exportButton.focus()
  await page.keyboard.press("Enter")
  const dialog = page.getByRole("dialog", { name: "Export video" })
  await expect(dialog).toBeFocused()
  for (let index = 0; index < 12; index++) {
    await page.keyboard.press("Tab")
    expect(await dialog.evaluate((element) => element.contains(document.activeElement))).toBe(true)
  }
  await page.keyboard.press("Escape")
  await expect(dialog).toHaveCount(0)
  await expect(exportButton).toBeFocused()

  // Icon-only buttons all have names.
  expect(await page.locator("main button").evaluateAll((buttons) => buttons.filter((button) => !(button.getAttribute("aria-label") || button.textContent?.trim())).length)).toBe(0)
})

test("the frame can sit on a wallpaper instead of a colour, and it stays after a reload", async ({ page }) => {
  await open(page)
  const corners: [number, number][] = [[0.02, 0.02], [0.98, 0.02], [0.02, 0.98], [0.98, 0.98], [0.5, 0.5]]
  // A new project is black.
  await expect.poll(async () => (await previewPixels(page, corners)).every((rgb) => rgb.every((value) => value < 8))).toBe(true)
  await page.getByRole("button", { name: "Wallpaper", exact: true }).click()
  await page.locator('[data-wallpaper="amethyst"]').click()
  await expect(page.locator('[data-wallpaper="amethyst"]')).toHaveAttribute("aria-checked", "true")
  // The picture, not its placeholder colour: the corners differ from one another and none is black.
  const painted = async () => {
    const pixels = await previewPixels(page, corners)
    const spread = Math.max(...pixels.map((rgb) => rgb[0])) - Math.min(...pixels.map((rgb) => rgb[0]))
    return pixels.every((rgb) => Math.max(...rgb) > 20) && spread > 30
  }
  await expect.poll(painted, { timeout: 15_000 }).toBe(true)
  // Autosave runs half a second after a change.
  await page.waitForTimeout(800)
  await expect(page.getByTestId("save-status")).toHaveAttribute("data-state", "saved")
  await page.reload()
  await expect(page.locator('[data-wallpaper="amethyst"]')).toHaveAttribute("aria-checked", "true", { timeout: 15_000 })
  await expect.poll(painted, { timeout: 15_000 }).toBe(true)
  // Back to the colour.
  await page.getByRole("button", { name: "Colour", exact: true }).click()
  await expect.poll(async () => (await previewPixels(page, corners)).every((rgb) => rgb.every((value) => value < 8))).toBe(true)
})
