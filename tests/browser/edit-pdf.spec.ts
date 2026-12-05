import { readFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { expect, test, type Page } from "./support/test"
import { PDFDocument, PDFHexString, PDFName, PDFString, StandardFonts } from "pdf-lib"

/** A two-page PDF that names "Asha Traders" on page 1, in its title and in a comment. */
async function contract() {
  const document = await PDFDocument.create()
  document.setTitle("Asha Traders contract")
  const font = await document.embedFont(StandardFonts.Helvetica)
  const first = document.addPage([595, 842])
  first.drawText("Party: Asha Traders", { x: 60, y: 760, size: 18, font })
  document.addPage([595, 842]).drawText("Page two stays", { x: 60, y: 760, size: 18, font })
  const note = document.context.register(document.context.obj({ Type: "Annot", Subtype: "Text", Rect: [400, 700, 420, 720], Contents: PDFString.of("Check Asha Traders GSTIN") }))
  first.node.set(PDFName.of("Annots"), document.context.obj([note]))
  return { name: "contract.pdf", mimeType: "application/pdf", buffer: Buffer.from(await document.save()) }
}

/** A one-page PDF with a signature field whose /ByteRange really covers everything around the /Contents placeholder. */
async function signedPdf() {
  const document = await PDFDocument.create()
  const page = document.addPage([300, 300])
  page.drawText("Signed agreement", { x: 40, y: 200, size: 18, font: await document.embedFont(StandardFonts.Helvetica) })
  const { context } = document
  const signature = context.register(context.obj({
    Type: "Sig", Filter: "Adobe.PPKLite", SubFilter: "adbe.pkcs7.detached", Name: PDFString.of("Asha"),
    ByteRange: [0, 9999999999, 9999999999, 9999999999], Contents: PDFHexString.of("0".repeat(256)),
  }))
  const widget = context.register(context.obj({ Type: "Annot", Subtype: "Widget", FT: "Sig", T: PDFString.of("Signature1"), Rect: [40, 40, 200, 80], F: 132, P: page.ref, V: signature }))
  page.node.set(PDFName.of("Annots"), context.obj([widget]))
  document.catalog.set(PDFName.of("AcroForm"), context.obj({ Fields: [widget], SigFlags: 3 }))
  const saved = Buffer.from(await document.save({ useObjectStreams: false }))
  const text = saved.toString("latin1")
  const contents = text.indexOf("<" + "0".repeat(256) + ">")
  const contentsEnd = contents + 258
  const placeholder = /\[\s*0\s+9999999999\s+9999999999\s+9999999999\s*\]/.exec(text)!
  const range = `[ 0 ${contents} ${contentsEnd} ${saved.length - contentsEnd} ]`.padEnd(placeholder[0].length)
  saved.write(range, placeholder.index, "latin1")
  const byteRange = [0, contents, contentsEnd, saved.length - contentsEnd]
  return { name: "signed.pdf", mimeType: "application/pdf", buffer: saved, byteRange }
}

/** Page text as pdf.js reads it, so the check doesn't depend on how PDFium encodes the content stream. */
async function pageTexts(bytes: Uint8Array) {
  const load = createRequire(join(process.cwd(), "package.json"))
  const pdfjs = await import(pathToFileURL(load.resolve("pdfjs-dist/legacy/build/pdf.mjs")).href)
  // pdf.js takes ownership of the buffer it reads, so it gets a copy.
  const document = await pdfjs.getDocument({ data: bytes.slice(), useWorkerFetch: false, isEvalSupported: false }).promise
  const texts: string[] = []
  for (let number = 1; number <= document.numPages; number++) {
    const content = await (await document.getPage(number)).getTextContent()
    texts.push(content.items.map((item: { str?: string }) => item.str ?? "").join(" "))
  }
  return texts
}

async function openEditor(page: Page, baseURL: string, file: { name: string; mimeType: string; buffer: Buffer } | Promise<{ name: string; mimeType: string; buffer: Buffer }> = contract()) {
  const external: string[] = []
  const site = new URL(baseURL).host
  page.on("request", (request) => {
    const url = new URL(request.url())
    if (/^https?:$/.test(url.protocol) && url.host !== site) external.push(request.url())
  })
  await page.goto("/tools/edit-pdf")
  await page.getByLabel("Choose a PDF to edit").setInputFiles(await file)
  await expect(page.getByRole("button", { name: "Download edited PDF" })).toBeEnabled({ timeout: 30_000 })
  return external
}

async function download(page: Page, name: RegExp) {
  const pending = page.waitForEvent("download")
  await page.getByRole("button", { name }).click()
  const file = await pending
  return { name: file.suggestedFilename(), bytes: new Uint8Array(await readFile((await file.path())!)) }
}

test("the editor opens a PDF with PDFium from this site only, and downloads it", async ({ page, baseURL }) => {
  const external = await openEditor(page, baseURL!)
  const output = await download(page, /^Download edited PDF$/)
  expect(output.name).toBe("contract-edited.pdf")
  await expect(page.getByText("This PDF is digitally signed")).toHaveCount(0)
  expect((await PDFDocument.load(output.bytes)).getPageCount()).toBe(2)
  // No CDN engine, fonts or stamp manifests: everything the editor loads comes from this site.
  expect(external).toEqual([])
})

test("one extremely wide page doesn't push the normal pages off screen", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  const document = await PDFDocument.create()
  const font = await document.embedFont(StandardFonts.Helvetica)
  document.addPage([595, 842]).drawText("First page", { x: 60, y: 760, size: 18, font })
  document.addPage([14400, 3000])
  document.addPage([595, 842])
  await openEditor(page, baseURL!, { name: "banner.pdf", mimeType: "application/pdf", buffer: Buffer.from(await document.save()) })
  const viewer = (await page.locator("embedpdf-container").boundingBox())!
  const firstPage = page.locator("embedpdf-container img").first()
  // Page 1 opens readable (not held at the 20% minimum zoom) and centred in the viewer, not off to the right.
  await expect.poll(async () => {
    const box = await firstPage.boundingBox()
    return box && box.width > 300 && Math.abs(box.x + box.width / 2 - (viewer.x + viewer.width / 2)) < 40 && box.y >= viewer.y && box.y < viewer.y + viewer.height / 2
  }, { timeout: 15_000 }).toBe(true)
})

