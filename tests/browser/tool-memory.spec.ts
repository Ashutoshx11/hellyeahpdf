import { join } from "node:path"
import { expect, test, type Page } from "@playwright/test"
import { PDFDocument } from "pdf-lib"

async function pdf(name: string, pages: number) {
  const document = await PDFDocument.create()
  for (let index = 0; index < pages; index++) document.addPage([200 + index, 300])
  return { name, mimeType: "application/pdf", buffer: Buffer.from(await document.save()) }
}

/** Leaves for the dashboard inside the app, then comes back the way a user would, with Back. */
async function stepAwayAndBack(page: Page, path: string) {
  await page.getByRole("link", { name: "Dashboard", exact: true }).click()
  await expect(page).toHaveURL(/\/dashboard$/)
  await page.goBack()
  await expect(page).toHaveURL(new RegExp(`${path}$`))
}

const errors = new WeakMap<Page, string[]>()
test.beforeEach(({ page }) => {
  const list: string[] = []
  errors.set(page, list)
  page.on("pageerror", (error) => list.push(error.message))
})
test.afterEach(async ({ page }) => expect(errors.get(page)).toEqual([]))

test("merge keeps its files and order after visiting another page", async ({ page }) => {
  await page.goto("/tools/merge-pdfs")
  await page.locator('input[type="file"]').setInputFiles([await pdf("first.pdf", 1), await pdf("second.pdf", 2)])
  await expect(page.getByText(/2 files · 3 pages/)).toBeVisible()
  await stepAwayAndBack(page, "/tools/merge-pdfs")
  await expect(page.getByText(/2 files · 3 pages/)).toBeVisible()
  await expect(page.getByRole("button", { name: "Preview file 1: first.pdf" })).toBeVisible()
})

test("each page tool remembers its own files and settings", async ({ page }) => {
  await page.goto("/tools/split-pdf")
  await page.locator('input[type="file"]').setInputFiles(await pdf("report.pdf", 3))
  await expect(page.getByText(/1 file · 3 pages/)).toBeVisible()
  await stepAwayAndBack(page, "/tools/split-pdf")
  await expect(page.getByText(/1 file · 3 pages/)).toBeVisible()

  // A different page tool starts empty rather than borrowing Split's file.
  await page.goto("/tools/flip-mirror")
  await expect(page.getByText(/1 file · 3 pages/)).toHaveCount(0)
})

test("images to PDF keeps its pictures and thumbnails", async ({ page }) => {
  await page.goto("/tools/images-to-pdf")
  await page.locator('input[type="file"]').setInputFiles(["photo.jpg", "logo.png"].map((name) => join(process.cwd(), "tests/fixtures/images", name)))
  await expect(page.getByRole("button", { name: "Move logo.png earlier" })).toBeVisible()
  await stepAwayAndBack(page, "/tools/images-to-pdf")
  await expect(page.getByRole("button", { name: "Move logo.png earlier" })).toBeVisible()
  // The thumbnails still load: their object URLs weren't revoked when the page was left.
  const loaded = await page.locator("img[src^='blob:']").evaluateAll((images) => images.map((image) => (image as HTMLImageElement).naturalWidth > 0))
  expect(loaded.length).toBeGreaterThan(0)
  expect(loaded.every(Boolean)).toBe(true)
})

test("protect keeps the file and limits but never the passwords", async ({ page }) => {
  await page.goto("/tools/protect-pdf")
  await page.locator('input[type="file"]').setInputFiles(await pdf("contract.pdf", 2))
  await expect(page.getByText("2 pages")).toBeVisible()
  await page.getByLabel("Password to open").fill("correct horse")
  await stepAwayAndBack(page, "/tools/protect-pdf")
  await expect(page.getByText("contract.pdf")).toBeVisible()
  await expect(page.getByLabel("Password to open")).toHaveValue("")
})

test("a reload starts every tool fresh", async ({ page }) => {
  await page.goto("/tools/merge-pdfs")
  await page.locator('input[type="file"]').setInputFiles([await pdf("first.pdf", 1), await pdf("second.pdf", 1)])
  await expect(page.getByText("second.pdf").first()).toBeVisible()
  await page.reload()
  await expect(page.getByText("second.pdf")).toHaveCount(0)
})
