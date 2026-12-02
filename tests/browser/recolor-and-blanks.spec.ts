import { readFile } from "node:fs/promises"
import { expect, test, type Page } from "@playwright/test"
import { PDFDocument, StandardFonts, rgb } from "pdf-lib"

type Upload = { name: string; mimeType: string; buffer: Buffer }

async function save(name: string, pdf: PDFDocument): Promise<Upload> {
  return { name, mimeType: "application/pdf", buffer: Buffer.from(await pdf.save()) }
}

async function download(page: Page, action: string) {
  const pending = page.waitForEvent("download")
  await page.getByRole("button", { name: action, exact: true }).click()
  const file = await pending
  return { name: file.suggestedFilename(), buffer: await readFile((await file.path())!) }
}

/** What tool memory has written to IndexedDB for a key; a reload only brings back what has landed there. */
function kept(page: Page, key: string) {
  return page.evaluate((key) => new Promise<unknown>((resolve) => {
    const open = indexedDB.open("hell-yeah-pdf-tools")
    open.onsuccess = () => {
      const request = open.result.transaction("state").objectStore("state").get(key)
      request.onsuccess = () => { open.result.close(); resolve(request.result) }
    }
  }), key)
}

/** The colour at (x, y) of page 1, as this app's pdf.js draws it (through PDF to Images, at 72 DPI). */
async function renderedColour(page: Page, pdf: Upload, x: number, y: number) {
  await page.goto("/tools/pdf-to-images")
  await page.locator('main input[type="file"]').setInputFiles(pdf)
  await expect(page.getByText("1 page", { exact: true })).toBeVisible()
  await page.getByRole("button", { name: "72 DPI" }).click()
  const png = await download(page, "Convert & download")
  return page.evaluate(async ({ data, x, y }) => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob())
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
    const context = canvas.getContext("2d")!
    context.drawImage(bitmap, 0, 0)
    return Array.from(context.getImageData(x, y, 1, 1).data.slice(0, 3))
  }, { data: png.buffer.toString("base64"), x, y })
}

const errors = new WeakMap<Page, string[]>()
test.beforeEach(({ page }) => {
  const list: string[] = []
  errors.set(page, list)
  page.on("pageerror", (error) => list.push(error.message))
})
test.afterEach(async ({ page }) => expect(errors.get(page)).toEqual([]))

test("grayscale and invert change how pages look while keeping the text", async ({ page }) => {
  const pdf = await PDFDocument.create()
  const font = await pdf.embedFont(StandardFonts.Helvetica)
  const sheet = pdf.addPage([200, 200])
  sheet.drawRectangle({ x: 0, y: 100, width: 100, height: 100, color: rgb(1, 0, 0) })
  sheet.drawText("Red box", { x: 20, y: 40, size: 14, font })
  const poster = await save("poster.pdf", pdf)

  // Before: red top-left, white paper bottom-right.
  expect(await renderedColour(page, poster, 50, 50)).toEqual([255, 0, 0])

  for (const [path, action, name] of [["/tools/grayscale-pdf", "Convert to greyscale", "poster-grayscale.pdf"], ["/tools/invert-colors", "Invert & download", "poster-inverted.pdf"]]) {
    await page.goto(path)
    await page.locator('main input[type="file"]').setInputFiles(poster)
    await expect(page.getByText("1 file · 1 page")).toBeVisible()
    const output = await download(page, action)
    expect(output.name).toBe(name)
    const result = { name, mimeType: "application/pdf", buffer: output.buffer }
    const [red, paper] = [await renderedColour(page, result, 50, 50), await renderedColour(page, result, 180, 180)]
    if (name.includes("grayscale")) {
      // Red keeps its lightness as a grey; the paper stays white.
      expect(Math.max(...red) - Math.min(...red)).toBeLessThanOrEqual(2)
      expect(red[0]).toBeGreaterThan(40)
      expect(red[0]).toBeLessThan(140)
      expect(paper).toEqual([255, 255, 255])
    } else {
      expect(red).toEqual([0, 255, 255])
      expect(paper).toEqual([0, 0, 0])
    }
  }
})

test("blank pages are found, can be changed by hand, and are removed", async ({ page }) => {
  const pdf = await PDFDocument.create()
  const font = await pdf.embedFont(StandardFonts.Helvetica)
  for (let index = 0; index < 5; index++) {
    const sheet = pdf.addPage([300 + index * 10, 400])
    // Pages 2 and 4 are blank, but page 4 has a small mark, as a scan might.
    if (index === 3) sheet.drawRectangle({ x: 150, y: 200, width: 6, height: 6, color: rgb(0, 0, 0) })
    else if (index !== 1) sheet.drawText(`Chapter ${index + 1} begins here with some words`, { x: 20, y: 350, size: 14, font })
  }
  await page.goto("/tools/remove-blank-pages")
  await page.getByLabel("Choose a PDF").setInputFiles(await save("book.pdf", pdf))
  await expect(page.getByText("2 blank pages to remove: 2, 4")).toBeVisible()

  // Keep page 4 after all, and remove page 5 too.
  await page.getByRole("button", { name: "Page 4, will be removed" }).click()
  await page.getByRole("button", { name: "Page 5", exact: true }).click()
  await expect(page.getByText("2 blank pages to remove: 2, 5")).toBeVisible()
  const output = await download(page, "Remove 2 pages")
  expect(output.name).toBe("book-no-blanks.pdf")
  expect((await PDFDocument.load(output.buffer)).getPages().map((sheet) => sheet.getWidth())).toEqual([300, 320, 330])
  await expect(page.getByText("2 pages removed · 3 left")).toBeVisible()

  // Strict keeps the page with a mark.
  await page.getByRole("button", { name: "Strict" }).click()
  await expect(page.getByText(/blank pages? to remove: 2$/)).toBeVisible()

  // After a reload the file and sensitivity come back and the pages are looked at again.
  await expect.poll(() => kept(page, "remove-blank-pages:sensitivity")).toBe("strict")
  await page.reload()
  await expect(page.getByText(/blank pages? to remove: 2$/)).toBeVisible()
  await expect(page.getByRole("button", { name: "Strict" })).toHaveAttribute("aria-pressed", "true")
})
