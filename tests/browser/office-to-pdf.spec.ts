import { readFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { expect, test } from "@playwright/test"
import { Document, HeadingLevel, Packer, Paragraph } from "docx"

async function wordFile() {
  const document = new Document({ sections: [{ children: [
    new Paragraph({ text: "Hello from Word", heading: HeadingLevel.HEADING_1 }),
    new Paragraph("Converted by LibreOffice on this device."),
  ] }] })
  return { name: "letter.docx", mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", buffer: await Packer.toBuffer(document) }
}

async function pdfText(bytes: Uint8Array) {
  const load = createRequire(join(process.cwd(), "package.json"))
  const pdfjs = await import(pathToFileURL(load.resolve("pdfjs-dist/legacy/build/pdf.mjs")).href)
  const document = await pdfjs.getDocument({ data: bytes.slice(), useWorkerFetch: false, isEvalSupported: false }).promise
  const content = await (await document.getPage(1)).getTextContent()
  return { pages: document.numPages, text: content.items.map((item: { str?: string }) => item.str ?? "").join(" ") }
}

test("a Word document becomes a PDF with LibreOffice in the browser", async ({ page }) => {
  // A normal run takes seconds; the budget allows for one engine restart after a hang (75 s + reload + retry).
  test.setTimeout(420_000)
  const errors: string[] = []
  page.on("pageerror", (error) => errors.push(error.message))
  // Arrive the way users do, through an in-app link: the page reloads once to turn on isolation.
  await page.goto("/tools/create-convert-pdf")
  await page.getByRole("link", { name: /Office to PDF/ }).first().click()
  // The check can land mid-reload, which destroys its context; that counts as not isolated yet.
  await expect.poll(() => page.evaluate(() => globalThis.crossOriginIsolated).catch(() => false), { timeout: 30_000 }).toBe(true)

  await page.getByLabel("Choose documents to convert").setInputFiles(await wordFile())
  await page.getByRole("button", { name: "Convert to PDF" }).click()
  await expect(page.locator('[data-office-status="done"]')).toHaveCount(1, { timeout: 360_000 })
  await expect(page.locator('[data-office-status="done"]')).toContainText("1 page")

  const pending = page.waitForEvent("download")
  // The side panel button (the file row has an icon button with the same name).
  await page.getByRole("button", { name: "Download letter.pdf" }).last().click()
  const file = await pending
  const { pages, text } = await pdfText(new Uint8Array(await readFile((await file.path())!)))
  expect(pages).toBe(1)
  expect(text).toContain("Hello from Word")
  expect(text).toContain("Converted by LibreOffice on this device.")
  expect(errors).toEqual([])
})

test("isolation headers are limited to the converter", async ({ request }) => {
  const converter = await request.get("/tools/office-to-pdf")
  expect(converter.headers()["cross-origin-embedder-policy"]).toBe("require-corp")
  expect(converter.headers()["cross-origin-opener-policy"]).toBe("same-origin")
  const invoice = await request.get("/tools/gst-invoice")
  expect(invoice.headers()["cross-origin-embedder-policy"]).toBeUndefined()
  expect(invoice.headers()["cross-origin-opener-policy"]).toBeUndefined()
})
