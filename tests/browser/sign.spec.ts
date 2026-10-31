import { readFile } from "node:fs/promises"
import { expect, test, type Page } from "@playwright/test"
import { PDFDict, PDFDocument, PDFName, StandardFonts } from "pdf-lib"

async function contract(pages: number) {
  const pdf = await PDFDocument.create()
  const font = await pdf.embedFont(StandardFonts.Helvetica)
  for (let index = 0; index < pages; index++) pdf.addPage([600, 800]).drawText(`Agreement page ${index + 1}`, { x: 40, y: 740, size: 18, font })
  return { name: "agreement.pdf", mimeType: "application/pdf", buffer: Buffer.from(await pdf.save()) }
}

/** How many pictures each page draws. */
function picturesPerPage(document: PDFDocument) {
  return document.getPages().map((page) => {
    const objects = page.node.Resources()?.lookupMaybe(PDFName.of("XObject"), PDFDict)
    return objects ? objects.keys().length : 0
  })
}

const errors = new WeakMap<Page, string[]>()
test.beforeEach(({ page }) => {
  const list: string[] = []
  errors.set(page, list)
  page.on("pageerror", (error) => list.push(error.message))
})
test.afterEach(async ({ page }) => expect(errors.get(page)).toEqual([]))

test("type a signature, place it, copy it to every page and download the signed PDF", async ({ page }) => {
  const external: string[] = []
  page.on("request", (request) => { const url = request.url(); if (!/^(http:\/\/(127\.0\.0\.1|localhost)|blob:|data:)/.test(url)) external.push(url) })
  await page.goto("/tools/sign-pdf")
  await page.getByLabel("Choose a PDF to sign").setInputFiles(await contract(2))
  await expect(page.getByText("Page 1 of 2")).toBeVisible()

  await page.getByLabel("Your name").fill("Asha Rao")
  await page.getByRole("button", { name: "Use this signature" }).click()
  await expect(page.getByRole("button", { name: "Signature 1", exact: true })).toHaveAttribute("aria-pressed", "true")

  // Click near the bottom right of the page to place it there, then drag it a little to the left.
  await expect(page.locator('[data-page-ready="true"]')).toBeVisible()
  const canvas = page.locator('canvas[aria-label="Page 1"]')
  const box = (await canvas.boundingBox())!
  await page.mouse.click(box.x + box.width * 0.7, box.y + box.height * 0.85)
  const placed = page.getByRole("group", { name: "Placed signature" })
  await expect(placed).toHaveCount(1)
  const before = (await placed.boundingBox())!
  await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2)
  await page.mouse.down()
  await page.mouse.move(before.x + before.width / 2 - 60, before.y + before.height / 2, { steps: 5 })
  await page.mouse.up()
  expect(Math.round((await placed.boundingBox())!.x)).toBe(Math.round(before.x - 60))

  await page.getByRole("button", { name: "Copy to every page" }).click()
  await expect(page.getByText("2 signatures on 2 pages")).toBeVisible()

  const pending = page.waitForEvent("download")
  await page.getByRole("button", { name: "Sign & download" }).click()
  const file = await pending
  expect(file.suggestedFilename()).toBe("agreement-signed.pdf")
  expect(picturesPerPage(await PDFDocument.load(await readFile((await file.path())!)))).toEqual([1, 1])
  expect(external).toEqual([])

  // The signature, its placements and the file come back after a reload.
  await page.reload()
  await expect(page.getByText("2 signatures on 2 pages")).toBeVisible()
  await expect(page.getByRole("button", { name: "Signature 1", exact: true })).toBeVisible()
})

test("a drawn signature is trimmed to its ink and can be placed", async ({ page }) => {
  await page.goto("/tools/sign-pdf")
  await page.getByLabel("Choose a PDF to sign").setInputFiles(await contract(1))
  await page.getByRole("tab", { name: "Draw" }).click()
  await page.getByRole("button", { name: "Use this signature" }).click()
  await expect(page.getByText("Draw your signature in the box first.")).toBeVisible()

  const pad = (await page.getByLabel("Draw your signature").boundingBox())!
  await page.mouse.move(pad.x + 30, pad.y + 70)
  await page.mouse.down()
  for (let step = 1; step <= 12; step++) await page.mouse.move(pad.x + 30 + step * 15, pad.y + 70 + Math.sin(step) * 20)
  await page.mouse.up()
  await page.getByRole("button", { name: "Use this signature" }).click()
  await expect(page.getByRole("button", { name: "Signature 1", exact: true })).toBeVisible()
  // Trimmed to the stroke: much wider than tall, unlike the 3:1 pad.
  const size = await page.getByRole("button", { name: "Signature 1", exact: true }).locator("img").evaluate((image: HTMLImageElement) => [image.naturalWidth, image.naturalHeight])
  expect(size[0] / size[1]).toBeGreaterThan(3)

  await expect(page.locator('[data-page-ready="true"]')).toBeVisible()
  const canvas = (await page.locator('canvas[aria-label="Page 1"]').boundingBox())!
  await page.mouse.click(canvas.x + canvas.width / 2, canvas.y + canvas.height / 2)
  await expect(page.getByText("1 signature on 1 page")).toBeVisible()
})
