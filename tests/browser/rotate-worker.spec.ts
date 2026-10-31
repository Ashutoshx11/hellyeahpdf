import { readFile } from "node:fs/promises"
import { expect, test } from "@playwright/test"
import { degrees, PDFDocument } from "pdf-lib"

async function fixture(rotation = 0) {
  const pdf = await PDFDocument.create()
  for (let index = 0; index < 3; index++) pdf.addPage([300 + index * 10, 500]).setRotation(degrees(rotation))
  return Buffer.from(await pdf.save())
}

test("rotate runs in the PDF worker and can download again after changing the angle", async ({ page }) => {
  const errors: string[] = []
  page.on("pageerror", (error) => errors.push(error.message))
  await page.addInitScript(() => {
    const NativeWorker = window.Worker
    ;(window as unknown as { __rotateWorkers: number }).__rotateWorkers = 0
    window.Worker = class extends NativeWorker {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options)
        if (options?.name === "hell-yeah-pdf") (window as unknown as { __rotateWorkers: number }).__rotateWorkers++
      }
    }
  })
  await page.goto("/tools/rotate-pdf")
  await page.locator('input[type="file"]').setInputFiles({ name: "scan.pdf", mimeType: "application/pdf", buffer: await fixture(90) })
  await expect(page.getByText(/1 file · 3 pages/)).toBeVisible()

  for (const [angle, expected] of [["90°", 180], ["270°", 0]] as const) {
    await page.getByRole("button", { name: angle, exact: true }).click()
    const download = page.waitForEvent("download")
    await page.getByRole("button", { name: "Rotate & download" }).click()
    const file = await download
    expect(file.suggestedFilename()).toBe("scan-rotated.pdf")
    const output = await PDFDocument.load(await readFile((await file.path())!))
    expect(output.getPages().map((item) => item.getRotation().angle)).toEqual([expected, expected, expected])
    expect(output.getPages().map((item) => item.getWidth())).toEqual([300, 310, 320])
    await expect(page.getByText(`3 pages rotated ${angle}`)).toBeVisible()
  }

  // One worker reads the file, then one per rotate job.
  expect(await page.evaluate(() => (window as unknown as { __rotateWorkers: number }).__rotateWorkers)).toBe(3)
  expect(errors).toEqual([])
})
