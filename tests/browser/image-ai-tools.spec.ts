import { readFile } from "node:fs/promises"
import { expect, test, type Page, type Route } from "@playwright/test"

import { backgroundModel, inpaintModel, served, upscaleModel } from "../features/image-tools/onnx-fixtures"

// The real models are 5–88 MB, so these tests serve tiny ONNX models with the same inputs and outputs in their
// place (tests/features/image-tools/onnx-fixtures.ts). Everything else is real: the download prompt, Cache
// Storage, the checksum check, onnxruntime-web's WebAssembly build in the worker, tiling and compositing.
// The real models were checked by hand; see features/image-tools/MODELS.md.

const errors = new WeakMap<Page, string[]>()
test.beforeEach(({ page }) => {
  const list: string[] = []
  errors.set(page, list)
  page.on("pageerror", (error) => list.push(error.message))
})
test.afterEach(async ({ page }) => expect(errors.get(page)).toEqual([]))

const MODELS = {
  "remove-background": served("background", backgroundModel()),
  upscale: served("upscale", upscaleModel()),
  inpaint: served("inpaint", inpaintModel()),
}
const SLOW_UPSCALE = served("upscale-slow", upscaleModel({ slow: 2048 }))

type Setup = { slowUpscale?: boolean; hold?: Promise<void> }

/** Points the AI tools at the tiny models (forcing WebAssembly, as on a machine without a GPU) and serves them. */
async function useTestModels(page: Page, { slowUpscale = false, hold }: Setup = {}) {
  const models = { ...MODELS, ...(slowUpscale ? { upscale: SLOW_UPSCALE } : {}) }
  const hook = { backend: "wasm", models: Object.fromEntries(Object.entries(models).map(([tool, { url, bytes, sha256 }]) => [tool, { url, bytes, sha256 }])) }
  await page.addInitScript((value) => { (globalThis as { __HELLYEAH_AI_TEST__?: unknown }).__HELLYEAH_AI_TEST__ = value }, hook)
  const requests: string[] = []
  await page.route("https://huggingface.co/hellyeah-test/**", async (route: Route) => {
    requests.push(route.request().url())
    const model = Object.values(models).find((item) => item.url === route.request().url())
    if (hold) await hold
    await route.fulfill({ status: 200, body: model!.body, headers: { "content-type": "application/octet-stream", "access-control-allow-origin": "*" } }).catch(() => undefined)
  })
  return requests
}

async function open(page: Page, path: string, label = "Choose images") {
  await page.goto(path)
  await page.waitForFunction((label) => {
    const input = document.querySelector(`input[aria-label="${label}"]`)
    return Boolean(input && Object.keys(input).some((key) => key.startsWith("__reactProps")))
  }, label)
}

/** A red disc on white (or grey) for background removal; a colourful pattern otherwise. */
async function canvasImage(page: Page, { width, height, kind, type = "image/png" }: { width: number; height: number; kind: "disc" | "pattern"; type?: string }) {
  const base64 = await page.evaluate(async ({ width, height, kind, type }) => {
    const canvas = new OffscreenCanvas(width, height)
    const context = canvas.getContext("2d")!
    if (kind === "disc") {
      context.fillStyle = "#ffffff"
      context.fillRect(0, 0, width, height)
      context.fillStyle = "rgb(220, 40, 60)"
      context.beginPath()
      context.arc(width / 2, height / 2, Math.min(width, height) / 4, 0, Math.PI * 2)
      context.fill()
    } else {
      for (let y = 0; y < height; y += 10) for (let x = 0; x < width; x += 10) {
        context.fillStyle = `rgb(${(x * 7) % 256}, ${(y * 5) % 256}, ${((x + y) * 3) % 256})`
        context.fillRect(x, y, 10, 10)
      }
    }
    const bytes = new Uint8Array(await (await canvas.convertToBlob({ type })).arrayBuffer())
    let binary = ""
    for (let offset = 0; offset < bytes.length; offset += 0x8000) binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000))
    return btoa(binary)
  }, { width, height, kind, type })
  return new Uint8Array(Buffer.from(base64, "base64"))
}

