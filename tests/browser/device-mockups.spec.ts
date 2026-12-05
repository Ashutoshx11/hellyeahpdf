import { readFile } from "node:fs/promises"
import JSZip from "jszip"
import { expect, test, type Download, type Page } from "./support/test"

// Device Mockups: screenshots are drawn in the page with a canvas, framed for real, and the exported files are
// decoded back in the page to check their size and that they hold a real picture.

const errors = new WeakMap<Page, string[]>()
test.beforeEach(({ page }) => {
  const list: string[] = []
  errors.set(page, list)
  page.on("pageerror", (error) => list.push(error.message))
})
test.afterEach(async ({ page }) => expect(errors.get(page)).toEqual([]))

/** A made-up app screen: a top bar, a sidebar, cards and a chart, in a colour of its own. */
async function appScreenshot(page: Page, width: number, height: number, accent: string) {
  const base64 = await page.evaluate(async ({ width, height, accent }) => {
    const canvas = new OffscreenCanvas(width, height)
    const ctx = canvas.getContext("2d")!
    ctx.fillStyle = "#f7f8fa"
    ctx.fillRect(0, 0, width, height)
    const unit = width / 100
    ctx.fillStyle = "#ffffff"
    ctx.fillRect(0, 0, width, unit * 5)
    ctx.fillStyle = accent
    ctx.fillRect(unit * 2, unit * 1.5, unit * 2, unit * 2)
    const side = width > height ? unit * 16 : 0
    if (side) {
      ctx.fillStyle = "#eef0f4"
      ctx.fillRect(0, unit * 5, side, height)
      for (let row = 0; row < 7; row++) { ctx.fillStyle = row === 1 ? accent : "#c9ced8"; ctx.fillRect(unit * 2, unit * (9 + row * 4), unit * 10, unit * 1.2) }
    }
    const cols = width > height ? 3 : 1
    const cardWidth = (width - side - unit * 4 - unit * 2 * (cols - 1)) / cols
    for (let index = 0; index < cols * 2; index++) {
      const x = side + unit * 2 + (index % cols) * (cardWidth + unit * 2)
      const y = unit * 8 + Math.floor(index / cols) * unit * 22
      ctx.fillStyle = "#ffffff"
      ctx.beginPath(); ctx.roundRect(x, y, cardWidth, unit * 19, unit); ctx.fill()
      ctx.fillStyle = "#1f2937"; ctx.fillRect(x + unit * 1.5, y + unit * 2, cardWidth * 0.4, unit * 1.2)
      ctx.strokeStyle = accent; ctx.lineWidth = unit * 0.4; ctx.beginPath()
      for (let step = 0; step <= 12; step++) {
        const px = x + unit * 1.5 + ((cardWidth - unit * 3) * step) / 12
        const py = y + unit * 15 - Math.abs(Math.sin(step * 0.7 + index)) * unit * 8
        if (step) ctx.lineTo(px, py); else ctx.moveTo(px, py)
      }
      ctx.stroke()
    }
    const blob = await canvas.convertToBlob({ type: "image/png" })
    const bytes = new Uint8Array(await blob.arrayBuffer())
    let binary = ""
    for (let index = 0; index < bytes.length; index += 0x8000) binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000))
    return btoa(binary)
  }, { width, height, accent })
  return Buffer.from(base64, "base64")
}

/** Decodes an image in the page: its size, how many colours a small copy has, and the alpha at a corner and the middle. */
async function inspect(page: Page, bytes: Buffer, type: string) {
  return page.evaluate(async ({ base64, type }) => {
    const binary = atob(base64)
    const data = Uint8Array.from(binary, (char) => char.charCodeAt(0))
    const bitmap = await createImageBitmap(new Blob([data], { type }))
    const small = new OffscreenCanvas(160, Math.round((160 * bitmap.height) / bitmap.width))
    const ctx = small.getContext("2d")!
    ctx.drawImage(bitmap, 0, 0, small.width, small.height)
    const pixels = ctx.getImageData(0, 0, small.width, small.height).data
    const colours = new Set<number>()
    let luminance = 0
    let squares = 0
    for (let index = 0; index < pixels.length; index += 4) {
      colours.add((pixels[index] >> 3) << 10 | (pixels[index + 1] >> 3) << 5 | (pixels[index + 2] >> 3))
      const l = (pixels[index] + pixels[index + 1] + pixels[index + 2]) / 3
      luminance += l
      squares += l * l
    }
    const count = pixels.length / 4
    const mean = luminance / count
    const at = (x: number, y: number) => pixels[(Math.round(y) * small.width + Math.round(x)) * 4 + 3]
    return { width: bitmap.width, height: bitmap.height, colours: colours.size, spread: Math.sqrt(squares / count - mean * mean), cornerAlpha: at(1, 1), middleAlpha: at(small.width / 2, small.height / 2) }
  }, { base64: bytes.toString("base64"), type })
}

