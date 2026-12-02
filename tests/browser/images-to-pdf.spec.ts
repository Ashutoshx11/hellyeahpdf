import { readFile } from "node:fs/promises"
import { join } from "node:path"
import { expect, test, type Page } from "@playwright/test"
import { PDFDocument } from "pdf-lib"

const fixture = (name: string) => join(process.cwd(), "tests/fixtures/images", name)

async function createPdf(page: Page) {
  const pending = page.waitForEvent("download")
  await page.getByRole("button", { name: "Create PDF" }).click()
  const file = await pending
  return { name: file.suggestedFilename(), document: await PDFDocument.load(await readFile((await file.path())!)) }
}

test("converts every supported format in the worker, keeps order and EXIF rotation", async ({ page }) => {
  const errors: string[] = []
  page.on("pageerror", (error) => errors.push(error.message))
  await page.goto("/tools/images-to-pdf")
  await page.locator('main input[type="file"]').setInputFiles(["photo.jpg", "rotated-6.jpg", "logo.png", "photo.webp", "mirrored-2.jpg"].map(fixture))
  await expect(page.getByText(/5 images ·/)).toBeVisible()
  await page.getByRole("button", { name: "Move logo.png earlier" }).click()
  await page.getByRole("button", { name: "Fit image", exact: true }).click()
  await page.getByRole("button", { name: "None", exact: true }).click()

  const { name, document } = await createPdf(page)
  expect(name).toBe("images.pdf")
  const pages = document.getPages().map((item) => [Math.round(item.getWidth()), Math.round(item.getHeight()), item.getRotation().angle])
  // photo, logo (moved up), rotated photo (/Rotate 90), WebP decoded in the worker, mirrored JPEG decoded upright by the browser.
  expect(pages).toEqual([[45, 30, 0], [23, 38, 0], [45, 30, 90], [30, 15, 0], [45, 30, 0]])
  await expect(page.getByText("5 pages ·")).toBeVisible()
  expect(errors).toEqual([])
})

test("HEIC photos get an explanation instead of a failed conversion", async ({ page }) => {
  await page.goto("/tools/images-to-pdf")
  await page.locator('main input[type="file"]').setInputFiles(fixture("photo.heic"))
  await expect(page.getByText(/“photo.heic” is a HEIC photo/)).toBeVisible()
  await page.locator('main input[type="file"]').setInputFiles(fixture("photo.jpg"))
  const { name, document } = await createPdf(page)
  expect(name).toBe("photo.pdf")
  expect(document.getPageCount()).toBe(1)
})
