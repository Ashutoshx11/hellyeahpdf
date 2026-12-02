import { readFile } from "node:fs/promises"
import { dirname } from "node:path"
import { expect, test, type Page } from "@playwright/test"
import { PDFArray, PDFDocument, PDFRawStream, StandardFonts, decodePDFRawStream } from "pdf-lib"
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs"

// Page tools ported from BentoPDF (AGPL-3.0), driven through our own screens.

async function fixture(name: string, pages: number, label = name) {
  const pdf = await PDFDocument.create()
  const font = await pdf.embedFont(StandardFonts.Helvetica)
  for (let index = 0; index < pages; index++) pdf.addPage([300 + index * 10, 500]).drawText(`${label} ${index + 1}`, { x: 20, y: 450, size: 18, font })
  return { name: `${name}.pdf`, mimeType: "application/pdf", buffer: Buffer.from(await pdf.save()) }
}

async function runTool(page: Page, action: string) {
  const download = page.waitForEvent("download")
  await page.getByRole("button", { name: action, exact: true }).click()
  const file = await download
  return { name: file.suggestedFilename(), bytes: await readFile((await file.path())!) }
}

/** What pdf.js reads on every page, and the page labels a viewer would show. */
async function readPdf(bytes: Buffer) {
  const loading = getDocument({ data: new Uint8Array(bytes), standardFontDataUrl: `${dirname(require.resolve("pdfjs-dist/package.json"))}/standard_fonts/` })
  const document = await loading.promise
  const texts: string[] = []
  for (let number = 1; number <= document.numPages; number++) {
    const content = await (await document.getPage(number)).getTextContent()
    texts.push(content.items.map((item) => ("str" in item ? item.str : "")).join(" ").trim())
  }
  const labels = await document.getPageLabels()
  await loading.destroy()
  return { texts, labels }
}

function firstStream(document: PDFDocument, index: number) {
  const contents = document.getPage(index).node.Contents()
  const first = contents instanceof PDFArray ? contents.get(0) : contents
  const stream = document.context.lookup(first!)
  return stream instanceof PDFRawStream ? Buffer.from(decodePDFRawStream(stream).decode()).toString("latin1") : ""
}

async function open(page: Page, path: string, files: Awaited<ReturnType<typeof fixture>>[], summary: RegExp) {
  await page.goto(path)
  await page.locator('main input[type="file"]').setInputFiles(files)
  await expect(page.getByText(summary)).toBeVisible()
}

const errors = new WeakMap<Page, string[]>()
test.beforeEach(({ page }) => {
  const list: string[] = []
  errors.set(page, list)
  page.on("pageerror", (error) => list.push(error.message))
})
test.afterEach(async ({ page }) => expect(errors.get(page)).toEqual([]))

test("background colour paints only the chosen pages, behind the text", async ({ page }) => {
  await open(page, "/tools/background-color", [await fixture("memo", 3)], /1 file · 3 pages/)
  await page.locator('aside input[type="color"]').fill("#ff0000")
  await page.getByRole("textbox", { name: /^Pages / }).fill("1, 3")
  const output = await runTool(page, "Add background")
  expect(output.name).toBe("memo-background.pdf")
  const document = await PDFDocument.load(output.bytes)
  expect([0, 1, 2].map((index) => /1 0 0 rg/.test(firstStream(document, index)))).toEqual([true, false, true])
  expect((await readPdf(output.bytes)).texts).toEqual(["memo 1", "memo 2", "memo 3"])
  await expect(page.getByText("Background coloured on pages 1, 3")).toBeVisible()
})

test("duplex collate puts a fronts-then-backs scan in reading order, and refuses an odd page count", async ({ page }) => {
  await open(page, "/tools/duplex-collate", [await fixture("odd", 3)], /1 file · 3 pages/)
  await expect(page.getByText("This PDF has 3 pages. Every front needs a back")).toBeVisible()
  await expect(page.getByRole("button", { name: "Collate & download" })).toBeDisabled()

  await open(page, "/tools/duplex-collate", [await fixture("scan", 4)], /1 file · 4 pages/)
  // Backs reversed (the default): pages 3 and 4 are back 2 and back 1.
  const reversed = await runTool(page, "Collate & download")
  expect(reversed.name).toBe("scan-collated.pdf")
  expect((await readPdf(reversed.bytes)).texts).toEqual(["scan 1", "scan 4", "scan 2", "scan 3"])
  await page.getByRole("switch", { name: /Backs are in reverse order/ }).click()
  expect((await readPdf((await runTool(page, "Collate & download")).bytes)).texts).toEqual(["scan 1", "scan 3", "scan 2", "scan 4"])
})

