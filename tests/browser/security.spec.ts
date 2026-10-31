import { readFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { join } from "node:path"
import { expect, test, type Page } from "@playwright/test"
import JSZip from "jszip"
import { PDFDocument } from "pdf-lib"

// Playwright runs specs as CommonJS (no import.meta), so qpdf is loaded here rather than via the Node test helper.
const load = createRequire(join(process.cwd(), "package.json"))
const qpdfWasm = load.resolve("@neslinesli93/qpdf-wasm/dist/qpdf.wasm")
type Qpdf = { callMain: (args: string[]) => number; FS: { writeFile: (path: string, data: Uint8Array) => void; readFile: (path: string) => Uint8Array } }

async function lockedPdf(name: string, userPassword: string, pages = 2) {
  const qpdf: Qpdf = await load("@neslinesli93/qpdf-wasm")({ locateFile: () => qpdfWasm, noInitialRun: true })
  const plain = await PDFDocument.create()
  for (let index = 0; index < pages; index++) plain.addPage([300 + index * 10, 400])
  qpdf.FS.writeFile("/plain.pdf", await plain.save())
  const exitCode = process.exitCode
  try { qpdf.callMain(["--encrypt", userPassword, "owner", "256", "--", "/plain.pdf", "/locked.pdf"]) } catch { /* exit status */ } finally { process.exitCode = exitCode }
  return { name, mimeType: "application/pdf", buffer: Buffer.from(qpdf.FS.readFile("/locked.pdf")) }
}

async function plainPdf(name: string, pages: number) {
  const pdf = await PDFDocument.create()
  for (let index = 0; index < pages; index++) pdf.addPage([200, 400])
  return { name, mimeType: "application/pdf", buffer: Buffer.from(await pdf.save()) }
}

async function download(page: Page, click: () => Promise<void>) {
  const pending = page.waitForEvent("download")
  await click()
  const file = await pending
  return { name: file.suggestedFilename(), bytes: await readFile((await file.path())!) }
}

const dialog = (page: Page) => page.getByRole("dialog", { name: "Enter the password" })

const pageErrors = new WeakMap<Page, string[]>()

test.beforeEach(async ({ page }) => {
  const errors: string[] = []
  pageErrors.set(page, errors)
  page.on("pageerror", (error) => errors.push(error.message))
})

test.afterEach(async ({ page }) => {
  expect(pageErrors.get(page)).toEqual([])
})

test("Unlock PDF opens restriction-only files silently and asks for real passwords", async ({ page }) => {
  await page.goto("/tools/unlock-pdf")
  await page.locator('input[type="file"]').setInputFiles([await lockedPdf("bank.pdf", ""), await lockedPdf("salary.pdf", "s3cret", 3), await plainPdf("plain.pdf", 1)])

  await expect(dialog(page)).toContainText("“salary.pdf” is password-protected.")
  await dialog(page).getByPlaceholder("PDF password").fill("wrong")
  await dialog(page).getByRole("button", { name: "Unlock" }).click()
  await expect(dialog(page).getByRole("alert")).toHaveText("That password didn’t work. Check it and try again.")
  await dialog(page).getByPlaceholder("PDF password").fill("s3cret")
  await dialog(page).getByRole("button", { name: "Unlock" }).click()

  await expect(page.locator('[data-unlock-status="unlocked"]')).toHaveCount(2)
  await expect(page.locator('[data-unlock-status="not-locked"]')).toContainText("Wasn’t locked")
  const zip = await download(page, () => page.getByRole("button", { name: "Download 2 PDFs (ZIP)" }).click())
  const files = (await JSZip.loadAsync(zip.bytes)).files
  expect(Object.keys(files)).toEqual(["bank-unlocked.pdf", "salary-unlocked.pdf"])
  expect((await PDFDocument.load(await files["salary-unlocked.pdf"].async("uint8array"))).getPageCount()).toBe(3)
})

test("page tools unlock on add, and skipping leaves the file out", async ({ page }) => {
  await page.goto("/tools/rotate-pdf")
  await page.locator('input[type="file"]').setInputFiles(await lockedPdf("notice.pdf", "pw"))
  await dialog(page).getByRole("button", { name: "Skip this file" }).click()
  await expect(page.getByText("Left out “notice.pdf” (no password).")).toBeVisible()

  await page.locator('input[type="file"]').setInputFiles(await lockedPdf("notice.pdf", "pw"))
  await dialog(page).getByPlaceholder("PDF password").fill("pw")
  await dialog(page).getByPlaceholder("PDF password").press("Enter")
  await expect(page.getByText("Unlocked “notice.pdf”.")).toBeVisible()
  await expect(page.getByText(/1 file · 2 pages/)).toBeVisible()
  const output = await download(page, () => page.getByRole("button", { name: "Rotate & download" }).click())
  expect(output.name).toBe("notice-rotated.pdf")
  expect((await PDFDocument.load(output.bytes)).getPages().map((item) => item.getRotation().angle)).toEqual([90, 90])
})

test("merge unlocks a locked source in place and merges it in order", async ({ page }) => {
  await page.goto("/tools/merge-pdfs")
  await page.locator('input[type="file"]').setInputFiles([await plainPdf("first.pdf", 1), await lockedPdf("second.pdf", "pw", 2)])
  await dialog(page).getByPlaceholder("PDF password").fill("pw")
  await dialog(page).getByRole("button", { name: "Unlock" }).click()
  await expect(page.getByText("Unlocked locally. Arrange the files, then merge.")).toBeVisible()
  const merged = await download(page, () => page.getByRole("button", { name: /^Merge/ }).first().click())
  expect((await PDFDocument.load(merged.bytes)).getPages().map((item) => item.getWidth())).toEqual([200, 300, 310])
})

test("workflow inputs unlock files when they are added", async ({ page }) => {
  await page.goto("/tools/workflow-builder")
  await page.locator('.react-flow__node:has([data-node-kind="input-pdf"])').click()
  await page.getByLabel("Add PDFs").setInputFiles([await lockedPdf("restricted.pdf", ""), await lockedPdf("protected.pdf", "pw", 3)])
  await dialog(page).getByPlaceholder("PDF password").fill("pw")
  await dialog(page).getByRole("button", { name: "Unlock" }).click()
  await expect(page.getByText("Unlocked “restricted.pdf”, “protected.pdf”.")).toBeVisible()
  await expect(page.locator('.react-flow__node:has([data-node-kind="input-pdf"])')).toContainText("2 PDFs")

  const merged = await download(page, () => page.getByRole("button", { name: "Run", exact: true }).click())
  expect(merged.name).toBe("output.pdf")
  expect((await PDFDocument.load(merged.bytes)).getPageCount()).toBe(5)
})

test("Protect PDF encrypts with a password and the chosen limits", async ({ page }) => {
  await page.goto("/tools/protect-pdf")
  await page.locator('input[type="file"]').setInputFiles(await plainPdf("contract.pdf", 2))
  await expect(page.getByText("2 pages")).toBeVisible()
  await page.getByLabel("Password to open").fill("correct horse")
  await page.getByLabel("Type it again").fill("correct hose")
  await expect(page.getByText("The two passwords don’t match.")).toBeVisible()
  await page.getByLabel("Type it again").fill("correct horse")
  await page.getByLabel("Allow printing").uncheck()
  await expect(page.getByText("Add an owner password to apply the limits.")).toBeVisible()
  await page.getByLabel("Owner password (to change limits)").fill("owner only")

  const output = await download(page, () => page.getByRole("button", { name: "Protect & download" }).click())
  expect(output.name).toBe("contract-protected.pdf")
  await expect(page.getByText("Protected with AES-256 and checked.")).toBeVisible()
  await expect(PDFDocument.load(output.bytes)).rejects.toThrow()

  const qpdf: Qpdf = await load("@neslinesli93/qpdf-wasm")({ locateFile: () => qpdfWasm, noInitialRun: true })
  qpdf.FS.writeFile("/protected.pdf", output.bytes)
  const exitCode = process.exitCode
  const lines: string[] = []
  const write = process.stdout.write.bind(process.stdout)
  process.stdout.write = ((chunk: string | Uint8Array) => { lines.push(String(chunk).trim()); return true }) as typeof process.stdout.write
  try { qpdf.callMain(["--show-encryption", "--password=correct horse", "/protected.pdf"]) } catch { /* exit status */ } finally { process.stdout.write = write; process.exitCode = exitCode }
  expect(lines).toContain("print high resolution: not allowed")
  expect(lines).toContain("extract for any purpose: allowed")
  try { qpdf.callMain(["--password=correct horse", "--decrypt", "/protected.pdf", "/open.pdf"]) } catch { /* exit status */ } finally { process.exitCode = exitCode }
  expect((await PDFDocument.load(qpdf.FS.readFile("/open.pdf"))).getPageCount()).toBe(2)
})
