import { expect, test, type Page } from "@playwright/test"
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

async function turnOn(page: Page) {
  await page.goto("/dashboard")
  await page.getByRole("button", { name: "Workspace settings" }).click()
  const ask = page.getByRole("switch", { name: "Ask for a file name when downloading" })
  await expect(ask).toHaveAttribute("aria-checked", "false")
  await ask.click()
  await expect(ask).toHaveAttribute("aria-checked", "true")
  await page.keyboard.press("Escape")
}

const dialog = (page: Page) => page.getByRole("dialog", { name: "Name your file" })
const rotate = (page: Page) => page.getByRole("button", { name: "Rotate & download", exact: true }).click()

test("by default the file downloads with the suggested name and nothing is asked", async ({ page }) => {
  await startRotate(page)
  const downloaded = page.waitForEvent("download")
  await rotate(page)
  expect((await downloaded).suggestedFilename()).toBe("scan-rotated.pdf")
  await expect(dialog(page)).toHaveCount(0)
})

test("with the setting on, the typed name is used and shows in Recent files", async ({ page }) => {
  await turnOn(page)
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

  await page.goto("/recent-files")
  await expect(page.getByRole("list", { name: "Recently downloaded files" })).toContainText("GST March return.pdf")
})

test("with the setting on, Escape downloads with the suggested name", async ({ page }) => {
  await turnOn(page)
  await startRotate(page)
  await rotate(page)
  await expect(dialog(page)).toBeVisible()
  const downloaded = page.waitForEvent("download")
  await page.keyboard.press("Escape")
  expect((await downloaded).suggestedFilename()).toBe("scan-rotated.pdf")
  await expect(dialog(page)).toHaveCount(0)
})

test("the setting survives a reload", async ({ page }) => {
  await turnOn(page)
  await page.reload()
  await page.getByRole("button", { name: "Workspace settings" }).click()
  await expect(page.getByRole("switch", { name: "Ask for a file name when downloading" })).toHaveAttribute("aria-checked", "true")
})
