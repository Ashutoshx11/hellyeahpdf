import { readFile } from "node:fs/promises"
import { expect, test, type Locator, type Page } from "@playwright/test"
import { PDFDocument } from "pdf-lib"

async function pdf(name: string, pages: number, width = 200) {
  const document = await PDFDocument.create()
  for (let index = 0; index < pages; index++) document.addPage([width + index, 300])
  return { name, mimeType: "application/pdf", buffer: Buffer.from(await document.save()) }
}

const node = (page: Page, kind: string) => page.locator(`.react-flow__node:has([data-node-kind="${kind}"])`)

/** Where a handle is once the canvas has stopped moving (it animates when it fits the view to new nodes). */
async function settledBox(handle: Locator) {
  let last = await handle.boundingBox()
  for (let tries = 0; tries < 40; tries += 1) {
    await handle.page().waitForTimeout(50)
    const box = await handle.boundingBox()
    if (box && last && Math.abs(box.x - last.x) < 0.5 && Math.abs(box.y - last.y) < 0.5) return box
    last = box
  }
  return last
}

async function connect(page: Page, from: Locator, to: Locator) {
  const source = await settledBox(from.locator(".react-flow__handle.source"))
  const target = await settledBox(to.locator(".react-flow__handle.target"))
  await page.mouse.move(source!.x + source!.width / 2, source!.y + source!.height / 2)
  await page.mouse.down()
  await page.mouse.move(target!.x + target!.width / 2, target!.y + target!.height / 2, { steps: 12 })
  await page.mouse.up()
}

async function downloads(page: Page, count: number, action: () => Promise<void>) {
  const files: Array<{ name: string; bytes: Buffer }> = []
  const collect = new Promise<void>((resolve) => {
    page.on("download", async (download) => {
      files.push({ name: download.suggestedFilename(), bytes: await readFile((await download.path())!) })
      if (files.length === count) resolve()
    })
  })
  await action()
  await collect
  return files.sort((first, second) => first.name.localeCompare(second.name))
}

const errors = new WeakMap<Page, string[]>()
test.beforeEach(async ({ page }) => {
  const list: string[] = []
  errors.set(page, list)
  page.on("pageerror", (error) => list.push(error.message))
  await page.goto("/tools/workflow-builder")
  await expect(node(page, "output")).toBeVisible()
})
test.afterEach(async ({ page }) => expect(errors.get(page)).toEqual([]))

test("the starter workflow merges and compresses the chosen PDFs", async ({ page }) => {
  await node(page, "input-pdf").click()
  await page.getByLabel("Add PDFs").setInputFiles([await pdf("a.pdf", 1), await pdf("b.pdf", 2)])
  await expect(node(page, "input-pdf")).toContainText("2 PDFs")
  await page.getByLabel("Workflow name").fill("Bundle")

  const [output] = await downloads(page, 1, () => page.getByRole("button", { name: "Run", exact: true }).click())
  expect(output.name).toBe("output.pdf")
  expect((await PDFDocument.load(output.bytes)).getPageCount()).toBe(3)
  await expect(page.locator('[data-node-status="completed"]')).toHaveCount(4)
})

test("branches built on the canvas each produce their own download", async ({ page }) => {
  await node(page, "input-pdf").click()
  await page.getByLabel("Add PDFs").setInputFiles(await pdf("deck.pdf", 2))
  await page.getByRole("button", { name: "Add Rotate" }).click()
  await page.getByRole("button", { name: "180°" }).click()
  await page.getByRole("button", { name: "Add Download" }).click()
  await page.getByLabel("File name").fill("rotated")
  // Drop the second Download below the first so they don't overlap, then wire input → rotate → download.
  const downloadsOnCanvas = node(page, "output")
  await expect(downloadsOnCanvas).toHaveCount(2)
  await connect(page, node(page, "input-pdf"), node(page, "rotate"))
  await connect(page, node(page, "rotate"), downloadsOnCanvas.nth(1))
  await expect(page.locator(".react-flow__edge")).toHaveCount(5)

  const files = await downloads(page, 2, () => page.getByRole("button", { name: "Run", exact: true }).click())
  expect(files.map((file) => file.name)).toEqual(["output.pdf", "rotated.pdf"])
  const rotated = await PDFDocument.load(files[1].bytes)
  expect(rotated.getPages().map((item) => item.getRotation().angle)).toEqual([180, 180])
})