/** Decodes an image in the page: its size and the RGBA of a few pixels. */
async function pixels(page: Page, bytes: Uint8Array, points: [number, number][]) {
  return page.evaluate(async ({ base64, points }) => {
    const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))]))
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
    const context = canvas.getContext("2d")!
    context.drawImage(bitmap, 0, 0)
    return { width: bitmap.width, height: bitmap.height, at: points.map(([x, y]) => [...context.getImageData(x, y, 1, 1).data]) }
  }, { base64: Buffer.from(bytes).toString("base64"), points })
}

const file = (name: string, bytes: Uint8Array, mimeType = "image/png") => ({ name, mimeType, buffer: Buffer.from(bytes) })

async function download(page: Page, click: () => Promise<void>) {
  const [saved] = await Promise.all([page.waitForEvent("download"), click()])
  return { name: saved.suggestedFilename(), bytes: new Uint8Array(await readFile((await saved.path())!)) }
}

const modelCard = (page: Page) => page.getByRole("region", { name: "AI model" })

async function downloadModel(page: Page) {
  await modelCard(page).getByRole("button", { name: /^Download / }).click()
  await expect(modelCard(page)).toHaveAttribute("data-model-status", "ready")
}

test("remove background: prompt, download progress, a transparent cut-out at full size, and the worker ends with the page", async ({ page }) => {
  let release!: () => void
  const requests = await useTestModels(page, { hold: new Promise<void>((resolve) => { release = resolve }) })
  await open(page, "/tools/remove-background")

  // The one-time prompt says how much it downloads before anything is fetched.
  await expect(modelCard(page)).toHaveAttribute("data-model-status", "missing")
  await expect(page.getByTestId("model-prompt")).toContainText("Downloads 15 MB once")
  await expect(page.getByTestId("model-prompt")).toContainText("Your images never leave this device")
  expect(requests).toEqual([])

  const photo = await canvasImage(page, { width: 640, height: 480, kind: "disc" })
  await page.locator('input[aria-label="Choose images"]').setInputFiles([file("product.png", photo)])
  await expect(page.locator('li[data-image-name="product.png"]')).toContainText("640 × 480")
  const runButton = page.getByRole("button", { name: "Remove background from 1 image" })
  await expect(runButton).toBeDisabled()

  // Progress while the model is held back by the test server, then ready.
  await modelCard(page).getByRole("button", { name: "Download 15 MB" }).click()
  await expect(modelCard(page)).toHaveAttribute("data-model-status", "downloading")
  await expect(page.getByTestId("model-progress")).toHaveText("15 MB of 15 MB")
  await expect(page.getByRole("progressbar", { name: "Model download" })).toBeVisible()
  release()
  await expect(modelCard(page)).toHaveAttribute("data-model-status", "ready")
  await expect(page.getByTestId("model-backend")).toContainText("Will run on WebAssembly (CPU)")
  expect(requests).toEqual([MODELS["remove-background"].url])

  const workers: { closed: boolean }[] = []
  page.on("worker", (worker) => {
    const entry = { closed: false }
    workers.push(entry)
    worker.on("close", () => { entry.closed = true })
  })
  await runButton.click()
  await expect(page.locator('li[data-image-name="product.png"]')).toHaveAttribute("data-image-status", "done", { timeout: 40_000 })
  await expect(page.locator('li[data-image-name="product.png"]')).toContainText("Cut out at 640 × 480")
  await expect(page.getByTestId("model-backend")).toContainText("Running on WebAssembly (CPU)")
  await expect(page.getByTestId("compare-view")).toBeVisible()
  // Each side is clipped to its half, so the cut-out's transparency isn't filled by the original underneath.
  await expect(page.getByTestId("compare-view").getByAltText("Before")).toHaveCSS("clip-path", "inset(0px 0px 0px 50%)")

  const out = await download(page, () => page.getByRole("button", { name: "Download product-no-bg.png" }).click())
  expect(out.name).toBe("product-no-bg.png")
  const decoded = await pixels(page, out.bytes, [[5, 5], [320, 240], [600, 450]])
  expect([decoded.width, decoded.height]).toEqual([640, 480])
  expect(decoded.at[0][3]).toBe(0)
  expect(decoded.at[1]).toEqual([220, 40, 60, 255])
  expect(decoded.at[2][3]).toBe(0)

  // One worker ran the model and stays for the next batch; leaving the tool terminates it.
  expect(workers).toHaveLength(1)
  expect(workers[0].closed).toBe(false)
  await page.getByRole("navigation", { name: "Studios" }).getByRole("link", { name: "Image Studio" }).click()
  await expect(page).toHaveURL(/\/image$/)
  await expect.poll(() => workers[0].closed).toBe(true)
  await expect.poll(() => page.workers().length).toBe(0)

  // Back again: the images and results were kept, and the model is still on this device (no new request).
  await page.goBack()
  await expect(page.locator('li[data-image-name="product.png"]')).toHaveAttribute("data-image-status", "done")
  await expect(modelCard(page)).toHaveAttribute("data-model-status", "ready")
  expect(requests).toHaveLength(1)
})

