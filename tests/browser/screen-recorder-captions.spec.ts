import { existsSync } from "node:fs"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"
import JSZip from "jszip"
import { expect, test, type BrowserContext, type Page } from "./support/test"

import { audioStats, makeVideo, pixelsAt, probe, serveMediabunny } from "./support/media"

// The Screen Recorder's caption styles (checked pixel by pixel in the preview and in the exported MP4), speed ramps
// (the export's length and pitch against the maths in model/ramps.ts), rebindable shortcuts that persist, and
// translated captions with a real OPUS-MT model (downloaded from Hugging Face once, then served from tests/.cache).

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

async function importFile(page: Page, buffer: Buffer, name = "demo.mp4") {
  await page.locator('input[aria-label="Choose a screen recording or project"]').setInputFiles({ name, mimeType: "video/mp4", buffer })
  await expect(page.getByTestId("preview-canvas")).toHaveAttribute("data-ready", "true")
}

async function downloadFrom(page: Page, click: () => Promise<void>) {
  const [download] = await Promise.all([page.waitForEvent("download"), click()])
  return { name: download.suggestedFilename(), bytes: new Uint8Array(await readFile((await download.path())!)) }
}

const video = (page: Page, seconds = 4) => makeVideo(page, { container: "mp4", video: "avc", audio: "opus", width: 1280, height: 720, seconds, fps: 30, pattern: "quadrants" })
const near = (a: number[], b: number[], tolerance = 40) => a.every((value, index) => Math.abs(value - b[index]) <= tolerance)

/** Saves the open project, changes its project.json, and opens it again. */
async function editProject(page: Page, change: (project: Record<string, unknown>) => void) {
  await page.getByTestId("project-menu").click()
  const saved = await downloadFrom(page, () => page.getByTestId("save-project").click())
  const zip = await JSZip.loadAsync(saved.bytes)
  const json = JSON.parse(await zip.file("project.json")!.async("string"))
  change(json.project)
  zip.file("project.json", JSON.stringify(json))
  const buffer = await zip.generateAsync({ type: "nodebuffer" })
  await page.locator('input[aria-label="Choose a project file to open"]').setInputFiles({ name: "demo.hyscreen", mimeType: "application/zip", buffer })
  await expect(page.getByTestId("preview-canvas")).toHaveAttribute("data-ready", "true")
}

/** A transcript of one phrase from 0.5 s to 3.5 s, words timed by length as the editor does it. */
function transcript(text: string, language = "en") {
  const parts = text.split(" ")
  const weights = parts.map((part) => part.length + 1)
  const total = weights.reduce((sum, weight) => sum + weight, 0)
  let at = 0.5
  const words = parts.map((part, index) => {
    const end = index === parts.length - 1 ? 3.5 : at + (3 * weights[index]) / total
    const word = { start: Math.round(at * 1000) / 1000, end: Math.round(end * 1000) / 1000, text: part, phrase: 0 }
    at = end
    return word
  })
  return { words, language, model: "Whisper Tiny", source: "screen" }
}

const previewPixel = (page: Page, fx: number, fy: number) => page.getByTestId("preview-canvas").evaluate((canvas: HTMLCanvasElement, [fx, fy]) => {
  const context = canvas.getContext("2d")!
  return [...context.getImageData(Math.round(canvas.width * fx), Math.round(canvas.height * fy), 1, 1).data].slice(0, 3)
}, [fx, fy])

