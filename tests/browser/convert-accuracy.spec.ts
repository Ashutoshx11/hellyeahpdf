import { readFile } from "node:fs/promises"
import { dirname } from "node:path"
import { crc32, inflateSync } from "node:zlib"
import { expect, test, type Page } from "./support/test"
import JSZip from "jszip"
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs"
import { PDFDocument, PDFName, PDFNumber, PDFRawStream, StandardFonts, degrees, rgb } from "pdf-lib"

const errors = new WeakMap<Page, string[]>()
test.beforeEach(({ page }) => {
  const list: string[] = []
  errors.set(page, list)
  page.on("pageerror", (error) => list.push(error.message))
})
test.afterEach(async ({ page }) => expect(errors.get(page)).toEqual([]))

async function download(page: Page, action: () => Promise<void>) {
  const pending = page.waitForEvent("download", { timeout: 120_000 })
  await action()
  const file = await pending
  return { name: file.suggestedFilename(), bytes: await readFile((await file.path())!) }
}

const left = ["The left column opens the story and", "keeps on going for a few more lines", "until it reaches the very bottom."]
const right = ["Then the right column carries on with", "its own paragraph of plain words that", "end the article on this first page."]

/** Page 1: a title, two columns, a table and a footer. Page 2: shown landscape through /Rotate 90. */
async function layoutPdf() {
  const pdf = await PDFDocument.create()
  const font = await pdf.embedFont(StandardFonts.Helvetica)
  const page = pdf.addPage([595, 842])
  const title = "Two Column Newsletter"
  page.drawText(title, { x: (595 - font.widthOfTextAtSize(title, 22)) / 2, y: 790, size: 22, font })
  left.forEach((line, index) => page.drawText(line, { x: 50, y: 740 - index * 14, size: 10, font }))
  right.forEach((line, index) => page.drawText(line, { x: 320, y: 740 - index * 14, size: 10, font }))
  for (const [row, cells] of [["Item", "Qty", "Price"], ["Pens", "10", "50.00"], ["Paper", "2", "250.00"]].entries()) {
    cells.forEach((cell, column) => page.drawText(cell, { x: 50 + column * 160, y: 600 - row * 16, size: 10, font }))
  }
  page.drawText("Footer text that runs across the whole width of the page.", { x: 50, y: 60, size: 10, font })
  const rotated = pdf.addPage([595, 842])
  rotated.setRotation(degrees(90))
  // Drawn turned a quarter, so it reads upright once the page is shown rotated.
  ;["Landscape page first line of text", "and its second line below it."].forEach((line, index) => rotated.drawText(line, { x: 80 + index * 14, y: 60, size: 10, font, rotate: degrees(90) }))
  return { name: "newsletter.pdf", mimeType: "application/pdf", buffer: Buffer.from(await pdf.save()) }
}

test("PDF to Text reads columns in order, keeps table cells apart and reads rotated pages", async ({ page }) => {
  await page.goto("/tools/pdf-to-text")
  await page.getByLabel("Choose a PDF to convert").setInputFiles(await layoutPdf())
  await expect(page.getByText("2 pages", { exact: true })).toBeVisible()
  const output = await download(page, () => page.getByRole("button", { name: "Save as text" }).click())
  const [first, second] = output.bytes.toString("utf8").split("\f")
  const paragraphs = first.split("\n\n").map((text) => text.trim()).filter(Boolean)
  expect(paragraphs).toEqual([
    "Two Column Newsletter",
    left.join(" "),
    right.join(" "),
    "Item\tQty\tPrice\nPens\t10\t50.00\nPaper\t2\t250.00",
    "Footer text that runs across the whole width of the page.",
  ])
  expect(second.trim()).toBe("Landscape page first line of text and its second line below it.")
})