test("remove background: a colour background flattens to JPG, and soft edges blend", async ({ page }) => {
  await useTestModels(page)
  await open(page, "/tools/remove-background")
  await downloadModel(page)
  // JPG can't be transparent, so it's only offered with a background.
  await expect(page.getByRole("button", { name: "JPG" })).toBeDisabled()
  await page.getByRole("button", { name: "White" }).click()
  await page.getByRole("button", { name: "JPG" }).click()
  await page.getByLabel("Soft edge").fill("6")
  const photo = await canvasImage(page, { width: 500, height: 500, kind: "disc" })
  await page.locator('input[aria-label="Choose images"]').setInputFiles([file("logo.png", photo)])
  await page.getByRole("button", { name: "Remove background from 1 image" }).click()
  await expect(page.locator('li[data-image-name="logo.png"]')).toHaveAttribute("data-image-status", "done", { timeout: 40_000 })
  const out = await download(page, () => page.getByRole("button", { name: "Download logo-no-bg.jpg" }).click())
  const across = Array.from({ length: 24 }, (_, index): [number, number] => [362 + index, 250])
  const decoded = await pixels(page, out.bytes, [[5, 5], [250, 250], ...across])
  expect(out.bytes[0]).toBe(0xff)
  expect(decoded.at[0].slice(0, 3).every((value) => value > 245)).toBe(true)
  expect(decoded.at[1][0]).toBeGreaterThan(200)
  expect(decoded.at[1][1]).toBeLessThan(60)
  // Across the disc's edge (x = 375) the soft mask fades from subject to white over several pixels.
  const greens = decoded.at.slice(2).map((pixel) => pixel[1])
  expect(greens.filter((green) => green > 70 && green < 230).length).toBeGreaterThanOrEqual(4)
})

test("model download can be cancelled, and nothing half-downloaded is kept", async ({ page }) => {
  const requests = await useTestModels(page, { hold: new Promise<void>(() => {}) })
  await open(page, "/tools/upscale-image")
  await expect(page.getByTestId("model-prompt")).toContainText(/Downloads [\d.]+ MB once/)
  await modelCard(page).getByRole("button", { name: /^Download / }).click()
  await expect(modelCard(page)).toHaveAttribute("data-model-status", "downloading")
  await expect.poll(() => requests.length).toBe(1)
  await page.getByRole("button", { name: "Cancel download" }).click()
  await expect(modelCard(page)).toHaveAttribute("data-model-status", "missing")
  await expect(modelCard(page)).toContainText("Download cancelled. Nothing half-downloaded was saved.")
  const kept = await page.evaluate(async (url) => Boolean(await (await caches.open("hellyeah-ai-v1")).match(url)), MODELS.upscale.url)
  expect(kept).toBe(false)
})