/** Opens the Export button's options (format, scale, batch export). */
async function exportOptions(page: Page) {
  const button = page.getByRole("button", { name: "Export options" })
  if (await button.getAttribute("aria-expanded") !== "true") await button.click()
  return page.getByRole("dialog", { name: "Export options" })
}

async function save(page: Page, click: () => Promise<void>) {
  const [download] = await Promise.all([page.waitForEvent("download"), click()]) as [Download, void]
  return { name: download.suggestedFilename(), bytes: await readFile((await download.path())!) }
}

test("two screenshots in laptop frames on a gradient export as a 2x PNG with a real picture", async ({ page }) => {
  await page.goto("/tools/device-mockups")
  await expect(page.getByRole("heading", { name: "Device Mockups", level: 1 })).toBeVisible()
  const first = await appScreenshot(page, 1440, 900, "#6d5dfc")
  const second = await appScreenshot(page, 1440, 900, "#0f9d7a")
  await page.locator('input[aria-label="Choose screenshots"]').setInputFiles([
    { name: "dashboard.png", mimeType: "image/png", buffer: first },
    { name: "reports.png", mimeType: "image/png", buffer: second },
  ])
  await expect(page.locator("[data-shot]")).toHaveCount(2)

  // The left panel's mode switch picks the device family; its models are preset tiles.
  await page.getByRole("radio", { name: "Desktop", exact: true }).click()
  await page.getByRole("radio", { name: "Laptop", exact: true }).click()
  await expect(page.getByRole("radio", { name: "Laptop", exact: true })).toHaveAttribute("aria-checked", "true")
  await page.getByRole("radio", { name: "Gradient", exact: true }).click()
  await page.getByRole("radio", { name: "Lagoon" }).click()
  await page.getByRole("tab", { name: "Layout" }).click()
  await page.getByRole("radio", { name: "Turn left" }).click()
  const options = await exportOptions(page)
  await options.getByRole("button", { name: "PNG", exact: true }).click()
  await options.getByRole("button", { name: "2x", exact: true }).click()
  await expect(page.getByTestId("mockup-size")).toHaveText("3200 × 1800 px")
  await expect(page.getByTestId("mockup-preview")).toBeVisible()

  const file = await save(page, () => page.getByRole("button", { name: "Export PNG", exact: true }).click())
  expect(file.name).toBe("mockup-3200x1800.png")
  // PNG header: the signature, then IHDR's width and height.
  expect(file.bytes.subarray(1, 4).toString()).toBe("PNG")
  expect([file.bytes.readUInt32BE(16), file.bytes.readUInt32BE(20)]).toEqual([3200, 1800])
  const picture = await inspect(page, file.bytes, "image/png")
  expect(picture).toMatchObject({ width: 3200, height: 1800, cornerAlpha: 255, middleAlpha: 255 })
  expect(picture.colours).toBeGreaterThan(150)
  expect(picture.spread).toBeGreaterThan(20)

  // Batch export: each screenshot in its own mockup, with the same settings, in one ZIP.
  const batch = await save(page, async () => (await exportOptions(page)).getByRole("button", { name: "Export each separately (ZIP)" }).click())
  expect(batch.name).toBe("mockups-3200x1800.zip")
  const zip = await JSZip.loadAsync(batch.bytes)
  expect(Object.keys(zip.files).sort()).toEqual(["dashboard-mockup.png", "reports-mockup.png"])
  for (const name of Object.keys(zip.files)) {
    const bytes = Buffer.from(await zip.files[name].async("uint8array"))
    expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual([3200, 1800])
    expect((await inspect(page, bytes, "image/png")).colours).toBeGreaterThan(100)
  }

  // Settings are remembered after a reload, like the other tools.
  await page.reload()
  await expect(page.getByRole("radio", { name: "Laptop", exact: true })).toHaveAttribute("aria-checked", "true")
  await expect(page.getByTestId("mockup-size")).toHaveText("3200 × 1800 px")
  await expect(page.locator("[data-shot]")).toHaveCount(2)
})

