import { readFile } from "node:fs/promises"
import { dirname } from "node:path"
import { expect, test, type Page } from "./support/test"
import JSZip from "jszip"
import { PDFDocument } from "pdf-lib"
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs"

/** A "scanned" page: text drawn on a canvas in the browser, embedded as a picture with nothing selectable. */
async function scannedPdf(page: Page, lines: string[]) {
  const png = await page.evaluate((text) => {
    const canvas = document.createElement("canvas")
    canvas.width = 1700
    canvas.height = 2200
    const context = canvas.getContext("2d")!
    context.fillStyle = "#fff"
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.fillStyle = "#111"
    context.font = "64px Arial, Helvetica, sans-serif"
    text.forEach((line, index) => context.fillText(line, 160, 320 + index * 120))
    return canvas.toDataURL("image/png")
  }, lines)
  const pdf = await PDFDocument.create()
  const image = await pdf.embedPng(Buffer.from(png.split(",")[1], "base64"))
  pdf.addPage([612, 792]).drawImage(image, { x: 0, y: 0, width: 612, height: 792 })
  return { name: "scan.pdf", mimeType: "application/pdf", buffer: Buffer.from(await pdf.save()) }
}

async function download(page: Page, action: () => Promise<void>) {
  const pending = page.waitForEvent("download", { timeout: 120_000 })
  await action()
  const file = await pending
  return { name: file.suggestedFilename(), bytes: await readFile((await file.path())!) }
}

async function textOf(bytes: Buffer) {
  const loading = getDocument({ data: new Uint8Array(bytes), standardFontDataUrl: `${dirname(require.resolve("pdfjs-dist/package.json"))}/standard_fonts/` })
  const document = await loading.promise
  const content = await (await document.getPage(1)).getTextContent()
  await loading.destroy()
  return content.items.map((item) => ("str" in item ? item.str : "")).join(" ")
}

const errors = new WeakMap<Page, string[]>()
test.beforeEach(({ page }) => {
  const list: string[] = []
  errors.set(page, list)
  page.on("pageerror", (error) => list.push(error.message))
})
test.afterEach(async ({ page }) => expect(errors.get(page)).toEqual([]))

test("OCR makes a scanned page searchable with the engine served from this site", async ({ page, baseURL }) => {
  test.setTimeout(180_000)
  const external: string[] = []
  // Anything not from the site under test (local or deployed) counts as external.
  const site = new URL(baseURL!).origin
  page.on("request", (request) => { const url = request.url(); if (!url.startsWith(site) && !/^(blob|data):/.test(url)) external.push(url) })
  await page.goto("/tools/ocr-pdf")
  await page.getByLabel("Choose a scanned PDF").setInputFiles(await scannedPdf(page, ["Quarterly invoice summary", "Payment received in full"]))
  await expect(page.getByText("1 page")).toBeVisible()
  const output = await download(page, () => page.getByRole("button", { name: "Make searchable" }).click())
  expect(output.name).toBe("scan-searchable.pdf")
  const text = (await textOf(output.bytes)).toLowerCase()
  expect(text).toContain("quarterly")
  expect(text).toContain("invoice")
  expect(text).toContain("payment")
  await expect(page.getByText(/words read on 1 page/)).toBeVisible()
  expect(external.filter((url) => !url.includes("/_vercel/"))).toEqual([])

  // The recognised text is shown, searchable and editable, and what is shown is what downloads and copies.
  const box = page.getByRole("textbox", { name: "Recognised text", exact: true })
  await expect(box).toHaveValue(/^--- Page 1 ---\n\n.*quarterly invoice/i)
  await page.getByLabel("Search the recognised text").fill("INVOICE")
  await expect(page.getByRole("status", { name: "Search matches" })).toHaveText("1 of 1")
  await page.getByRole("button", { name: "Match case", exact: true }).click()
  await expect(page.getByRole("status", { name: "Search matches" })).toHaveText("No matches")
  await page.getByRole("button", { name: "Match case", exact: true }).click()
  await page.getByLabel("Replace with").fill("bill")
  await page.getByRole("button", { name: "Replace every match", exact: true }).click()
  await expect(box).toHaveValue(/quarterly bill/i)
  await page.getByRole("button", { name: "UPPER", exact: true }).click()
  await expect(box).toHaveValue(/^--- Page 1 ---\n\n.*QUARTERLY BILL/)
  await page.getByRole("button", { name: "Undo the last clean-up or replace", exact: true }).click()
  await expect(box).not.toHaveValue(/QUARTERLY/)
  const edited = await download(page, () => page.getByRole("button", { name: "Download text as shown (.txt)", exact: true }).click())
  expect(edited.name).toBe("scan.txt")
  expect(edited.bytes.toString("utf8")).toMatch(/quarterly bill/i)
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"])
  await page.getByRole("button", { name: "Copy full text", exact: true }).click()
  // The Windows clipboard stores line breaks as CRLF.
  expect((await page.evaluate(() => navigator.clipboard.readText())).replace(/\r\n/g, "\n")).toBe(await box.inputValue())
  await page.getByRole("button", { name: "Reset to the recognised text", exact: true }).click()
  await expect(box).toHaveValue(/quarterly invoice/i)

  // Running again skips the page: it now has text.
  await page.getByLabel("Choose a scanned PDF").setInputFiles({ name: "searchable.pdf", mimeType: "application/pdf", buffer: output.bytes })
  await page.getByRole("button", { name: "Make searchable" }).click()
  await expect(page.getByText(/Every page already has selectable text/)).toBeVisible({ timeout: 60_000 })
})