test("PDF to Word writes the columns in order and the table as a real Word table", async ({ page }) => {
  await page.goto("/tools/pdf-to-word")
  await page.getByLabel("Choose a PDF to convert").setInputFiles(await layoutPdf())
  await expect(page.getByText("2 pages", { exact: true })).toBeVisible()
  const output = await download(page, () => page.getByRole("button", { name: "Convert to Word" }).click())
  const xml = await (await JSZip.loadAsync(output.bytes)).file("word/document.xml")!.async("string")
  const at = (text: string) => xml.indexOf(text)
  expect(at("Heading1")).toBeLessThan(at("Two Column Newsletter"))
  expect(at(left[2].split(" ")[0])).toBeGreaterThan(0)
  expect(at("until it reaches the very bottom.")).toBeLessThan(at("Then the right column carries on"))
  expect(xml.split("<w:tbl>").length - 1).toBe(1)
  expect(xml.split("<w:tc>").length - 1).toBe(9)
  expect(at("<w:tbl>")).toBeLessThan(at(">Pens<"))
  expect(at("Landscape page first line")).toBeGreaterThan(at("<w:pageBreakBefore/>"))
})

/** A PNG made in the page, with a pHYs chunk saying it was scanned at `dpi`. */
async function scannedPng(page: Page, width: number, height: number, dpi: number) {
  const dataUrl = await page.evaluate(({ width, height }) => {
    const canvas = document.createElement("canvas")
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext("2d")!
    context.fillStyle = "#fff"
    context.fillRect(0, 0, width, height)
    context.fillStyle = "#000"
    context.fillRect(width * 0.1, height * 0.1, width * 0.5, 20)
    return canvas.toDataURL("image/png")
  }, { width, height })
  const png = Buffer.from(dataUrl.split(",")[1], "base64")
  const data = Buffer.alloc(9)
  data.writeUInt32BE(Math.round(dpi / 0.0254), 0)
  data.writeUInt32BE(Math.round(dpi / 0.0254), 4)
  data[8] = 1
  const body = Buffer.concat([Buffer.from("pHYs"), data])
  const chunk = Buffer.concat([Buffer.from([0, 0, 0, 9]), body, Buffer.alloc(4)])
  chunk.writeUInt32BE(crc32(body), 17)
  // Right after IHDR (8-byte signature + 25-byte IHDR chunk).
  return Buffer.concat([png.subarray(0, 33), chunk, png.subarray(33)])
}

test("Images to PDF gives a 300 DPI scan its real paper size", async ({ page }) => {
  await page.goto("/tools/images-to-pdf")
  // 1275 × 1650 px at 300 DPI is half a US Letter sheet: 4.25 × 5.5 in = 306 × 396 pt.
  const scan = await scannedPng(page, 1275, 1650, 300)
  await page.locator('main input[type="file"]').setInputFiles({ name: "scan.png", mimeType: "image/png", buffer: scan })
  await page.getByRole("button", { name: "Fit image", exact: true }).click()
  await page.getByRole("button", { name: "None", exact: true }).click()
  const output = await download(page, () => page.getByRole("button", { name: "Create PDF" }).click())
  const document = await PDFDocument.load(output.bytes)
  const size = document.getPage(0).getSize()
  expect([Math.round(size.width), Math.round(size.height)]).toEqual([306, 396])
})

/** The DPI a PNG records in its pHYs chunk. */
function pngDpi(bytes: Uint8Array) {
  const buffer = Buffer.from(bytes)
  const at = buffer.indexOf("pHYs")
  return at < 0 ? null : Math.round(buffer.readUInt32BE(at + 4) * 0.0254)
}

test("PDF to Images renders at the chosen DPI and records it in each file", async ({ page }) => {
  const pdf = await PDFDocument.create()
  pdf.addPage([612, 792]).drawRectangle({ x: 0, y: 0, width: 100, height: 100, color: rgb(0, 0, 1) })
  // A landscape page through /Rotate keeps its shown orientation.
  pdf.addPage([612, 792]).setRotation(degrees(90))
  await page.goto("/tools/pdf-to-images")
  await page.locator('main input[type="file"]').setInputFiles({ name: "letter.pdf", mimeType: "application/pdf", buffer: Buffer.from(await pdf.save()) })
  await expect(page.getByText("2 pages", { exact: true })).toBeVisible()
  await page.getByRole("button", { name: "150 DPI" }).click()
  const output = await download(page, () => page.getByRole("button", { name: "Convert & download" }).click())
  const zip = await JSZip.loadAsync(output.bytes)
  const files = await Promise.all(Object.values(zip.files).map((file) => file.async("uint8array")))
  const sizes = files.map((bytes) => [Buffer.from(bytes).readUInt32BE(16), Buffer.from(bytes).readUInt32BE(20)])
  expect(sizes).toEqual([[1275, 1650], [1650, 1275]])
  expect(files.map(pngDpi)).toEqual([150, 150])
})

