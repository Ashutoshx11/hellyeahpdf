import { readFile } from "node:fs/promises"
import { expect, test, type Page } from "@playwright/test"
import { PDFDocument } from "pdf-lib"

async function download(page: Page, action: () => Promise<void>) {
  const pending = page.waitForEvent("download")
  await action()
  const file = await pending
  return { name: file.suggestedFilename(), bytes: await readFile((await file.path())!) }
}

const errors = new WeakMap<Page, string[]>()
test.beforeEach(({ page }) => {
  const list: string[] = []
  errors.set(page, list)
  page.on("pageerror", (error) => list.push(error.message))
})
test.afterEach(async ({ page }) => expect(errors.get(page)).toEqual([]))

test("Text to PDF lays out typed text, including ₹", async ({ page }) => {
  await page.goto("/tools/text-to-pdf")
  await expect(page.getByRole("button", { name: "Create PDF" })).toBeDisabled()
  await page.getByLabel("Text to turn into a PDF").fill(`Invoice notes\n\nTotal due: ₹ 12,400\nСпасибо\n${"A long line that has to wrap across the page. ".repeat(30)}`)
  await page.getByLabel("Title").fill("Invoice notes")
  await page.getByRole("button", { name: "Letter" }).click()
  const output = await download(page, () => page.getByRole("button", { name: "Create PDF" }).click())
  expect(output.name).toBe("invoice-notes.pdf")
  const document = await PDFDocument.load(output.bytes)
  expect(document.getTitle()).toBe("Invoice notes")
  expect(document.getPage(0).getSize()).toEqual({ width: 612, height: 792 })
  await expect(page.getByText(/1 page in invoice-notes\.pdf/)).toBeVisible()
})

test("Text to PDF opens a .txt file", async ({ page }) => {
  await page.goto("/tools/text-to-pdf")
  await page.getByLabel("Open a text file").setInputFiles({ name: "readme.txt", mimeType: "text/plain", buffer: Buffer.from("Hello from a file\nSecond line") })
  await expect(page.getByLabel("Text to turn into a PDF")).toHaveValue("Hello from a file\nSecond line")
  await expect(page.getByLabel("Title")).toHaveValue("readme")
})

test("Edit Metadata shows the current details, saves changes and can remove everything", async ({ page }) => {
  const source = await PDFDocument.create()
  source.addPage()
  source.setTitle("Draft v3")
  source.setAuthor("Old Author")
  await page.goto("/tools/edit-metadata")
  await page.getByLabel("Choose a PDF").setInputFiles({ name: "lease.pdf", mimeType: "application/pdf", buffer: Buffer.from(await source.save()) })
  await expect(page.getByRole("textbox", { name: /^Title/ })).toHaveValue("Draft v3")
  await expect(page.getByRole("textbox", { name: /^Author/ })).toHaveValue("Old Author")
  await expect(page.getByRole("button", { name: "Save details" })).toBeDisabled()

  await page.getByRole("textbox", { name: /^Title/ }).fill("Lease – final")
  await page.getByRole("textbox", { name: /^Author/ }).fill("")
  const saved = await download(page, () => page.getByRole("button", { name: "Save details" }).click())
  const updated = await PDFDocument.load(saved.bytes, { updateMetadata: false })
  expect([updated.getTitle(), updated.getAuthor()]).toEqual(["Lease – final", undefined])

  const cleared = await download(page, () => page.getByRole("button", { name: "Remove all metadata" }).click())
  expect(cleared.name).toBe("lease-no-metadata.pdf")
  const bare = await PDFDocument.load(cleared.bytes, { updateMetadata: false })
  expect([bare.getTitle(), bare.getCreationDate()]).toEqual([undefined, undefined])
  await expect(page.getByText("All metadata removed in lease-no-metadata.pdf")).toBeVisible()
})
