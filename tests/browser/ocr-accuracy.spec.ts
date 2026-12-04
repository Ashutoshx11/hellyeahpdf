import { readFile } from "node:fs/promises"
import { dirname } from "node:path"
import { expect, test, type Page } from "./support/test"
import { PDFDocument } from "pdf-lib"
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs"

// A page "scanned" at 200 DPI: 1700 × 2200 px for a US Letter sheet, so 1 px = 0.36 pt.
const DPI = 200
const LEFT = 160
const FIRST_BASELINE = 320
const LINE_STEP = 110

async function scannedPdf(page: Page, lines: string[], font: string) {
  const png = await page.evaluate(async ({ text, font, left, first, step }) => {
    if (font.includes("Noto Sans Devanagari")) {
      const face = new FontFace("Noto Sans Devanagari", "url(/fonts/noto-devanagari/0.4.2/NotoSansDevanagari-Regular.ttf)")
      document.fonts.add(await face.load())
    }
    const canvas = document.createElement("canvas")
    canvas.width = 1700
    canvas.height = 2200
    const context = canvas.getContext("2d")!
    context.fillStyle = "#fff"
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.fillStyle = "#111"
    context.font = font
    text.forEach((line, index) => context.fillText(line, left, first + index * step))
    return canvas.toDataURL("image/png")
  }, { text: lines, font, left: LEFT, first: FIRST_BASELINE, step: LINE_STEP })
  const pdf = await PDFDocument.create()
  const image = await pdf.embedPng(Buffer.from(png.split(",")[1], "base64"))
  pdf.addPage([612, 792]).drawImage(image, { x: 0, y: 0, width: 612, height: 792 })
  return { name: "scan.pdf", mimeType: "application/pdf", buffer: Buffer.from(await pdf.save()) }
}

async function layerOf(bytes: Buffer) {
  const loading = getDocument({ data: new Uint8Array(bytes), standardFontDataUrl: `${dirname(require.resolve("pdfjs-dist/package.json"))}/standard_fonts/` })
  const document = await loading.promise
  const content = await (await document.getPage(1)).getTextContent()
  await loading.destroy()
  return content.items.flatMap((item) => "str" in item && item.str.trim() ? [{ text: item.str, x: item.transform[4], y: item.transform[5] }] : [])
}

/** Share of the expected words that were read, each word counted as often as it appears. */
function wordAccuracy(expected: string[], read: string) {
  const words = (text: string) => text.normalize("NFC").toLowerCase().replace(/[.,!?।]/g, " ").split(/\s+/).filter(Boolean)
  const pool = new Map<string, number>()
  for (const word of words(read)) pool.set(word, (pool.get(word) ?? 0) + 1)
  const wanted = expected.flatMap(words)
  let found = 0
  for (const word of wanted) {
    const left = pool.get(word) ?? 0
    if (left) { found += 1; pool.set(word, left - 1) }
  }
  return found / wanted.length
}

async function makeSearchable(page: Page, file: Awaited<ReturnType<typeof scannedPdf>>, language: "English" | "English + Hindi") {
  await page.getByLabel("Choose a scanned PDF").setInputFiles(file)
  await expect(page.getByText("1 page")).toBeVisible()
  await page.getByRole("button", { name: language, exact: true }).click()
  const pending = page.waitForEvent("download", { timeout: 150_000 })
  await page.getByRole("button", { name: "Make searchable" }).click()
  const download = await pending
  const shown = await page.getByRole("textbox", { name: "Recognised text", exact: true }).inputValue()
  return { bytes: await readFile((await download.path())!), shown }
}

const english = [
  "The quick brown fox jumps over the lazy dog near the river bank.",
  "Invoice number 2048 was paid on 14 March 2026 by bank transfer.",
  "Please keep this receipt for your records and future reference.",
]

test("English OCR reads a known paragraph and puts each word where it is on the page", async ({ page }) => {
  test.setTimeout(200_000)
  await page.goto("/tools/ocr-pdf")
  const { bytes, shown } = await makeSearchable(page, await scannedPdf(page, english, "44px Arial, Helvetica, sans-serif"), "English")
  expect(wordAccuracy(english, shown)).toBeGreaterThanOrEqual(0.97)
  const layer = await layerOf(bytes)
  expect(wordAccuracy(english, layer.map((item) => item.text).join(" "))).toBeGreaterThanOrEqual(0.97)
  // The invisible text sits over the printed words: start of line 2 and the last line.
  const points = 72 / DPI
  for (const [word, line] of [["Invoice", 1], ["Please", 2]] as const) {
    const item = layer.find((entry) => entry.text.startsWith(word))
    expect(item, `${word} is in the text layer`).toBeTruthy()
    expect(Math.abs(item!.x - LEFT * points)).toBeLessThan(6)
    expect(Math.abs(item!.y - (792 - (FIRST_BASELINE + line * LINE_STEP) * points))).toBeLessThan(6)
  }
  // Reading order follows the page.
  const order = ["quick", "Invoice", "receipt"].map((word) => layer.findIndex((entry) => entry.text.includes(word)))
  expect(order).toEqual([...order].sort((first, second) => first - second))
})

const hindi = [
  "भारत एक विशाल देश है",
  "यह एक परीक्षण वाक्य है",
  "कृपया इस रसीद को संभाल कर रखें",
]

test("Hindi OCR reads Devanagari text and keeps it searchable", async ({ page }) => {
  test.setTimeout(240_000)
  await page.goto("/tools/ocr-pdf")
  const { bytes, shown } = await makeSearchable(page, await scannedPdf(page, hindi, "48px 'Noto Sans Devanagari'"), "English + Hindi")
  expect(wordAccuracy(hindi, shown)).toBeGreaterThanOrEqual(0.85)
  const layer = await layerOf(bytes)
  expect(layer.length).toBeGreaterThan(5)
  expect(wordAccuracy(hindi, layer.map((item) => item.text).join(" "))).toBeGreaterThanOrEqual(0.7)
  const first = layer.find((item) => item.text.includes("भारत"))
  expect(first, "भारत is searchable").toBeTruthy()
  expect(Math.abs(first!.x - LEFT * (72 / DPI))).toBeLessThan(8)
})