test("Scan Document finds the sheet in a photo and flattens it", async ({ page }) => {
  await page.goto("/tools/scan-document")
  // A light sheet photographed at an angle on a dark desk: 1200 × 1100 px, sheet edges 782 × 844 px.
  const photo = await page.evaluate(() => {
    const canvas = document.createElement("canvas")
    canvas.width = 1200
    canvas.height = 1100
    const context = canvas.getContext("2d")!
    context.fillStyle = "#3a3a3c"
    context.fillRect(0, 0, 1200, 1100)
    context.fillStyle = "#ececec"
    context.beginPath()
    context.moveTo(300, 140); context.lineTo(900, 180); context.lineTo(980, 1020); context.lineTo(200, 960)
    context.closePath()
    context.fill()
    context.fillStyle = "#222"
    context.font = "28px sans-serif"
    for (let line = 0; line < 8; line += 1) context.fillText("A line of printed words on the page", 330, 260 + line * 70)
    return canvas.toDataURL("image/png")
  })
  await page.locator('input[type="file"][multiple]').setInputFiles({ name: "photo.png", mimeType: "image/png", buffer: Buffer.from(photo.split(",")[1], "base64") })
  await expect(page.getByText("1 page ready")).toBeVisible()
  await expect(page.getByRole("button", { name: "Auto crop & straighten" })).toHaveAttribute("aria-pressed", "true")
  const output = await download(page, () => page.getByRole("button", { name: "Download PDF" }).click())
  const document = await PDFDocument.load(output.bytes)
  const images = document.context.enumerateIndirectObjects().flatMap(([, object]) => object instanceof PDFRawStream && object.dict.get(PDFName.of("Subtype")) === PDFName.of("Image") ? [object] : [])
  expect(images).toHaveLength(1)
  const width = (images[0].dict.get(PDFName.of("Width")) as PDFNumber).asNumber()
  const height = (images[0].dict.get(PDFName.of("Height")) as PDFNumber).asNumber()
  // The flattened sheet, not the whole 1200 × 1100 photo.
  expect(Math.abs(width - 782)).toBeLessThan(15)
  expect(Math.abs(height - 844)).toBeLessThan(15)
  // Just inside each corner is paper (≈236), not desk (≈58): samples are raw RGB rows.
  const samples = inflateSync(images[0].contents)
  for (const [x, y] of [[4, 4], [width - 5, 4], [width - 5, height - 5], [4, height - 5]]) expect(samples[(y * width + x) * 3], `pixel ${x},${y}`).toBeGreaterThan(200)
})

test("Text to PDF sets a .md file as Markdown instead of printing its markup", async ({ page }) => {
  await page.goto("/tools/text-to-pdf")
  await page.getByLabel("Open a text file").setInputFiles({ name: "notes.md", mimeType: "text/markdown", buffer: Buffer.from("# Release notes\n\n- **Faster** exports\n- Fixed a bug\n\nSee the [guide](https://example.com).") })
  await expect(page.getByRole("button", { name: "Markdown", exact: true })).toHaveAttribute("aria-pressed", "true")
  const output = await download(page, () => page.getByRole("button", { name: "Create PDF" }).click())
  const loading = getDocument({ data: new Uint8Array(output.bytes), standardFontDataUrl: `${dirname(require.resolve("pdfjs-dist/package.json"))}/standard_fonts/` })
  const content = await (await (await loading.promise).getPage(1)).getTextContent()
  await loading.destroy()
  const items = content.items.flatMap((item) => "str" in item && item.str.trim() ? [{ text: item.str, size: Math.hypot(item.transform[0], item.transform[1]) }] : [])
  const text = items.map((item) => item.text).join("\n")
  expect(text).not.toContain("#")
  expect(text).not.toContain("**")
  expect(text).not.toContain("](")
  expect(items.map((item) => item.text)).toEqual(["Release notes", "• Faster exports", "• Fixed a bug", "See the guide."])
  expect(Math.round(items[0].size)).toBe(22)
  expect(Math.round(items[1].size)).toBe(11)
})
