import { expect, test, type Page } from "./support/test"
import { PDFDocument } from "pdf-lib"

async function scan() {
  const pdf = await PDFDocument.create()
  pdf.addPage([200, 300])
  return { name: "scan.pdf", mimeType: "application/pdf", buffer: Buffer.from(await pdf.save()) }
}

async function startRotate(page: Page) {
  await page.goto("/tools/rotate-pdf")
  await page.getByLabel("Choose a PDF to rotate", { exact: true }).setInputFiles(await scan())
  await expect(page.getByRole("button", { name: "Rotate & download", exact: true })).toBeEnabled()
}

// The other specs run with naming switched off; these check the real default.
test.use({ storageState: { cookies: [], origins: [] } })

async function switchOff(page: Page) {
  await page.goto("/dashboard")
  await page.getByRole("button", { name: "Workspace settings" }).click()
  const ask = page.getByRole("switch", { name: "Ask for a file name when downloading" })
  await expect(ask).toHaveAttribute("aria-checked", "true")
  await ask.click()
  await expect(ask).toHaveAttribute("aria-checked", "false")
  await page.keyboard.press("Escape")
}

const dialog = (page: Page) => page.getByRole("dialog", { name: "Name your file" })
const rotate = (page: Page) => page.getByRole("button", { name: "Rotate & download", exact: true }).click()

test("by default the typed name is used and shows in Recent files", async ({ page }) => {
  await startRotate(page)
  await rotate(page)
  const input = dialog(page).getByRole("textbox", { name: "File name" })
  await expect(input).toBeFocused()
  expect(await input.evaluate((element: HTMLInputElement) => element.value.slice(element.selectionStart!, element.selectionEnd!))).toBe("scan-rotated")
  await expect(dialog(page)).toContainText(".pdf")

  const downloaded = page.waitForEvent("download")
  await input.fill("GST March return")
  await page.keyboard.press("Enter")
  expect((await downloaded).suggestedFilename()).toBe("GST March return.pdf")
  await expect(dialog(page)).toHaveCount(0)
  // A toast confirms it, with the name it was saved under.
  await expect(page.getByText("Downloaded", { exact: true })).toBeVisible()
  await expect(page.getByText(/^GST March return\.pdf · /)).toBeVisible()

  await page.goto("/recent-files")
  await expect(page.getByRole("list", { name: "Recently downloaded files" })).toContainText("GST March return.pdf")
})

test("Escape downloads with the suggested name", async ({ page }) => {
  await startRotate(page)
  await rotate(page)
  await expect(dialog(page)).toBeVisible()
  const downloaded = page.waitForEvent("download")
  await page.keyboard.press("Escape")
  expect((await downloaded).suggestedFilename()).toBe("scan-rotated.pdf")
  await expect(dialog(page)).toHaveCount(0)
})

test("switched off, files download with the suggested name and nothing is asked, even after a reload", async ({ page }) => {
  await switchOff(page)
  await page.reload()
  await startRotate(page)
  const downloaded = page.waitForEvent("download")
  await rotate(page)
  expect((await downloaded).suggestedFilename()).toBe("scan-rotated.pdf")
  await expect(dialog(page)).toHaveCount(0)
})