test("a caption style is drawn the same in the preview and the exported MP4, word highlight included", async ({ page }) => {
  test.setTimeout(180_000)
  await open(page)
  await importFile(page, await video(page))
  const look = { position: "top", x: 0.5, y: 0.5, font: "sans", bold: true, fontSize: 0.08, color: "#ffffff", backdrop: "box", boxColor: "#ff00ff", boxOpacity: 1, maxLines: 1, highlight: true, highlightColor: "#00ff00" }
  await editProject(page, (project) => {
    project.transcript = transcript("hello brave new world")
    const style = project.style as { captions: Record<string, unknown> }
    style.captions = { burn: true, style: { fontSize: 0.08, color: "#ffffff", background: true, position: "top" }, look }
  })

  // The caption box's top padding (6% of the height down, above the text), in magenta; nothing at the bottom.
  await page.getByRole("tab", { name: "Captions" }).click()
  await expect(page.getByTestId("caption-look")).toBeVisible()
  await page.getByTestId("play").focus()
  await page.keyboard.press("Home")
  for (let step = 0; step < 60; step++) await page.keyboard.press("ArrowRight")
  await expect.poll(async () => near(await previewPixel(page, 0.5, 48 / 720), [255, 0, 255])).toBe(true)
  expect(near(await previewPixel(page, 0.5, 680 / 720), [255, 0, 255])).toBe(false)

  await page.getByTestId("export").click()
  const dialog = page.getByRole("dialog", { name: "Export video" })
  await dialog.getByRole("button", { name: "720p" }).click()
  await dialog.getByRole("button", { name: "Export MP4" }).click()
  await expect(dialog.getByTestId("export-result")).toBeVisible({ timeout: 150_000 })
  const file = await downloadFrom(page, () => dialog.getByRole("button", { name: /^Download/ }).click())

  const [box, bottom, before] = [...await pixelsAt(page, file.bytes, 2.0, [[640, 48], [640, 680]]), ...await pixelsAt(page, file.bytes, 0.2, [[640, 48]])]
  expect(near(box, [255, 0, 255]), `box ${box}`).toBe(true)
  expect(near(bottom, [255, 0, 255])).toBe(false)
  expect(near(before, [255, 0, 255]), "no caption before the first word").toBe(false)
  // Across the text line at 2 s ("brave" is being said): green glyphs (the highlight) and white ones (the rest).
  const row = await pixelsAt(page, file.bytes, 2.0, Array.from({ length: 540 }, (_, index): [number, number] => [100 + index * 2, 100]))
  const green = row.filter(([r, g, b]) => g > 150 && r < 120 && b < 120).length
  const white = row.filter(([r, g, b]) => r > 200 && g > 200 && b > 200).length
  expect(green, "highlighted word").toBeGreaterThan(5)
  expect(white, "other words").toBeGreaterThan(5)

  // A custom position, dragged on the preview: the box leaves the top and lands where it was dropped.
  await dialog.getByRole("button", { name: "Close export" }).click()
  await page.getByTestId("caption-look").getByRole("button", { name: "Custom" }).click()
  const handle = page.getByTestId("caption-handle")
  await expect(handle).toBeVisible()
  const canvas = (await page.getByTestId("preview-canvas").boundingBox())!
  const from = (await handle.boundingBox())!
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(canvas.x + canvas.width * 0.5, canvas.y + canvas.height * 0.45, { steps: 8 })
  await page.mouse.up()
  await expect.poll(async () => near(await previewPixel(page, 0.5, 48 / 720), [255, 0, 255])).toBe(false)
  const column = await Promise.all(Array.from({ length: 25 }, (_, index) => previewPixel(page, 0.5, 0.4 + index * 0.01)))
  expect(column.some((pixel) => near(pixel, [255, 0, 255]))).toBe(true)
})