test("a pasted screenshot in a dark browser window, on a transparent background, copies and saves at 1x", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"])
  await page.goto("/tools/device-mockups")
  const shot = await appScreenshot(page, 1280, 800, "#e0457b")
  await page.evaluate(async (base64) => {
    const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))
    const data = new DataTransfer()
    data.items.add(new File([bytes], "pasted.png", { type: "image/png" }))
    window.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }))
  }, shot.toString("base64"))
  await expect(page.locator("[data-shot]")).toHaveCount(1)

  await page.getByRole("radio", { name: "Dark", exact: true }).click()
  await page.getByLabel("Address bar text for pasted.png").fill("https://app.example.dev/insights")
  await expect(page.getByLabel("Address bar text for pasted.png")).toHaveValue("app.example.dev/insights")
  // "None" (see-through) is the first colour.
  await page.getByRole("radio", { name: "Colour", exact: true }).click()
  await page.getByRole("radio", { name: "None", exact: true }).click()
  await page.getByRole("button", { name: /^Canvas size/ }).click()
  await page.getByRole("radio", { name: "4:3", exact: true }).click()
  await (await exportOptions(page)).getByRole("button", { name: "1x", exact: true }).click()
  await expect(page.getByTestId("mockup-size")).toHaveText("1600 × 1200 px")

  await page.getByRole("button", { name: "Copy to clipboard" }).click()
  await expect(page.getByRole("button", { name: "Copied as PNG" })).toBeVisible()
  const copied = await page.evaluate(async () => {
    const [item] = await navigator.clipboard.read()
    const blob = await item.getType("image/png")
    const bitmap = await createImageBitmap(blob)
    return { width: bitmap.width, height: bitmap.height }
  })
  expect(copied).toEqual({ width: 1600, height: 1200 })

  await (await exportOptions(page)).getByRole("button", { name: "WebP", exact: true }).click()
  const file = await save(page, () => page.getByRole("button", { name: "Export WebP", exact: true }).click())
  expect(file.name).toBe("mockup-1600x1200.webp")
  const picture = await inspect(page, file.bytes, "image/webp")
  expect(picture).toMatchObject({ width: 1600, height: 1200, cornerAlpha: 0, middleAlpha: 255 })
  expect(picture.colours).toBeGreaterThan(20)
})

test("a chosen screenshot starts on a wallpaper, and the export matches the preview", async ({ page }) => {
  await page.goto("/tools/device-mockups")
  await expect(page.getByRole("radio", { name: "Wallpaper", exact: true })).toHaveAttribute("aria-checked", "true")
  const shot = await appScreenshot(page, 1440, 900, "#6d5dfc")
  await page.locator('input[aria-label="Choose screenshots"]').setInputFiles({ name: "app.png", mimeType: "image/png", buffer: shot })
  await expect(page.locator("[data-shot]")).toHaveCount(1)
  await (await exportOptions(page)).getByRole("button", { name: "1x", exact: true }).click()
  await page.keyboard.press("Escape")
  await expect(page.getByTestId("mockup-size")).toHaveText("1600 × 900 px")

  /** A 64 × 36 copy of a picture, as RGB values. */
  const small = (source: string) => `(async () => {
    const bitmap = await createImageBitmap(${source})
    const canvas = new OffscreenCanvas(64, 36)
    const ctx = canvas.getContext("2d")
    ctx.drawImage(bitmap, 0, 0, 64, 36)
    return Array.from(ctx.getImageData(0, 0, 64, 36).data).filter((_, index) => index % 4 !== 3)
  })()`
  // The preview draws its placeholder colour until the wallpaper's picture has loaded; wait until it settles.
  const preview = async () => (await page.evaluate(small('document.querySelector("[data-testid=mockup-preview]")'))) as number[]
  let shown = await preview()
  await expect.poll(async () => { const next = await preview(); const same = next.every((value, index) => Math.abs(value - shown[index]) < 2); shown = next; return same }, { intervals: [300] }).toBe(true)

  const file = await save(page, () => page.getByRole("button", { name: "Export PNG", exact: true }).click())
  expect(file.name).toBe("mockup-1600x900.png")
  const exported = await page.evaluate(small(`new Blob([Uint8Array.from(atob("${file.bytes.toString("base64")}"), (c) => c.charCodeAt(0))], { type: "image/png" })`)) as number[]
  const difference = exported.reduce((sum, value, index) => sum + Math.abs(value - shown[index]), 0) / exported.length
  expect(difference).toBeLessThan(6)
  // And it is a wallpaper, not a flat placeholder: plenty of colours along the edges.
  expect(new Set(exported.slice(0, 64 * 3).map((value) => value >> 4)).size).toBeGreaterThan(4)
})

test("a file that only looks like an image is turned away, not kept as a broken screenshot", async ({ page }) => {
  await page.goto("/tools/device-mockups")
  const input = page.locator('input[aria-label="Choose screenshots"]')
  const fake = { name: "fake.png", mimeType: "image/png", buffer: Buffer.from("This is a text file, renamed.") }
  await input.setInputFiles([fake, { name: "app.png", mimeType: "image/png", buffer: await appScreenshot(page, 1440, 900, "#6d5dfc") }])
  // The real screenshot is added; the fake one takes no slot.
  await expect(page.getByTestId("device-mockups").getByRole("alert")).toHaveText("This browser can’t open “fake.png”, so it wasn’t added. Try a PNG, JPG or WebP.")
  await expect(page.locator("[data-shot]")).toHaveCount(1)
  await expect(page.getByRole("button", { name: "Add screenshots" })).toBeEnabled()

  await input.setInputFiles(fake)
  await expect(page.getByTestId("device-mockups").getByRole("alert")).toContainText("“fake.png”")
  await expect(page.locator("[data-shot]")).toHaveCount(1)
  // Nothing broken comes back after a reload either.
  await page.reload()
  await expect(page.locator("[data-shot]")).toHaveCount(1)
  await expect(page.getByTestId("device-mockups").getByRole("alert")).toHaveCount(0)
})
