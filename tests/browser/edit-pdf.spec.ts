import { readFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { expect, test, type Page } from "@playwright/test"
import { PDFDocument, PDFName, PDFString, StandardFonts } from "pdf-lib"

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

async function openEditor(page: Page, baseURL: string) {
  const external: string[] = []
  const site = new URL(baseURL).host
  page.on("request", (request) => {
    const url = new URL(request.url())
    if (/^https?:$/.test(url.protocol) && url.host !== site) external.push(request.url())
  })
  await page.goto("/tools/edit-pdf")
  await page.getByLabel("Choose a PDF to edit").setInputFiles(await contract())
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
  expect((await PDFDocument.load(output.bytes)).getPageCount()).toBe(2)
  // No CDN engine, fonts or stamp manifests: everything the editor loads comes from this site.
  expect(external).toEqual([])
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