test("combine into one page stacks the pages top to bottom on a single page", async ({ page }) => {
  await open(page, "/tools/combine-one-page", [await fixture("receipt", 3)], /1 file · 3 pages/)
  await page.getByLabel("Gap between pages").fill("10")
  const output = await runTool(page, "Combine & download")
  expect(output.name).toBe("receipt-one-page.pdf")
  const document = await PDFDocument.load(output.bytes)
  expect(document.getPageCount()).toBe(1)
  const { width, height } = document.getPage(0).getSize()
  expect(Math.round(width)).toBe(320)
  expect(Math.round(height)).toBe(Math.round(1500 + 2 * 10 * (72 / 25.4)))
  expect((await readPdf(output.bytes)).texts).toEqual(["receipt 1 receipt 2 receipt 3"])
  await expect(page.getByText("3 pages joined into one tall page")).toBeVisible()
})

test("fix page size puts every page on US Letter", async ({ page }) => {
  await open(page, "/tools/fix-page-size", [await fixture("mixed", 2)], /1 file · 2 pages/)
  await page.getByLabel("Paper").selectOption("letter")
  const output = await runTool(page, "Resize & download")
  expect(output.name).toBe("mixed-letter.pdf")
  const sizes = (await PDFDocument.load(output.bytes)).getPages().map((item) => item.getSize()).map(({ width, height }) => [Math.round(width), Math.round(height)])
  expect(sizes).toEqual([[612, 792], [612, 792]])
  expect((await readPdf(output.bytes)).texts).toEqual(["mixed 1", "mixed 2"])
  await expect(page.getByText("2 pages on US Letter")).toBeVisible()
})

test("rotate by any angle turns right angles and tilts the rest on a larger page", async ({ page }) => {
  await open(page, "/tools/rotate-custom", [await fixture("scan", 2)], /1 file · 2 pages/)
  await page.getByRole("button", { name: "90°", exact: true }).click()
  const quarter = await PDFDocument.load((await runTool(page, "Rotate & download")).bytes)
  expect(quarter.getPages().map((item) => item.getRotation().angle)).toEqual([90, 90])

  await page.getByLabel("Angle, clockwise").fill("30")
  await page.getByRole("textbox", { name: /^Pages / }).fill("2")
  const tilted = await runTool(page, "Rotate & download")
  expect(tilted.name).toBe("scan-rotated.pdf")
  const pages = (await PDFDocument.load(tilted.bytes)).getPages()
  expect(Math.round(pages[0].getWidth())).toBe(300)
  // A 310 × 500 page turned 30° needs a 518 × 588 box.
  expect([Math.round(pages[1].getWidth()), Math.round(pages[1].getHeight())]).toEqual([518, 588])
  expect((await readPdf(tilted.bytes)).texts).toEqual(["scan 1", "scan 2"])
  await expect(page.getByText("Pages turned 30° clockwise")).toBeVisible()
})

test("overlay repeats a one-page letterhead on every page, and underlay puts it behind", async ({ page }) => {
  await open(page, "/tools/overlay-pdf", [await fixture("letter", 2), await fixture("head", 1, "LETTERHEAD")], /2 files · 3 pages/)
  const over = await runTool(page, "Combine layers")
  expect(over.name).toBe("letter-overlay.pdf")
  expect((await readPdf(over.bytes)).texts).toEqual(["letter 1 LETTERHEAD 1", "letter 2 LETTERHEAD 1"])

  await page.getByRole("button", { name: "Underneath" }).click()
  const under = await runTool(page, "Combine layers")
  expect(under.name).toBe("letter-underlay.pdf")
  expect((await readPdf(under.bytes)).texts).toEqual(["LETTERHEAD 1 letter 1", "LETTERHEAD 1 letter 2"])
  await expect(page.getByText("2 pages with the second PDF underneath")).toBeVisible()
})

test("posterize cuts a page into 2 × 2 tiles the size of the page", async ({ page }) => {
  await open(page, "/tools/posterize-pdf", [await fixture("poster", 1)], /1 file · 1 page/)
  await expect(page.getByText("Each page becomes 4 sheets, 4 in all")).toBeVisible()
  const output = await runTool(page, "Make poster tiles")
  expect(output.name).toBe("poster-poster-2x2.pdf")
  const tiles = (await PDFDocument.load(output.bytes)).getPages()
  expect(tiles.map((item) => [Math.round(item.getWidth()), Math.round(item.getHeight())])).toEqual(Array(4).fill([300, 500]))
  // The text sits at the top left, so it is on the first tile.
  expect((await readPdf(output.bytes)).texts[0]).toBe("poster 1")
})

test("page labels number the front matter in roman numerals, then from 1", async ({ page }) => {
  await open(page, "/tools/page-labels", [await fixture("book", 5)], /1 file · 5 pages/)
  await page.getByRole("group", { name: "Rule 1" }).getByLabel("Style").selectOption("roman-lower")
  await page.getByRole("button", { name: "Add a rule" }).click()
  const second = page.getByRole("group", { name: "Rule 2" })
  await second.getByLabel("From page").fill("3")
  await second.getByRole("textbox", { name: /^Prefix/ }).fill("P-")
  await expect(second.getByText("Shows as P-1, P-2, P-3…")).toBeVisible()
  const output = await runTool(page, "Save labels")
  expect(output.name).toBe("book-labelled.pdf")
  expect((await readPdf(output.bytes)).labels).toEqual(["i", "ii", "P-1", "P-2", "P-3"])
})