test("PDF to Word offers OCR for a scan and writes the recognised text", async ({ page }) => {
  test.setTimeout(180_000)
  await page.goto("/tools/pdf-to-word")
  await page.getByLabel("Choose a PDF to convert").setInputFiles(await scannedPdf(page, ["Meeting notes for Monday", "Budget approved by the board"]))
  await expect(page.getByText("1 page")).toBeVisible()
  await page.getByRole("button", { name: "Convert to Word" }).click()
  await expect(page.getByText(/it looks scanned\)\. Read it with OCR below/)).toBeVisible()
  const output = await download(page, () => page.getByRole("button", { name: "Read with OCR" }).click())
  expect(output.name).toBe("scan.docx")
  const xml = await (await JSZip.loadAsync(output.bytes)).file("word/document.xml")!.async("string")
  const words = xml.replace(/<[^>]+>/g, " ").toLowerCase()
  expect(words).toContain("meeting")
  expect(words).toContain("budget")
})

async function holdTransformWorker(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __holdTransform: boolean; __held: number; __releaseTransform: () => void }
    w.__holdTransform = false
    w.__held = 0
    const queue: Array<() => void> = []
    w.__releaseTransform = () => { w.__holdTransform = false; queue.splice(0).forEach((send) => send()) }
    const NativeWorker = window.Worker
    window.Worker = class extends NativeWorker {
      private held: boolean
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options)
        this.held = options?.name === "hell-yeah-pdf"
      }
      postMessage(message: unknown, transfer?: Transferable[] | StructuredSerializeOptions) {
        const send = () => super.postMessage(message, transfer as Transferable[])
        if (this.held && w.__holdTransform) { w.__held++; queue.push(send) } else send()
      }
    }
  })
}

test("Cancel while the searchable layer is being written downloads nothing", async ({ page }) => {
  test.setTimeout(180_000)
  await holdTransformWorker(page)
  const downloads: string[] = []
  page.on("download", (file) => downloads.push(file.suggestedFilename()))
  await page.goto("/tools/ocr-pdf")
  await page.getByLabel("Choose a scanned PDF").setInputFiles(await scannedPdf(page, ["Quarterly invoice summary", "Payment received in full"]))
  await expect(page.getByText("1 page")).toBeVisible()

  await page.evaluate(() => { (window as unknown as { __holdTransform: boolean }).__holdTransform = true })
  await page.getByRole("button", { name: "Make searchable" }).click()
  await page.waitForFunction(() => (window as unknown as { __held: number }).__held === 1, undefined, { timeout: 120_000 })
  await page.getByRole("button", { name: "Cancel" }).click()
  await expect(page.getByText("Cancelled. Nothing was downloaded.")).toBeVisible({ timeout: 3_000 })

  await page.evaluate(() => (window as unknown as { __releaseTransform: () => void }).__releaseTransform())
  await page.waitForTimeout(3_000)
  expect(downloads).toEqual([])
  await expect(page.getByText(/words read on/)).toHaveCount(0)

  const output = await download(page, () => page.getByRole("button", { name: "Make searchable" }).click())
  expect(output.name).toBe("scan-searchable.pdf")
})

test("Cancel while the OCR engine loads stops at once", async ({ page, context }) => {
  test.setTimeout(120_000)
  const downloads: string[] = []
  page.on("download", (file) => downloads.push(file.suggestedFilename()))
  await context.route("**/tesseract/7.0.0/**", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 20_000))
    await route.continue().catch(() => undefined)
  })
  await page.goto("/tools/ocr-pdf")
  await page.getByLabel("Choose a scanned PDF").setInputFiles(await scannedPdf(page, ["Quarterly invoice summary"]))
  await expect(page.getByText("1 page")).toBeVisible()
  await page.getByRole("button", { name: "Make searchable" }).click()
  await expect(page.getByText("Loading the OCR engine")).toBeVisible()
  await page.getByRole("button", { name: "Cancel" }).click()
  await expect(page.getByText("Cancelled. Nothing was downloaded.")).toBeVisible({ timeout: 3_000 })
  expect(downloads).toEqual([])
  await context.unroute("**/tesseract/7.0.0/**")
})