test("upscale: 4× and 2× over several tiles match the image exactly, with sizes shown before and after", async ({ page }) => {
  await useTestModels(page)
  await open(page, "/tools/upscale-image")
  await downloadModel(page)
  // 400 × 300 is 3 × 2 tiles of the WebAssembly tile size, so seams and tile placement are checked too.
  const photo = await canvasImage(page, { width: 400, height: 300, kind: "pattern" })
  await page.locator('input[aria-label="Choose images"]').setInputFiles([file("pattern.png", photo)])
  const row = page.locator('li[data-image-name="pattern.png"]')
  await expect(row).toContainText("400 × 300 → 1600 × 1200")
  await page.getByRole("button", { name: "Upscale 1 image" }).click()
  await expect(row).toHaveAttribute("data-image-status", "done", { timeout: 40_000 })
  await expect(row).toContainText("400 × 300 → 1600 × 1200")
  const points: [number, number][] = [[0, 0], [167, 167], [168, 168], [399, 299], [235, 170]]
  const source = await pixels(page, photo, points)
  const four = await pixels(page, (await download(page, () => page.getByRole("button", { name: "Download pattern-upscaled.png" }).click())).bytes, points.map(([x, y]) => [x * 4 + 1, y * 4 + 2]))
  expect([four.width, four.height]).toEqual([1600, 1200])
  expect(four.at).toEqual(source.at)

  await page.getByRole("button", { name: "2×" }).click()
  await expect(row).toContainText("400 × 300 → 800 × 600")
  await page.getByRole("button", { name: "Upscale 1 image" }).click()
  await expect(row).toHaveAttribute("data-image-status", "done", { timeout: 40_000 })
  const two = await pixels(page, (await download(page, () => page.getByRole("button", { name: "Download pattern-upscaled.png" }).click())).bytes, points.map(([x, y]) => [x * 2, y * 2 + 1]))
  expect([two.width, two.height]).toEqual([800, 600])
  expect(two.at).toEqual(source.at)

  // Too large for 4× is said up front, with the limit.
  await page.getByRole("button", { name: "4×" }).click()
  const huge = await canvasImage(page, { width: 2400, height: 100, kind: "pattern" })
  await page.locator('input[aria-label="Choose images"]').setInputFiles([file("wide.png", huge)])
  await expect(page.locator('li[data-image-name="wide.png"]')).toContainText("Too large for 4×")
})

test("upscale: cancel stops the model mid-image and terminates its worker; running again works", async ({ page }) => {
  await useTestModels(page, { slowUpscale: true })
  await open(page, "/tools/upscale-image")
  await downloadModel(page)
  const photo = await canvasImage(page, { width: 700, height: 700, kind: "pattern" })
  await page.locator('input[aria-label="Choose images"]').setInputFiles([file("big.png", photo)])
  await page.getByRole("button", { name: "2×" }).click()
  await page.getByRole("button", { name: "Upscale 1 image" }).click()
  const progress = page.getByRole("progressbar", { name: "Upscaling big.png" })
  await expect.poll(async () => Number(await progress.getAttribute("aria-valuenow")), { timeout: 30_000 }).toBeGreaterThan(10)
  expect(page.workers()).toHaveLength(1)
  await page.getByRole("button", { name: "Cancel" }).click()
  await expect(page.getByRole("status").filter({ hasText: "Stopped." })).toBeVisible()
  await expect(page.locator('li[data-image-name="big.png"]')).toHaveAttribute("data-image-status", "ready")
  await expect.poll(() => page.workers().length).toBe(0)
  await page.getByRole("button", { name: "Upscale 1 image" }).click()
  await expect(page.locator('li[data-image-name="big.png"]')).toHaveAttribute("data-image-status", "done", { timeout: 60_000 })
  await expect(page.locator('li[data-image-name="big.png"]')).toContainText("700 × 700 → 1400 × 1400")
})

/** Drags the brush across the editor, in fractions of its width and height. */
async function paint(page: Page, from: [number, number], to: [number, number]) {
  const box = (await page.getByTestId("mask-canvas").boundingBox())!
  await page.mouse.move(box.x + box.width * from[0], box.y + box.height * from[1])
  await page.mouse.down()
  for (let step = 1; step <= 8; step++) {
    await page.mouse.move(box.x + box.width * (from[0] + ((to[0] - from[0]) * step) / 8), box.y + box.height * (from[1] + ((to[1] - from[1]) * step) / 8))
  }
  await page.mouse.up()
}

