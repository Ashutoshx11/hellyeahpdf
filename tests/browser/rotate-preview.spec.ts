import { readFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { join } from "node:path"
import { expect, test, type Page } from "./support/test"
import { degrees, PDFDocument, rgb, StandardFonts } from "pdf-lib"

declare global {
  interface Window {
    __workers: Record<string, number>
  }
}

async function fixture(rotations: number[], title?: string) {
  const pdf = await PDFDocument.create()
  const font = await pdf.embedFont(StandardFonts.Helvetica)
  rotations.forEach((rotation, index) => {
    const page = pdf.addPage([400, 560])
    page.drawRectangle({ width: 400, height: 560, color: index % 2 ? rgb(0.1, 0.65, 0.2) : rgb(0.8, 0.15, 0.1) })
    page.drawText(`Synthetic page ${index + 1}`, { x: 20, y: 500, size: 18, font })
    page.setRotation(degrees(rotation))
  })
  if (title) pdf.setTitle(title)
  return Buffer.from(await pdf.save())
}

const picker = (page: Page) => page.getByLabel("Choose a PDF to rotate", { exact: true })
const viewer = (page: Page) => page.getByLabel(/^PDF page \d+ viewport$/)
const previewChoice = (page: Page) => page.getByLabel("Preview document", { exact: true })
const pageErrors = new WeakMap<Page, string[]>()

async function renderedPage(page: Page, number = 1) {
  const canvas = viewer(page).locator(`canvas[data-pdf-page="${number}"]`)
  await expect(canvas).toBeVisible()
  await expect(canvas.locator("..")).toHaveAttribute("data-render-state", "ready")
  return canvas
}

const landscape = (canvas: Awaited<ReturnType<typeof renderedPage>>) => canvas.evaluate((element: HTMLCanvasElement) => element.width > element.height)

async function downloadedPdf(page: Page, action: () => Promise<void>) {
  const downloaded = page.waitForEvent("download")
  await action()
  const download = await downloaded
  expect(await download.failure()).toBeNull()
  return { name: download.suggestedFilename(), pdf: await PDFDocument.load(await readFile((await download.path())!)) }
}

test.beforeEach(async ({ page, context, baseURL }) => {
  const errors: string[] = []
  pageErrors.set(page, errors)
  page.on("pageerror", (error) => errors.push(error.message))
  await context.route("**/*", (route) => new URL(route.request().url()).origin === new URL(baseURL!).origin ? route.continue() : route.abort())
  await page.addInitScript(() => {
    window.__workers = {}
    const NativeWorker = window.Worker
    window.Worker = class extends NativeWorker {
      private label: string
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options)
        this.label = options?.name ?? "unnamed"
        window.__workers[this.label] = (window.__workers[this.label] ?? 0) + 1
      }
      terminate() {
        if (this.label) { window.__workers[this.label]--; this.label = "" }
        return super.terminate()
      }
    }
  })
  await page.goto("/tools/rotate-pdf")
})

test.afterEach(async ({ page }) => {
  expect(pageErrors.get(page)).toEqual([])
})

test("rotates every page in the worker, downloads it and previews the same result", async ({ page }) => {
  await picker(page).setInputFiles({ name: "scan.pdf", mimeType: "application/pdf", buffer: await fixture([0, 90], "Quarterly report") })
  expect(await landscape(await renderedPage(page))).toBe(false)
  await expect(page.getByRole("img", { name: "First page of the selected PDF", exact: true })).toBeVisible()
  await expect(page.getByRole("button", { name: "90°", exact: true })).toHaveAttribute("aria-pressed", "true")

  const first = await downloadedPdf(page, () => page.getByRole("button", { name: "Rotate & download", exact: true }).click())
  expect(first.name).toBe("scan-rotated.pdf")
  expect(first.pdf.getPages().map((item) => item.getRotation().angle)).toEqual([90, 180])
  expect(first.pdf.getTitle()).toBe("Quarterly report")
  await expect(page.getByRole("status").filter({ hasText: "2 pages rotated 90° clockwise." })).toBeVisible()
  await expect(previewChoice(page).locator("option:checked")).toHaveText("Rotated PDF · 2 pages")
  expect(await landscape(await renderedPage(page))).toBe(true)
  await page.getByRole("button", { name: "Next PDF page", exact: true }).click()
  expect(await landscape(await renderedPage(page, 2))).toBe(false)

  await page.getByRole("button", { name: "Preview file: scan.pdf", exact: true }).click()
  expect(await landscape(await renderedPage(page))).toBe(false)
  await page.getByRole("button", { name: "Preview rotated PDF", exact: true }).click()
  expect(await landscape(await renderedPage(page))).toBe(true)

  const again = await downloadedPdf(page, () => page.getByRole("button", { name: /^Download again/ }).click())
  expect(again.pdf.getPages().map((item) => item.getRotation().angle)).toEqual([90, 180])

  await page.getByRole("button", { name: "180°", exact: true }).click()
  await expect(page.getByRole("button", { name: /^Download again/ })).toHaveCount(0)
  await expect(page.getByRole("button", { name: "Preview rotated PDF", exact: true })).toHaveCount(0)
  await expect(previewChoice(page).locator("option")).toHaveCount(1)
  await expect(previewChoice(page).locator("option:checked")).toHaveText("scan.pdf · 2 pages")
  const second = await downloadedPdf(page, () => page.getByRole("button", { name: "Rotate & download", exact: true }).click())
  expect(second.pdf.getPages().map((item) => item.getRotation().angle)).toEqual([180, 270])
  await expect(page.getByRole("status").filter({ hasText: "2 pages rotated 180° clockwise." })).toBeVisible()
  expect(await landscape(await renderedPage(page))).toBe(false)
})