test("a speed ramp makes the export as long as the maths says, and the sound keeps its pitch", async ({ page }) => {
  test.setTimeout(180_000)
  await open(page)
  await importFile(page, await video(page, 8))
  await page.getByTestId("play").focus()
  await page.keyboard.press("Home")
  // S adds 2× over 3 s at the playhead (0–3 s) and selects it; make it 4× with a 2 s ramp.
  await page.keyboard.press("s")
  const editor = page.getByTestId("item-editor")
  await expect(editor).toBeVisible()
  await editor.getByRole("button", { name: "4×" }).click()
  const ramp = editor.getByLabel("Ramp")
  await ramp.focus()
  await page.keyboard.press("End")
  await expect(editor.getByText("2.00 s")).toBeVisible()

  // 0–2 s at 4× (0.5 s), a ramp 4×→1× over 2–4 s (2·ln 4 / 3 s), then 4–8 s at 1×. Without the ramp: 5.75 s.
  const expected = 0.5 + (2 * Math.log(4)) / 3 + 4
  await page.getByTestId("export").click()
  const dialog = page.getByRole("dialog", { name: "Export video" })
  await dialog.getByRole("button", { name: "720p" }).click()
  await dialog.getByRole("button", { name: "Export MP4" }).click()
  const result = dialog.getByTestId("export-result")
  await expect(result).toBeVisible({ timeout: 150_000 })
  expect(Math.abs(Number(await result.getAttribute("data-duration")) - expected)).toBeLessThan(0.04)
  const file = await downloadFrom(page, () => dialog.getByRole("button", { name: /^Download/ }).click())
  const info = await probe(page, file.bytes)
  expect(Math.abs(info.duration - expected)).toBeLessThan(0.08)
  // In the middle of the ramp the 440 Hz tone is still 440 Hz.
  const sound = await audioStats(page, file.bytes, 0.7, 1.3)
  expect(sound.rms).toBeGreaterThan(0.01)
  expect(Math.abs(sound.frequency - 440)).toBeLessThan(20)
})

test("a rebound shortcut works, refuses a key in use, never fires while typing, and is remembered", async ({ page }) => {
  test.setTimeout(120_000)
  await open(page)
  await importFile(page, await video(page, 3))
  await page.getByTestId("project-menu").click()
  await page.getByTestId("open-shortcuts").click()
  const dialog = page.getByRole("dialog", { name: "Keyboard shortcuts" })
  await expect(dialog).toBeVisible()
  const row = dialog.locator('[data-shortcut="addZoom"]')
  await expect(row.getByTestId("shortcut-key")).toHaveText("Z")

  await row.getByRole("button", { name: "Change: Add a zoom" }).click()
  await page.keyboard.press("c")
  await expect(row.getByTestId("shortcut-conflict")).toContainText("Add a cut")
  await page.keyboard.press("x")
  await expect(row.getByTestId("shortcut-key")).toHaveText("X")
  await dialog.getByRole("button", { name: "Done" }).click()
  await expect(dialog).toBeHidden()

  await page.getByTestId("play").focus()
  await page.keyboard.press("z")
  await expect(page.locator('[data-lane="zoom"]')).toHaveCount(0)
  await page.keyboard.press("x")
  await expect(page.locator('[data-lane="zoom"]')).toHaveCount(1)
  await expect(page.getByRole("button", { name: "Zoom", exact: true })).toHaveAttribute("title", /\(X\)/)
  await page.keyboard.press("Escape")

  // Typing in a field: no shortcut fires.
  await page.getByRole("button", { name: "Text", exact: true }).click()
  const field = page.getByTestId("item-editor").locator("textarea").first()
  await field.fill("")
  await field.pressSequentially("x marks the spot")
  await expect(page.locator('[data-lane="zoom"]')).toHaveCount(1)
  await page.keyboard.press("Escape")
  await expect(page.getByTestId("save-status")).toHaveAttribute("data-state", "saved")

  await page.reload()
  await expect(page.getByTestId("preview-canvas")).toHaveAttribute("data-ready", "true")
  expect(await page.evaluate(() => localStorage.getItem("hell-yeah-screen-recorder-shortcuts"))).toBe(JSON.stringify({ addZoom: { key: "x" } }))
  await page.keyboard.press("Shift+?")
  await expect(dialog).toBeVisible()
  await expect(dialog.locator('[data-shortcut="addZoom"]').getByTestId("shortcut-key")).toHaveText("X")
  await dialog.getByRole("button", { name: "Reset all to defaults" }).click()
  await expect(dialog.locator('[data-shortcut="addZoom"]').getByTestId("shortcut-key")).toHaveText("Z")
  expect(await page.evaluate(() => localStorage.getItem("hell-yeah-screen-recorder-shortcuts"))).toBeNull()
})