test("remove objects: paint, undo and redo, remove, repeat on the result, download, and the worker ends with the page", async ({ page }) => {
  await useTestModels(page)
  await open(page, "/tools/remove-object", "Choose image")
  await downloadModel(page)
  const photo = await canvasImage(page, { width: 600, height: 400, kind: "pattern" })
  await page.locator('input[aria-label="Choose image"]').setInputFiles([file("street.png", photo)])
  await expect(page.getByTestId("remove-object-status")).toContainText("street.png · 600 × 400")
  const remove = page.getByRole("button", { name: "Remove painted area" })
  await expect(remove).toBeDisabled()

  await paint(page, [0.45, 0.5], [0.55, 0.5])
  await expect(page.getByTestId("mask-canvas")).toHaveAccessibleName("Mask: 1 stroke painted")
  await page.getByRole("button", { name: "Undo", exact: true }).click()
  await expect(page.getByTestId("mask-canvas")).toHaveAccessibleName("Mask: 0 strokes painted")
  await page.getByRole("button", { name: "Redo", exact: true }).click()
  await expect(page.getByTestId("mask-canvas")).toHaveAccessibleName("Mask: 1 stroke painted")
  // Keyboard: Ctrl+Z and Ctrl+Shift+Z on the focused editor.
  await page.getByTestId("mask-canvas").focus()
  await page.keyboard.press("Control+z")
  await expect(page.getByTestId("mask-canvas")).toHaveAccessibleName("Mask: 0 strokes painted")
  await page.keyboard.press("Control+Shift+z")
  await expect(page.getByTestId("mask-canvas")).toHaveAccessibleName("Mask: 1 stroke painted")

  await remove.click()
  await expect(page.getByTestId("remove-object-status")).toContainText("1 removal", { timeout: 40_000 })
  await expect(page.getByTestId("mask-canvas")).toHaveAccessibleName("Mask: 0 strokes painted")
  await expect(page.getByTestId("model-backend")).toContainText("Running on WebAssembly (CPU)")
  const first = await download(page, () => page.getByRole("button", { name: "Download image" }).click())
  expect(first.name).toBe("street-edited.png")
  const points: [number, number][] = [[300, 200], [10, 10], [590, 390], [300, 20]]
  const original = await pixels(page, photo, points)
  const once = await pixels(page, first.bytes, points)
  expect([once.width, once.height]).toEqual([600, 400])
  expect(once.at[0]).toEqual([128, 128, 128, 255])
  expect(once.at.slice(1)).toEqual(original.at.slice(1))

  // Again on the result, elsewhere; the first fill stays.
  await paint(page, [0.1, 0.9], [0.2, 0.9])
  await remove.click()
  await expect(page.getByTestId("remove-object-status")).toContainText("2 removals", { timeout: 40_000 })
  const twice = await pixels(page, (await download(page, () => page.getByRole("button", { name: "Download image" }).click())).bytes, [[300, 200], [90, 360], [590, 390]])
  expect(twice.at[0]).toEqual([128, 128, 128, 255])
  expect(twice.at[1]).toEqual([128, 128, 128, 255])
  expect(twice.at[2]).toEqual(original.at[2])

  await page.getByRole("button", { name: "Undo removal" }).click()
  await expect(page.getByTestId("remove-object-status")).toContainText("1 removal")
  await page.getByRole("button", { name: "Redo removal" }).click()
  await expect(page.getByTestId("remove-object-status")).toContainText("2 removals")

  expect(page.workers()).toHaveLength(1)
  await page.goto("/image")
  await expect.poll(() => page.workers().length).toBe(0)
})

test("after the first download an AI tool works with no network: runtime and model come from Cache Storage", async ({ page, context }) => {
  test.setTimeout(120_000)
  await useTestModels(page)
  await page.goto("/dashboard")
  await page.getByRole("button", { name: "Workspace settings" }).click()
  await page.getByRole("switch", { name: "Offline use" }).click()
  await expect(page.locator("[data-offline-state]")).toHaveAttribute("data-offline-state", "ready", { timeout: 60_000 })
  await page.keyboard.press("Escape")
  await open(page, "/tools/remove-background")
  await downloadModel(page)

  await context.setOffline(true)
  await open(page, "/tools/remove-background")
  await expect(modelCard(page)).toHaveAttribute("data-model-status", "ready")
  const photo = await canvasImage(page, { width: 300, height: 200, kind: "disc" })
  await page.locator('input[aria-label="Choose images"]').setInputFiles([file("offline.png", photo)])
  await page.getByRole("button", { name: "Remove background from 1 image" }).click()
  await expect(page.locator('li[data-image-name="offline.png"]')).toHaveAttribute("data-image-status", "done", { timeout: 40_000 })
  await context.setOffline(false)
})

test("each AI tool has its own page in the Image Studio and nothing about them is planned", async ({ page }) => {
  await page.goto("/image")
  for (const [name, path] of [["Remove Background", "/tools/remove-background"], ["Upscale Image", "/tools/upscale-image"], ["Remove Objects", "/tools/remove-object"]]) {
    await expect(page.getByRole("main").getByRole("link", { name: new RegExp(name) })).toHaveAttribute("href", path)
  }
})
