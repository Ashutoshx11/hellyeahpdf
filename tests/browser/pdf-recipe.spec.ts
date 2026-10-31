import { readFile } from "node:fs/promises"
import { expect, test, type Page } from "@playwright/test"
import JSZip from "jszip"
import { PDFDocument } from "pdf-lib"

async function fixture(name: string, pages: number, width = 300) {
  const pdf = await PDFDocument.create()
  for (let index = 0; index < pages; index++) pdf.addPage([width + index * 10, 500])
  return { name, mimeType: "application/pdf", buffer: Buffer.from(await pdf.save()) }
}

async function download(page: Page, click: () => Promise<void>) {
  const pending = page.waitForEvent("download")
  await click()
  const file = await pending
  return { name: file.suggestedFilename(), bytes: await readFile((await file.path())!) }
}

test("combine recipe merges, runs each step in the worker and downloads the result", async ({ page }) => {
  const errors: string[] = []
  page.on("pageerror", (error) => errors.push(error.message))
  await page.goto("/tools/workflow-builder")
  await page.getByLabel("Recipe name").fill("Tax pack")
  await page.locator('input[type="file"]').setInputFiles([await fixture("a.pdf", 2, 200), await fixture("b.pdf", 1, 400)])
  await expect(page.getByText("Combine PDFs")).toBeVisible()
  await page.getByRole("button", { name: "180°" }).click()

  const output = await download(page, () => page.getByRole("button", { name: "Run recipe" }).click())
  expect(output.name).toBe("tax-pack.pdf")
  const document = await PDFDocument.load(output.bytes)
  expect(document.getPages().map((item) => [item.getWidth(), item.getRotation().angle])).toEqual([[200, 180], [210, 180], [400, 180]])
  await expect(page.locator('[data-step-status="completed"]')).toHaveCount(3)
  await expect(page.getByText("1 of 1 finished")).toBeVisible()
  expect(errors).toEqual([])
})

test("each mode reports the failing file and still downloads the others", async ({ page }) => {
  await page.goto("/tools/workflow-builder")
  await page.getByLabel("Recipe name").fill("Reverse")
  await page.getByRole("button", { name: "Each PDF" }).click()
  await page.getByRole("button", { name: "Remove Optimize" }).click()
  await page.getByRole("button", { name: /^Choose page order/ }).click()
  await page.getByLabel("Page order", { exact: true }).fill("3-1")
  await page.locator('input[type="file"]').setInputFiles([await fixture("long.pdf", 3), await fixture("short.pdf", 1), await fixture("other.pdf", 3)])
  await page.getByRole("button", { name: "Run recipe" }).click()

  await expect(page.getByText("2 of 3 finished · 1 needs attention")).toBeVisible()
  await expect(page.getByText(/short.pdf: Choose page order failed — Page selection must stay between 1 and 1/)).toBeVisible()
  const zip = await download(page, () => page.getByRole("button", { name: "Download 2 PDFs (ZIP)" }).click())
  expect(zip.name).toBe("reverse.zip")
  expect(Object.keys((await JSZip.loadAsync(zip.bytes)).files)).toEqual(["long-reverse.pdf", "other-reverse.pdf"])
})

test("recipes save and load, and the scan tab keeps its own recipes", async ({ page }) => {
  await page.goto("/tools/workflow-builder")
  await page.getByLabel("Recipe name").fill("Saved one")
  await page.getByRole("button", { name: "Pages per sheet" }).click()
  await page.getByRole("button", { name: "Save recipe" }).click()
  await expect(page.getByText("Saved “Saved one” on this device.")).toBeVisible()

  await page.reload()
  await page.getByRole("button", { name: /^Saved one/ }).click()
  await expect(page.getByLabel("Recipe name")).toHaveValue("Saved one")
  await expect(page.locator("[data-step-status]").getByText("Pages per sheet", { exact: true })).toBeVisible()

  await page.getByRole("tab", { name: "Scan recipe" }).click()
  await page.getByRole("button", { name: "Save", exact: true }).click()
  const stored = await page.evaluate(() => [localStorage.getItem("hell-yeah-pdf-workflows"), localStorage.getItem("hell-yeah-pdf-pdf-recipes")])
  expect(JSON.parse(stored[0]!)[0].steps).toEqual(["capture", "rotate", "export"])
  expect(JSON.parse(stored[1]!).map((item: { name: string }) => item.name)).toEqual(["Saved one"])
})