test("a malformed PDF stays attached to its row and a replacement recovers", async ({ page }) => {
  await picker(page).setInputFiles({ name: "broken.pdf", mimeType: "application/pdf", buffer: Buffer.from("not a pdf") })
  await expect(page.getByText(/“broken\.pdf” could not be opened as a PDF/)).toBeVisible()
  await expect(page.getByRole("alert").filter({ hasText: "This PDF needs attention" })).toBeVisible()
  await expect(page.getByRole("button", { name: "Rotate & download", exact: true })).toBeDisabled()
  await expect(page.getByRole("button", { name: "Retry reading PDF", exact: true })).toBeVisible()

  await picker(page).setInputFiles({ name: "good.pdf", mimeType: "application/pdf", buffer: await fixture([270]) })
  await renderedPage(page)
  await expect(page.getByText("broken.pdf")).toHaveCount(0)
  const result = await downloadedPdf(page, () => page.getByRole("button", { name: "Rotate & download", exact: true }).click())
  expect(result.name).toBe("good-rotated.pdf")
  expect(result.pdf.getPages().map((item) => item.getRotation().angle)).toEqual([0])
})

test("cancel stops an active rotation, keeps the file and a retry succeeds", async ({ page }) => {
  await picker(page).setInputFiles({ name: "long.pdf", mimeType: "application/pdf", buffer: await fixture(Array.from({ length: 20000 }, () => 0)) })
  await expect(page.getByText("20000 pages · ", { exact: false }).first()).toBeVisible()
  let downloads = 0
  page.on("download", () => { downloads++ })
  await page.getByRole("button", { name: "Rotate & download", exact: true }).click()
  await expect(page.getByRole("status").filter({ hasText: /Rotated \d+ of 20000 pages|Writing rotated PDF|Checking rotated PDF/ })).toBeVisible()
  await page.getByRole("button", { name: "Cancel", exact: true }).click()
  await expect(page.getByRole("status").filter({ hasText: "Cancelled. Your file is still selected." })).toBeVisible()
  await expect(page.getByRole("button", { name: /^Download again/ })).toHaveCount(0)
  expect(await page.evaluate(() => window.__workers["hell-yeah-pdf"])).toBe(0)
  expect(downloads).toBe(0)

  await page.getByRole("button", { name: "Remove file: long.pdf", exact: true }).click()
  await picker(page).setInputFiles({ name: "small.pdf", mimeType: "application/pdf", buffer: await fixture([0]) })
  await renderedPage(page)
  const result = await downloadedPdf(page, () => page.getByRole("button", { name: "Rotate & download", exact: true }).click())
  expect(result.pdf.getPages().map((item) => item.getRotation().angle)).toEqual([90])
  expect(downloads).toBe(1)
})

test("leaving the route releases the preview and transform workers", async ({ page }) => {
  await picker(page).setInputFiles({ name: "scan.pdf", mimeType: "application/pdf", buffer: await fixture([0, 0, 0]) })
  await renderedPage(page)
  await downloadedPdf(page, () => page.getByRole("button", { name: "Rotate & download", exact: true }).click())
  await renderedPage(page)
  await page.getByRole("navigation", { name: "Studios" }).getByRole("link", { name: "Home", exact: true }).click()
  await expect.poll(() => page.evaluate(() => Object.values(window.__workers).reduce((sum, count) => sum + count, 0))).toBe(0)
})

test("other page tools keep their own screen", async ({ page }) => {
  await page.goto("/tools/flip-mirror")
  await expect(page.getByRole("button", { name: "Flip & download" })).toBeVisible()
})

test("a locked PDF is unlocked before rotating", async ({ page }) => {
  const load = createRequire(join(process.cwd(), "package.json"))
  const wasm = load.resolve("@neslinesli93/qpdf-wasm/dist/qpdf.wasm")
  const qpdf = await load("@neslinesli93/qpdf-wasm")({ locateFile: () => wasm, noInitialRun: true })
  qpdf.FS.writeFile("/p.pdf", await fixture([0, 90]))
  const exitCode = process.exitCode
  try { qpdf.callMain(["--encrypt", "pw", "owner", "256", "--", "/p.pdf", "/l.pdf"]) } catch { /* exit */ } finally { process.exitCode = exitCode }
  await picker(page).setInputFiles({ name: "locked.pdf", mimeType: "application/pdf", buffer: Buffer.from(qpdf.FS.readFile("/l.pdf")) })
  const dialog = page.getByRole("dialog", { name: "Enter the password" })
  await dialog.getByPlaceholder("PDF password").fill("pw")
  await dialog.getByRole("button", { name: "Unlock" }).click()
  await expect(page.getByText("Unlocked locally. Choose an angle, then rotate.")).toBeVisible()
  const rotated = await downloadedPdf(page, () => page.getByRole("button", { name: "Rotate & download", exact: true }).click())
  expect(rotated.name).toBe("locked-rotated.pdf")
  expect(rotated.pdf.getPages().map((item) => item.getRotation().angle)).toEqual([90, 180])
})

for (const theme of ["light", "dark"]) {
  test(`mobile ${theme} layout keeps the angle and rotate controls reachable`, async ({ page }) => {
    await page.evaluate((value) => localStorage.setItem("theme", value), theme)
    await page.reload()
    await page.setViewportSize({ width: 390, height: 844 })
    await picker(page).setInputFiles({ name: "mobile.pdf", mimeType: "application/pdf", buffer: await fixture([0, 0]) })
    await renderedPage(page)
    await page.getByRole("button", { name: "270°", exact: true }).click()
    await expect(page.getByRole("button", { name: "270°", exact: true })).toHaveAttribute("aria-pressed", "true")
    await expect(page.getByRole("button", { name: "Rotate & download", exact: true })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    expect(await viewer(page).evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true)
  })
}