test("download applies pending redactions and scrubs the words from the rest of the file", async ({ page, baseURL }) => {
  await openEditor(page, baseURL!)
  // Same path as the Redact tool: select the words, then redact the selection.
  const selected = await page.evaluate(async () => {
    type Task<T> = { toPromise(): Promise<T> }
    const viewer = document.querySelector("embedpdf-container") as unknown as { registry: Promise<{ getPlugin(name: string): { provides(): unknown } }> }
    const registry = await viewer.registry
    const selection = registry.getPlugin("selection").provides() as { setSelection(range: unknown): Task<void>; getSelectedText(): Task<string[]> }
    const redaction = registry.getPlugin("redaction").provides() as { queueCurrentSelectionAsPending(): Task<boolean> }
    // "Party: Asha Traders": characters 7–18 are "Asha Traders".
    await selection.setSelection({ start: { page: 0, index: 7 }, end: { page: 0, index: 18 } }).toPromise()
    const text = (await selection.getSelectedText().toPromise()).join(" ")
    await redaction.queueCurrentSelectionAsPending().toPromise()
    return text
  })
  expect(selected).toBe("Asha Traders")
  await expect(page.getByText("1 redaction not applied yet")).toBeVisible()

  const output = await download(page, /^Apply redactions & download$/)
  await expect(page.getByText(/Redacted text was removed from the pages and from comments, metadata and bookmarks/)).toBeVisible()
  const texts = await pageTexts(output.bytes)
  expect(texts[0]).not.toMatch(/Asha/i)
  expect(texts[0]).toContain("Party:")
  expect(texts[1]).toContain("Page two stays")
  const pdf = await PDFDocument.load(output.bytes)
  expect(pdf.getTitle()).toBe("[redacted] contract")
  const annotations = pdf.getPage(0).node.Annots()?.asArray() ?? []
  const contents = annotations.map((ref) => (pdf.context.lookup(ref) as unknown as { get(name: PDFName): { decodeText(): string } | undefined }).get(PDFName.of("Contents"))?.decodeText()).filter(Boolean)
  expect(contents.join(" ")).not.toMatch(/Asha/i)
})

test("a digitally signed PDF is flagged before download, and the copy no longer matches the signed bytes", async ({ page, baseURL }) => {
  const original = await signedPdf()
  await openEditor(page, baseURL!, original)
  await expect(page.getByRole("note")).toContainText("This PDF is digitally signed")
  await expect(page.getByRole("note")).toContainText("Any copy you download from here, even with no changes, no longer matches its digital signature, so PDF readers will show it as invalid. Keep the original file for anything that relies on the signature.")

  const output = await download(page, /^Download edited PDF$/)
  await expect(page.getByRole("status")).toContainText("Downloaded your edited PDF. Its digital signature doesn’t apply to this copy.")

  const [, startOfContents, endOfContents, tail] = original.byteRange
  const ranges: Array<[number, number]> = [[0, startOfContents], [endOfContents, endOfContents + tail]]
  const signedBytesUnchanged = ranges.every(([from, to]) => Buffer.from(output.bytes.subarray(from, to)).equals(original.buffer.subarray(from, to)))
  const originalIsPrefix = output.bytes.length >= original.buffer.length && Buffer.from(output.bytes.subarray(0, original.buffer.length)).equals(original.buffer)
  expect(signedBytesUnchanged).toBe(false)
  expect(originalIsPrefix).toBe(false)
})
