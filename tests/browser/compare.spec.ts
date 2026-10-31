import { readFile } from "node:fs/promises"
import { expect, test, type Page } from "@playwright/test"
import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, StandardFonts, rgb } from "pdf-lib"

/** A two-page contract; `revised` changes words on page 1 and the logo colour on page 2. */
async function contract(name: string, revised: boolean) {
  const pdf = await PDFDocument.create()
  const font = await pdf.embedFont(StandardFonts.Helvetica)
  const first = pdf.addPage([400, 500])
  const lines = revised
    ? ["Services agreement", "Payment is due within 45 days of invoice.", "Fees apply."]
    : ["Services agreement", "Payment is due within 30 days of invoice.", "Late fees apply."]
  lines.forEach((line, index) => first.drawText(line, { x: 30, y: 440 - index * 30, size: 14, font }))
  const second = pdf.addPage([400, 500])
  second.drawText("Signed by both parties", { x: 30, y: 440, size: 14, font })
  second.drawRectangle({ x: 30, y: 200, width: 120, height: 120, color: revised ? rgb(0.1, 0.4, 0.9) : rgb(0.9, 0.3, 0.1) })
  return { name, mimeType: "application/pdf", buffer: Buffer.from(await pdf.save()) }
}

const errors = new WeakMap<Page, string[]>()
test.beforeEach(({ page }) => {
  const list: string[] = []
  errors.set(page, list)
  page.on("pageerror", (error) => list.push(error.message))
})
test.afterEach(async ({ page }) => expect(errors.get(page)).toEqual([]))

test("compare finds changed words and a changed picture, marks them, and exports a marked-up copy", async ({ page }) => {
  await page.goto("/tools/compare-pdfs")
  await page.getByLabel("Choose the original PDF").setInputFiles(await contract("contract-v1.pdf", false))
  await page.getByLabel("Choose the revised PDF").setInputFiles(await contract("contract-v2.pdf", true))

  await expect(page.getByText("2 changes to the text · 1 page looks different")).toBeVisible({ timeout: 30_000 })
  const differences = page.getByRole("list", { name: "Differences" })
  await expect(differences).toContainText("Page 1 Changed “30” to “45”")
  await expect(differences).toContainText("Page 1 Changed “Late fees” to “Fees”")
  await expect(differences).toContainText("Page 2 Pictures, drawings or layout look different")

  // Removed words are marked on the original, new words on the revision.
  await expect(page.locator('[data-compare-side="original"] [data-compare-mark="removed"]')).toHaveCount(2)
  await expect(page.locator('[data-compare-side="revised"] [data-compare-mark="added"]')).toHaveCount(2)

  const pending = page.waitForEvent("download")
  await page.getByRole("button", { name: "Download marked-up copy" }).click()
  const file = await pending
  expect(file.suggestedFilename()).toBe("contract-v2-changes.pdf")
  const marked = await PDFDocument.load(await readFile((await file.path())!))
  const annotations = marked.getPage(0).node.lookup(PDFName.of("Annots"), PDFArray).asArray().map((reference) => marked.context.lookup(reference, PDFDict))
  expect(annotations.map((annotation) => [annotation.get(PDFName.of("Subtype"))?.toString(), annotation.lookup(PDFName.of("Contents"), PDFHexString).decodeText()])).toEqual([
    ["/Highlight", "Changed “30” to “45”"],
    ["/Highlight", "Changed “Late fees” to “Fees”"],
  ])

  // Both files come back after a reload, and are compared again.
  await page.reload()
  await expect(page.getByText("2 changes to the text · 1 page looks different")).toBeVisible({ timeout: 30_000 })
})

test("identical files have no differences", async ({ page }) => {
  await page.goto("/tools/compare-pdfs")
  await page.getByLabel("Choose the original PDF").setInputFiles(await contract("a.pdf", false))
  await page.getByLabel("Choose the revised PDF").setInputFiles(await contract("b.pdf", false))
  await expect(page.getByText("No differences found.")).toBeVisible({ timeout: 30_000 })
  await expect(page.getByRole("button", { name: "Download marked-up copy" })).toBeDisabled()
})

test("an added blank page is reported; removals with no text left to note them on can't be exported", async ({ page }) => {
  const withBlank = await PDFDocument.load((await contract("longer.pdf", false)).buffer)
  withBlank.addPage([400, 500])
  await page.goto("/tools/compare-pdfs")
  await page.getByLabel("Choose the original PDF").setInputFiles(await contract("a.pdf", false))
  await page.getByLabel("Choose the revised PDF").setInputFiles({ name: "longer.pdf", mimeType: "application/pdf", buffer: Buffer.from(await withBlank.save()) })
  await expect(page.getByText("1 page in only one file")).toBeVisible({ timeout: 30_000 })
  await expect(page.getByRole("list", { name: "Differences" })).toContainText("Page 3 Page only in the revision")

  // A revision with no text at all: every word is a removal, with nothing to hang a note on.
  const empty = await PDFDocument.create()
  empty.addPage([400, 500])
  empty.addPage([400, 500])
  await page.getByLabel("Choose the revised PDF").setInputFiles({ name: "empty.pdf", mimeType: "application/pdf", buffer: Buffer.from(await empty.save()) })
  await expect(page.getByText(/changes? to the text/)).toBeVisible({ timeout: 30_000 })
  await expect(page.getByRole("button", { name: "Download marked-up copy" })).toBeDisabled()
})