test("problems are shown on the nodes before anything runs", async ({ page }) => {
  await page.getByRole("button", { name: "Run", exact: true }).click()
  await expect(page.locator('p[role="alert"]')).toHaveText("Add files to PDF input.")
  await expect(node(page, "input-pdf")).toContainText("Add files to PDF input.")
  await page.getByRole("button", { name: "Add Protect" }).click()
  await connect(page, node(page, "compress"), node(page, "protect"))
  await connect(page, node(page, "protect"), node(page, "output"))
  await expect(page.locator(".react-flow__edge")).toHaveCount(5)
  await expect(node(page, "protect")).toContainText("Needs a password")
})

test("the open workflow keeps its graph, files and results across tools and reloads", async ({ page }) => {
  await page.getByLabel("Workflow name").fill("Monthly pack")
  await node(page, "compress").click()
  await page.getByRole("button", { name: "Strong", exact: true }).click()
  await node(page, "input-pdf").click()
  await page.getByLabel("Add PDFs").setInputFiles([await pdf("a.pdf", 1), await pdf("b.pdf", 2)])
  await expect(node(page, "input-pdf")).toContainText("2 PDFs")
  await downloads(page, 1, () => page.getByRole("button", { name: "Run", exact: true }).click())

  // Away to another tool and back through the sidebar: nothing is lost.
  await page.getByRole("link", { name: "Scan Document" }).click()
  await expect(page).toHaveURL(/\/tools\/scan-document$/)
  await page.getByRole("link", { name: "Workflow Builder" }).click()
  await expect(page.getByLabel("Workflow name")).toHaveValue("Monthly pack")
  await expect(node(page, "input-pdf")).toContainText("2 files")
  await expect(page.getByRole("listitem").filter({ hasText: "b.pdf" })).toBeVisible()
  await expect(page.locator('[data-node-status="completed"]')).toHaveCount(4)

  // A reload brings back the graph (a draft in localStorage) and its files (kept in IndexedDB).
  await page.reload()
  await expect(page.getByLabel("Workflow name")).toHaveValue("Monthly pack")
  await expect(node(page, "input-pdf")).toContainText("2 files")
  // The last results come back too, so the setting is checked in the panel rather than on the card.
  await node(page, "compress").click()
  await expect(page.getByRole("button", { name: "Strong", exact: true })).toHaveAttribute("aria-pressed", "true")
  const [again] = await downloads(page, 1, () => page.getByRole("button", { name: "Run", exact: true }).click())
  expect((await PDFDocument.load(again.bytes)).getPageCount()).toBe(3)
})

test("workflows save, load, export and import; old list recipes still appear", async ({ page }) => {
  await page.evaluate(() => localStorage.setItem("hell-yeah-pdf-pdf-recipes", JSON.stringify([
    { schemaVersion: 1, id: "old", name: "Old list recipe", mode: "each", savedAt: "2026-10-01", steps: [{ operation: "pdf.rotate", rotation: 90 }] },
  ])))
  await page.getByLabel("Workflow name").fill("My canvas")
  await page.getByRole("button", { name: "Add Split", exact: true }).click()
  await page.getByRole("button", { name: "Save", exact: true }).click()
  await expect(page.getByText("Saved “My canvas” on this device. Passwords are never saved.")).toBeVisible()

  await page.reload()
  await page.getByRole("button", { name: "Load", exact: true }).click()
  await expect(page.getByRole("menuitem", { name: /Old list recipe.*from the earlier list builder/ })).toBeVisible()
  await page.getByRole("menuitem", { name: /^My canvas/ }).click()
  await expect(page.getByLabel("Workflow name")).toHaveValue("My canvas")
  await expect(node(page, "split")).toHaveCount(1)

  const exported = page.waitForEvent("download")
  await page.getByRole("button", { name: "Export", exact: true }).click()
  const file = await exported
  expect(file.suggestedFilename()).toBe("my-canvas.workflow.json")
  const json = JSON.parse(await readFile((await file.path())!, "utf8"))
  expect(json.schemaVersion).toBe(2)

  await page.getByRole("button", { name: "Load", exact: true }).click()
  await page.getByRole("menuitem", { name: /Old list recipe/ }).click()
  await expect(node(page, "rotate")).toHaveCount(1)
  await expect(node(page, "merge")).toHaveCount(0)

  await page.locator('input[type="file"][accept*="json"]').setInputFiles({ name: "x.workflow.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(json)) })
  await expect(page.getByLabel("Workflow name")).toHaveValue("My canvas")
  await expect(node(page, "split")).toHaveCount(1)
})