const modelCache = join(process.cwd(), "tests", ".cache", "huggingface")

/** Hugging Face requests answered from tests/.cache (fetched and saved there the first time); returns the paths asked for. */
async function serveModels(context: BrowserContext) {
  const asked: string[] = []
  await context.route(/^https:\/\/huggingface\.co\//, async (route) => {
    const url = new URL(route.request().url())
    const headers = route.request().headers()
    const range = headers["range"]?.match(/^bytes=(\d+)-(\d+)$/)
    if (!range) asked.push(url.pathname)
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
  return asked
}

test("captions are translated on this device after asking, edited, burned in and saved as SRT", async ({ page, context }) => {
  test.setTimeout(420_000)
  const asked = await serveModels(context)
  await open(page)
  await importFile(page, await video(page))
  await editProject(page, (project) => { project.transcript = transcript("My fellow Americans, ask not what your country can do for you.") })
  await page.getByRole("tab", { name: "Captions" }).click()
  await expect(page.getByTestId("translation-target")).toHaveValue("de")
  await expect(page.getByTestId("translation-model-status")).toContainText("MB to download the first time")

  // Nothing is fetched until the person agrees, and saying no downloads nothing.
  await page.getByTestId("translate").click()
  const consent = page.getByRole("dialog", { name: "Download the translation model?" })
  await expect(consent).toBeVisible()
  await expect(consent).toContainText("CC-BY-4.0")
  await expect(consent).toContainText("huggingface.co/Xenova/opus-mt-en-de")
  expect(asked).toEqual([])
  await consent.getByRole("button", { name: "Not now" }).click()
  await expect(page.getByText("Nothing was downloaded.")).toBeVisible()
  expect(asked).toEqual([])

  await page.getByTestId("translate").click()
  await consent.getByRole("button", { name: /^Download/ }).click()
  const cues = page.getByTestId("translated-cues")
  await expect(cues).toBeVisible({ timeout: 360_000 })
  const german = (await cues.locator("textarea").first().inputValue()).toLowerCase()
  expect(german).toMatch(/land|amerikaner/)
  // Only pinned files of the model were fetched.
  expect(asked.length).toBeGreaterThan(0)
  for (const path of asked) expect(path).toMatch(/^\/Xenova\/opus-mt-en-de\/resolve\/1ca130c44c4c5441ef16d48aae521a424ab644f7\//)
  await expect(page.getByTestId("translation-model-status")).toContainText("is in this browser")

  // Edit the phrase, burn it in, and save it.
  const field = cues.locator("textarea").first()
  await field.fill("Fragt nicht, was euer Land für euch tun kann.")
  await field.blur()
  await expect(page.getByRole("switch", { name: "Show German in the captions" })).toHaveAttribute("aria-checked", "true")
  const srt = await downloadFrom(page, () => page.getByRole("button", { name: "DE SRT" }).click())
  expect(srt.name).toBe("demo.de.srt")
  const text = new TextDecoder().decode(srt.bytes)
  expect(text).toContain("Fragt nicht, was euer Land für euch tun kann.")
  expect(text).toContain("00:00:00,500 --> 00:00:03,500")

  // Undo brings the machine translation back; redo the edit.
  await page.keyboard.press("Control+z")
  await expect(field).not.toHaveValue("Fragt nicht, was euer Land für euch tun kann.")
  await page.keyboard.press("Control+Shift+z")
  await expect(cues.locator("textarea").first()).toHaveValue("Fragt nicht, was euer Land für euch tun kann.")
})
