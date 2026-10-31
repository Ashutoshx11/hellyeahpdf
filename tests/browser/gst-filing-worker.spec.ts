import { readFile } from "node:fs/promises"
import { expect, test, type Page } from "@playwright/test"
import JSZip from "jszip"
import { PDFDocument } from "pdf-lib"

async function fixture(name: string, pages: number) {
  const pdf = await PDFDocument.create()
  for (let index = 0; index < pages; index++) pdf.addPage([300 + index * 10, 500])
  return { name, mimeType: "application/pdf", buffer: Buffer.from(await pdf.save()) }
}

async function download(page: Page, button: ReturnType<Page["getByRole"]>) {
  const pending = page.waitForEvent("download")
  await button.click()
  const file = await pending
  return { name: file.suggestedFilename(), bytes: await readFile((await file.path())!) }
}

test("single filing prepares the chosen pages in the worker", async ({ page }) => {
  const errors: string[] = []
  page.on("pageerror", (error) => errors.push(error.message))
  await page.goto("/tools/gst-filing-prep")
  await page.locator('input[type="file"]').setInputFiles([await fixture("reply.pdf", 2), await fixture("annex.pdf", 1)])
  await expect(page.getByText("2 sources ready")).toBeVisible()
  await page.getByLabel("Pages to include").fill("3, 1")
  await page.getByRole("button", { name: "Prepare filing set" }).click()
  await expect(page.getByText("gst-filing-set-prepared.pdf")).toBeVisible()
  const output = await download(page, page.getByRole("button", { name: "Download PDF" }))
  expect(output.name).toBe("gst-filing-set-prepared.pdf")
  expect((await PDFDocument.load(output.bytes)).getPages().map((item) => item.getWidth())).toEqual([300, 300])
  expect(errors).toEqual([])
})

test("batch output downloads as one ZIP and a bad range is reported", async ({ page }) => {
  await page.goto("/tools/gst-filing-prep")
  await page.getByRole("button", { name: "Single filing" }).click()
  await page.locator('input[type="file"]').setInputFiles([await fixture("first.pdf", 1), await fixture("first.pdf", 2)])
  await page.getByLabel("Pages to include").fill("9")
  await page.getByRole("button", { name: "Prepare filing set" }).click()
  await expect(page.getByText("Page selection must stay between 1 and 3.")).toBeVisible()

  await page.getByRole("button", { name: "Batch" }).click()
  await page.getByRole("button", { name: "Prepare 2 PDFs" }).click()
  await expect(page.getByText("2 files", { exact: true })).toBeVisible()
  const output = await download(page, page.getByRole("button", { name: "Download ZIP" }))
  expect(output.name).toBe("gst-filing-ready.zip")
  expect(Object.keys((await JSZip.loadAsync(output.bytes)).files)).toEqual(["first-prepared.pdf", "first-prepared-2.pdf"])
})
