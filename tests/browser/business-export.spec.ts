import { readFile } from "node:fs/promises"
import { expect, test, type Page } from "./support/test"
import { PDFDocument } from "pdf-lib"

import { pageOperators } from "../document-runtime/fixtures.ts"

const hex = (text: string) => Buffer.from(text).toString("hex").toUpperCase()

async function downloadText(page: Page, click: () => Promise<void>) {
  const pending = page.waitForEvent("download")
  await click()
  const file = await pending
  const document = await PDFDocument.load(await readFile((await file.path())!))
  return { name: file.suggestedFilename(), text: document.getPages().map(pageOperators).join("\n") }
}

/** Fills the details an invoice can't be downloaded without, in the live invoice. */
async function fillRequired(page: Page) {
  const paper = page.locator("[data-live-invoice]")
  await paper.getByLabel("Business name").fill("Hell Yeah Traders")
  await paper.getByLabel("Seller GSTIN").fill("27AAPFU0939F1ZV")
  await paper.getByLabel("Business address line 1").fill("12 MG Road")
  await paper.getByLabel("Place of supply").selectOption("27")
  await paper.getByLabel("Item 1 description").fill("Printer paper")
}

test("invoice: edit, download, edit, download gives the latest values each time", async ({ page }) => {
  const errors: string[] = []
  page.on("pageerror", (error) => errors.push(error.message))
  await page.goto("/tools/gst-invoice")
  const customer = page.getByLabel("Customer name").first()
  const download = page.getByRole("button", { name: "Download", exact: true })

  await fillRequired(page)
  await customer.fill("Acme One")
  const first = await downloadText(page, () => download.click())
  expect(first.text).toContain(hex("Acme One"))

  await customer.fill("Bharat Two")
  await expect(download).toBeEnabled()
  const second = await downloadText(page, () => download.click())
  expect(second.text).toContain(hex("Bharat Two"))
  expect(second.text).not.toContain(hex("Acme One"))
  expect(second.name).toBe(first.name)
  expect(errors).toEqual([])
})

test("invoice: a blocked print tab falls back to a download instead of losing the PDF", async ({ page }) => {
  await page.addInitScript(() => { window.open = () => null })
  await page.goto("/tools/gst-invoice")
  await fillRequired(page)
  await page.getByLabel("Customer name").first().fill("Popup Blocked Ltd")
  await page.getByRole("button", { name: "Preview" }).first().click()
  const preview = page.getByRole("dialog", { name: "Invoice preview" })
  const result = await downloadText(page, () => preview.getByRole("button", { name: "Print" }).click())
  expect(result.text).toContain(hex("Popup Blocked Ltd"))
  await expect(page.getByText("Pop-ups are blocked, so the invoice PDF was downloaded instead")).toBeVisible()
})

test("invoice: a blank invoice isn't downloaded; Download names what's missing and goes to it", async ({ page }) => {
  let downloads = 0
  page.on("download", () => { downloads += 1 })
  await page.goto("/tools/gst-invoice")
  const paper = page.locator("[data-live-invoice]")
  await page.getByRole("button", { name: "Download", exact: true }).click()
  await expect(page.getByText("Add your business name, your GSTIN, your business address, the place of supply and at least one item before downloading.")).toBeVisible()
  await expect(paper.getByLabel("Business name")).toBeFocused()

  await paper.getByLabel("Business name").fill("Hell Yeah Traders")
  await paper.getByLabel("Seller GSTIN").fill("27AAPFU0939F1ZV")
  await paper.getByLabel("Business address line 1").fill("12 MG Road")
  await page.getByRole("button", { name: "Download", exact: true }).click()
  await expect(page.getByText("Add the place of supply and at least one item before downloading.")).toBeVisible()
  await expect(paper.getByLabel("Place of supply")).toBeFocused()
  expect(downloads).toBe(0)

  await paper.getByLabel("Place of supply").selectOption("27")
  await paper.getByLabel("Item 1 description").fill("Printer paper")
  const result = await downloadText(page, () => page.getByRole("button", { name: "Download", exact: true }).click())
  expect(result.text).toContain(hex("Hell Yeah Traders"))
})

test("POS: a completed sale downloads its receipt with the charged total", async ({ page }) => {
  await page.goto("/tools/pos-billing")
  await page.getByRole("button", { name: /Notebook A5/ }).first().click()
  const charge = page.getByRole("button", { name: /^Charge / })
  const total = (await charge.innerText()).replace(/[^0-9.]/g, "")
  await charge.click()
  await page.getByRole("button", { name: "Complete sale" }).click()
  await expect(page.getByText("Bill generated")).toBeVisible()
  const receipt = await downloadText(page, () => page.getByRole("button", { name: "Download", exact: true }).click())
  expect(receipt.text).toContain(hex("Notebook A5"))
  expect(receipt.text).toContain(hex(Number(total).toFixed(2)))
  // Notebook A5 is ₹89 with 12% GST included: taxable 79.46, then CGST and SGST of 4.77 each.
  for (const value of ["CGST", "SGST", "79.46", "4.77"]) expect(receipt.text).toContain(hex(value))
})
