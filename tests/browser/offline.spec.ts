import { readFile, writeFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { join } from "node:path"
import { expect, test, type Page } from "@playwright/test"
import { PDFDocument } from "pdf-lib"

const load = createRequire(join(process.cwd(), "package.json"))
const qpdfWasm = load.resolve("@neslinesli93/qpdf-wasm/dist/qpdf.wasm")
const swPath = join(process.cwd(), "public", "sw.js")

async function pdf(name: string, pages: number, width = 200) {
  const document = await PDFDocument.create()
  for (let index = 0; index < pages; index++) document.addPage([width, 300])
  return { name, mimeType: "application/pdf", buffer: Buffer.from(await document.save()) }
}

async function lockedPdf(name: string) {
  const qpdf = await load("@neslinesli93/qpdf-wasm")({ locateFile: () => qpdfWasm, noInitialRun: true })
  qpdf.FS.writeFile("/p.pdf", (await pdf("p.pdf", 2)).buffer)
  const exitCode = process.exitCode
  try { qpdf.callMain(["--encrypt", "pw", "owner", "256", "--", "/p.pdf", "/l.pdf"]) } catch { /* exit */ } finally { process.exitCode = exitCode }
  return { name, mimeType: "application/pdf", buffer: Buffer.from(qpdf.FS.readFile("/l.pdf")) }
}

const offlineStatus = (page: Page) => page.locator("[data-offline-state]")

async function openSettings(page: Page) {
  await page.getByRole("button", { name: "Workspace settings" }).click()
  await expect(page.getByRole("switch", { name: "Offline use" })).toBeVisible()
}

async function cacheNames(page: Page) {
  return page.evaluate(async () => (await caches.keys()).filter((name) => name.startsWith("hyp-")))
}

test("opting in saves the whole build; tools then work with no network", async ({ page, context }) => {
  test.setTimeout(120_000)
  await page.goto("/dashboard")
  await openSettings(page)
  await expect(offlineStatus(page)).toHaveText(/Saves the app \(about 30 MB/)
  await page.getByRole("switch", { name: "Offline use" }).click()
  await expect(offlineStatus(page)).toHaveAttribute("data-offline-state", "ready", { timeout: 60_000 })
  await expect(offlineStatus(page)).toHaveText("Available offline.")
  const build = (await readFile(swPath, "utf8")).match(/const BUILD = "([^"]+)"/)![1]
  expect(await cacheNames(page)).toEqual([`hyp-${build}`])

  await context.setOffline(true)
  await page.goto("/tools/merge-pdfs")
  await expect(page.getByRole("heading", { name: "Merge PDFs" })).toBeVisible()
  await page.locator('main input[type="file"]').setInputFiles([await pdf("a.pdf", 1, 200), await pdf("b.pdf", 2, 300)])
  const merged = page.waitForEvent("download")
  await page.getByRole("button", { name: /^Merge/ }).first().click()
  const mergedPdf = await PDFDocument.load(await readFile((await (await merged).path())!))
  expect(mergedPdf.getPages().map((item) => item.getWidth())).toEqual([200, 300, 300])

  // qpdf's WebAssembly comes from the offline cache too.
  await page.goto("/tools/unlock-pdf")
  await page.locator('main input[type="file"]').setInputFiles(await lockedPdf("offline.pdf"))
  const dialog = page.getByRole("dialog", { name: "Enter the password" })
  await dialog.getByPlaceholder("PDF password").fill("pw")
  await dialog.getByRole("button", { name: "Unlock" }).click()
  await expect(page.locator('[data-unlock-status="unlocked"]')).toHaveCount(1)
  await context.setOffline(false)
})

test("a new build waits until the user updates, then replaces the old cache", async ({ page }) => {
  test.setTimeout(120_000)
  const original = await readFile(swPath, "utf8")
  const oldBuild = original.match(/const BUILD = "([^"]+)"/)![1]
  try {
    await page.goto("/dashboard")
    await openSettings(page)
    await page.getByRole("switch", { name: "Offline use" }).click()
    await expect(offlineStatus(page)).toHaveAttribute("data-offline-state", "ready", { timeout: 60_000 })

    // Simulate a deploy: same files, new build identity.
    await writeFile(swPath, original.replace(`const BUILD = "${oldBuild}"`, `const BUILD = "${oldBuild}-next"`))
    await page.reload()
    await openSettings(page)
    await expect(offlineStatus(page)).toHaveAttribute("data-offline-state", "update", { timeout: 60_000 })
    // The running tab keeps its build until the user chooses to update.
    expect((await cacheNames(page)).sort()).toEqual([`hyp-${oldBuild}`, `hyp-${oldBuild}-next`])

    const reloaded = page.waitForEvent("framenavigated")
    await page.getByRole("button", { name: "Reload to update" }).click()
    await reloaded
    await page.waitForLoadState("load")
    await expect.poll(() => cacheNames(page), { timeout: 30_000 }).toEqual([`hyp-${oldBuild}-next`])

    await openSettings(page)
    await page.getByRole("switch", { name: "Offline use" }).click()
    await expect(offlineStatus(page)).toHaveAttribute("data-offline-state", "off")
    expect(await cacheNames(page)).toEqual([])
    expect(await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length)).toBe(0)
  } finally {
    await writeFile(swPath, original)
  }
})
