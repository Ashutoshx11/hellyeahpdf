import { readFile } from "node:fs/promises"
import { expect, test, type Locator, type Page } from "./support/test"
import { PDFDocument, StandardFonts } from "pdf-lib"

/* -------------------------------------------------------------- fixtures */

async function pdf(name: string, pages: number, width = 200) {
  const document = await PDFDocument.create()
  const font = await document.embedFont(StandardFonts.Helvetica)
  for (let index = 0; index < pages; index++) document.addPage([width + index, 300]).drawText(`${name} page ${index + 1}`, { x: 20, y: 150, size: 12, font })
  return { name, mimeType: "application/pdf", buffer: Buffer.from(await document.save()) }
}

/** A photo-like image drawn by the browser, so no large fixture is committed. */
async function browserImage(page: Page, width: number, height: number, type: "image/jpeg" | "image/png" = "image/jpeg") {
  const base64 = await page.evaluate(async ({ width, height, type }) => {
    const canvas = new OffscreenCanvas(width, height)
    const context = canvas.getContext("2d")!
    const gradient = context.createLinearGradient(0, 0, width, height)
    gradient.addColorStop(0, "#3a6ea5"); gradient.addColorStop(1, "#e3b04b")
    context.fillStyle = gradient
    context.fillRect(0, 0, width, height)
    const pixels = context.getImageData(0, 0, width, height)
    for (let index = 0; index < pixels.data.length; index += 4) {
      const grain = (Math.random() - 0.5) * 40
      pixels.data[index] += grain; pixels.data[index + 1] += grain; pixels.data[index + 2] += grain
    }
    context.putImageData(pixels, 0, 0)
    const bytes = new Uint8Array(await (await canvas.convertToBlob({ type, quality: 0.95 })).arrayBuffer())
    let binary = ""
    for (let index = 0; index < bytes.length; index += 0x8000) binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000))
    return btoa(binary)
  }, { width, height, type })
  return Buffer.from(base64, "base64")
}

/** A PDF carrying a big photo, so compressing it visibly shrinks it. */
async function photoPdf(page: Page, name: string) {
  const document = await PDFDocument.create()
  const image = await document.embedJpg(await browserImage(page, 2400, 1600))
  const font = await document.embedFont(StandardFonts.Helvetica)
  const sheet = document.addPage([595, 842])
  sheet.drawImage(image, { x: 20, y: 300, width: 555, height: 370 })
  sheet.drawText(`${name}: keep this text`, { x: 40, y: 200, size: 14, font })
  return { name, mimeType: "application/pdf", buffer: Buffer.from(await document.save()) }
}

/* --------------------------------------------------------------- helpers */

const node = (page: Page, kind: string) => page.locator(`.react-flow__node:has([data-node-kind="${kind}"])`)
/** The card inside a node, which carries its kind, status and whether it has a problem. */
const card = (page: Page, kind: string) => page.locator(`[data-node-kind="${kind}"]`)
const settings = (page: Page) => page.getByRole("complementary", { name: "Node settings" })
const edges = (page: Page) => page.locator(".react-flow__edge")
const run = (page: Page) => page.getByRole("button", { name: "Run", exact: true }).click()

/** Clicks a node's header (its inline controls keep clicks to themselves). */
async function select(target: Locator) {
  await target.locator("[data-node-header]").click()
}

/** Opens the node list when it is a card over the canvas (an editor under 77rem, about 1155px) rather than a column. */
async function openNodes(page: Page) {
  if (!(await page.getByRole("searchbox", { name: "Search nodes" }).isVisible())) await page.getByRole("button", { name: "Add node", exact: true }).click()
}

async function add(page: Page, name: string) {
  await openNodes(page)
  await page.getByRole("button", { name: `Add ${name}`, exact: true }).click()
}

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

async function connect(page: Page, from: Locator, to: Locator, socket?: string) {
  const source = await settledBox(from.locator(".react-flow__handle.source"))
  const target = await settledBox(to.locator(socket ? `.react-flow__handle.target[data-handleid="${socket}"]` : ".react-flow__handle.target").first())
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

/** A blank canvas, through the same link Workflow Studio's "New workflow" uses. */
async function blankCanvas(page: Page) {
  await page.goto("/tools/workflow-builder#new")
  await expect(page.locator(".react-flow__node")).toHaveCount(0)
  await page.keyboard.press("Escape")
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

/* ----------------------------------------------------------------- tests */

test("Workflow Studio owns the builder: the rail highlights it on both pages and the sidebar shows the studio", async ({ page }) => {
  const rail = page.getByRole("navigation", { name: "Studios" })
  const sidebar = page.getByRole("complementary", { name: "Workflow Studio tools" })
  // The builder opens with the sidebar folded, like every full editor; Ctrl+B brings it back.
  await expect(sidebar).toBeHidden()
  await page.keyboard.press("Control+b")
  await expect(rail.getByRole("link", { name: "Workflow Studio", exact: true })).toHaveAttribute("data-active", "true")
  await expect(rail.getByRole("link", { name: "PDF Studio", exact: true })).toHaveAttribute("data-active", "false")
  await expect(sidebar.getByRole("link", { name: "Workflow Builder" })).toHaveAttribute("aria-current", "page")
  await expect(sidebar.getByText("Also here")).toHaveCount(0)

  await page.goto("/workflow")
  await expect(page.getByRole("heading", { level: 1, name: "Workflow Studio" })).toBeVisible()
  await expect(rail.getByRole("link", { name: "Workflow Studio", exact: true })).toHaveAttribute("data-active", "true")
  await expect(sidebar.getByRole("link", { name: "New workflow" })).toBeVisible()
  await expect(sidebar.getByRole("link", { name: "Scan cleanup" })).toBeVisible()
  // The nodes are listed once, in the builder; the sidebar keeps workflows and templates.
  await expect(sidebar.getByText("Nodes", { exact: true })).toHaveCount(0)
  await expect(page.getByRole("main").getByRole("link", { name: /Merge → compress → download/ })).toBeVisible()

  // A template in the sidebar opens in the builder.
  await sidebar.getByRole("link", { name: "Scan cleanup" }).click()
  await expect(page).toHaveURL(/\/tools\/workflow-builder$/)
  await expect(page.getByLabel("Workflow name")).toHaveValue("Scan cleanup")
  await expect(node(page, "ocr")).toHaveCount(1)
  // A link to a node category, while already in the builder, opens the node list at it.
  await page.goto("/tools/workflow-builder#nodes=secure")
  await expect(page.getByRole("complementary", { name: "Nodes" }).getByRole("button", { name: "Add Protect", exact: true })).toBeInViewport()
})

test("a graph is built from the node list; a connection of the wrong type is refused with the reason", async ({ page }) => {
  await blankCanvas(page)
  await openNodes(page)
  await page.getByRole("searchbox", { name: "Search nodes" }).fill("image")
  await expect(page.getByRole("button", { name: "Add Merge PDFs", exact: true })).toHaveCount(0)
  await add(page, "Image input")
  await openNodes(page)
  await page.getByRole("searchbox", { name: "Search nodes" }).fill("")
  await page.keyboard.press("Escape")
  await add(page, "Merge PDFs")
  await page.keyboard.press("Escape")
  await add(page, "Download")
  await page.keyboard.press("Escape")
  await expect(page.locator(".react-flow__node")).toHaveCount(3)

  await connect(page, node(page, "input-images"), node(page, "merge"))
  await expect(page.getByTestId("connection-hint")).toHaveText("Merge PDFs takes PDF, not Images. Add “Images to PDF” between them.")
  await expect(edges(page)).toHaveCount(0)

  // With a node selected, clicking a node in the list adds it after and connects it.
  await select(node(page, "input-images"))
  await add(page, "Images to PDF")
  await expect(edges(page)).toHaveCount(1)
  await connect(page, node(page, "images-to-pdf"), node(page, "merge"))
  await connect(page, node(page, "merge"), node(page, "output"))
  await expect(edges(page)).toHaveCount(3)

  // Delete removes the selection; undo and redo step through it.
  await select(node(page, "merge"))
  await page.keyboard.press("Delete")
  await expect(node(page, "merge")).toHaveCount(0)
  await expect(edges(page)).toHaveCount(1)
  await page.keyboard.press("Control+z")
  await expect(node(page, "merge")).toHaveCount(1)
  await expect(edges(page)).toHaveCount(3)
  await page.keyboard.press("Control+Shift+z")
  await expect(node(page, "merge")).toHaveCount(0)
  await page.keyboard.press("Control+z")
  // Duplicate copies the selected node.
  await select(node(page, "merge"))
  await page.keyboard.press("Control+d")
  await expect(node(page, "merge")).toHaveCount(2)
})

test("the blank-workflow tip goes away once the first node is added", async ({ page }) => {
  await blankCanvas(page)
  const tip = page.getByText("A blank workflow. Add an input, the steps you want, and a Download.")
  await expect(tip).toBeVisible()
  await add(page, "PDF input")
  await expect(node(page, "input-pdf")).toBeVisible()
  await expect(tip).toHaveCount(0)
})

test("merge → compress → download keeps every page and makes the file smaller", async ({ page }) => {
  await select(node(page, "input-pdf"))
  const sources = [await photoPdf(page, "a.pdf"), await photoPdf(page, "b.pdf"), await pdf("c.pdf", 2)]
  await page.getByLabel("Add PDFs", { exact: true }).setInputFiles(sources)
  await expect(node(page, "input-pdf")).toContainText("3 PDFs")
  await page.getByLabel("Workflow name").fill("Bundle")

  const [output] = await downloads(page, 1, () => run(page))
  expect(output.name).toBe("output.pdf")
  expect((await PDFDocument.load(output.bytes)).getPageCount()).toBe(4)
  expect(output.bytes.length).toBeLessThan(sources.reduce((sum, file) => sum + file.buffer.length, 0) * 0.8)
  await expect(page.locator('[data-node-status="completed"]')).toHaveCount(4)
  await expect(page.getByRole("status").filter({ hasText: "Done. 1 download ready." })).toBeVisible()

  // The download is in Recent files, through the app's download flow.
  await page.goto("/recent-files")
  await expect(page.getByText("output.pdf")).toBeVisible()
})

test("branches each produce their own download", async ({ page }) => {
  await select(node(page, "input-pdf"))
  await page.getByLabel("Add PDFs", { exact: true }).setInputFiles(await pdf("deck.pdf", 2))
  await add(page, "Rotate")
  await settings(page).getByLabel("Clockwise").selectOption("180°")
  await add(page, "Download")
  await settings(page).getByLabel("File name").fill("rotated")
  await expect(node(page, "output")).toHaveCount(2)
  await expect(edges(page)).toHaveCount(5)

  const files = await downloads(page, 2, () => run(page))
  expect(files.map((file) => file.name)).toEqual(["output.pdf", "rotated.pdf"])
  const rotated = await PDFDocument.load(files[1].bytes)
  expect(rotated.getPages().map((item) => item.getRotation().angle)).toEqual([180, 180])
  expect((await PDFDocument.load(files[0].bytes)).getPageCount()).toBe(2)
})

test("an image chain resizes photos and makes one page per photo at the new size", async ({ page }) => {
  await blankCanvas(page)
  await add(page, "Image input")
  await add(page, "Resize images")
  await settings(page).getByLabel("Longest side").fill("400")
  await add(page, "Images to PDF")
  await settings(page).getByLabel("Page size").selectOption("Fit each image")
  await settings(page).getByLabel("Margin").selectOption("None")
  await add(page, "Download")
  await settings(page).getByLabel("File name").fill("photos")
  await expect(edges(page)).toHaveCount(3)

  await select(node(page, "input-images"))
  await page.getByLabel("Add images", { exact: true }).setInputFiles([
    { name: "wide.png", mimeType: "image/png", buffer: await browserImage(page, 800, 600, "image/png") },
    { name: "tall.jpg", mimeType: "image/jpeg", buffer: await browserImage(page, 600, 900) },
  ])
  await expect(node(page, "input-images")).toContainText("2 images")
  const [output] = await downloads(page, 1, () => run(page))
  expect(output.name).toBe("photos.pdf")
  const sizes = (await PDFDocument.load(output.bytes)).getPages().map((item) => item.getSize())
  expect(sizes.map(({ width, height }) => [Math.round(width), Math.round(height)])).toEqual([[300, 225], [200, 300]])
})

test("problems show on the nodes before anything runs", async ({ page }) => {
  await run(page)
  await expect(page.getByRole("alert").filter({ hasText: "Add files to PDF input." }).first()).toBeVisible()
  await expect(node(page, "input-pdf")).toContainText("Add files to PDF input.")
  await expect(card(page, "input-pdf")).toHaveAttribute("data-problem", "true")

  await select(node(page, "compress"))
  await add(page, "Protect")
  await connect(page, node(page, "protect"), node(page, "output"))
  await expect(edges(page)).toHaveCount(5)
  await expect(node(page, "protect")).toContainText("Protect: Enter a password to protect this PDF.")
  await settings(page).getByLabel("Password to open").fill("pw")
  await expect(node(page, "protect")).not.toContainText("Enter a password")
  await expect(page.locator('[data-node-status="completed"]')).toHaveCount(0)
})

test("a run can be cancelled", async ({ page }) => {
  await blankCanvas(page)
  await add(page, "PDF input")
  await add(page, "OCR")
  await settings(page).getByLabel("Skip pages that already have text").uncheck()
  await add(page, "Download")
  await select(node(page, "input-pdf"))
  await page.getByLabel("Add PDFs", { exact: true }).setInputFiles([await photoPdf(page, "scan.pdf"), await photoPdf(page, "scan-2.pdf")])
  let downloaded = 0
  page.on("download", () => { downloaded += 1 })

  await run(page)
  await expect(card(page, "ocr")).toHaveAttribute("data-node-status", "running")
  await page.getByRole("button", { name: "Cancel", exact: true }).click()
  await expect(page.getByText("Cancelled. Nothing was downloaded.")).toBeVisible()
  await expect(card(page, "ocr")).toHaveAttribute("data-node-status", "cancelled")
  await expect(card(page, "output")).toHaveAttribute("data-node-status", "cancelled")
  await expect(page.getByRole("button", { name: "Run", exact: true })).toBeEnabled()
  expect(downloaded).toBe(0)
})

test("workflows save, then open, rename, duplicate and delete from Workflow Studio", async ({ page }) => {
  await page.getByLabel("Workflow name").fill("Monthly pack")
  await add(page, "Split PDF")
  await page.getByRole("button", { name: "Save", exact: true }).click()
  await expect(page.getByText("Saved “Monthly pack” on this device. Passwords are never saved.")).toBeVisible()

  await page.goto("/workflow")
  const card = (name: string) => page.getByTestId("saved-workflow").filter({ has: page.getByRole("link", { name, exact: true }) })
  await expect(card("Monthly pack")).toContainText("5 nodes")
  await card("Monthly pack").getByRole("button", { name: "Rename Monthly pack" }).click()
  await page.getByLabel("New name for Monthly pack").fill("Quarterly pack")
  await page.getByLabel("New name for Monthly pack").press("Enter")
  await expect(card("Quarterly pack")).toBeVisible()
  await card("Quarterly pack").getByRole("button", { name: "Duplicate Quarterly pack" }).click()
  await expect(card("Quarterly pack copy")).toBeVisible()
  await card("Quarterly pack copy").getByRole("button", { name: "Delete Quarterly pack copy" }).click()
  await card("Quarterly pack copy").getByRole("button", { name: "Confirm delete Quarterly pack copy" }).click()
  await expect(card("Quarterly pack copy")).toHaveCount(0)
  await expect(page.getByRole("complementary", { name: "Workflow Studio tools" }).getByRole("link", { name: "Quarterly pack" })).toBeVisible()

  await card("Quarterly pack").getByRole("button", { name: "Open Quarterly pack" }).click()
  await expect(page).toHaveURL(/\/tools\/workflow-builder$/)
  await expect(page.getByLabel("Workflow name")).toHaveValue("Quarterly pack")
  await expect(node(page, "split")).toHaveCount(1)
})

test("export and import a workflow; a broken file is refused with the reason", async ({ page }) => {
  await page.getByLabel("Workflow name").fill("My canvas")
  await add(page, "Split PDF")
  const exported = page.waitForEvent("download")
  await page.getByRole("button", { name: "Export", exact: true }).click()
  const file = await exported
  expect(file.suggestedFilename()).toBe("my-canvas.workflow.json")
  const json = JSON.parse(await readFile((await file.path())!, "utf8"))
  expect([json.format, json.schemaVersion]).toEqual(["hellyeah-workflow", 3])

  await page.getByRole("button", { name: "New", exact: true }).click()
  await expect(page.locator(".react-flow__node")).toHaveCount(0)
  const importInput = page.getByLabel("Import workflow file")
  await importInput.setInputFiles({ name: "x.workflow.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(json)) })
  await expect(page.getByLabel("Workflow name")).toHaveValue("My canvas")
  await expect(node(page, "split")).toHaveCount(1)

  await importInput.setInputFiles({ name: "broken.json", mimeType: "application/json", buffer: Buffer.from("{nope") })
  await expect(page.getByRole("alert").filter({ hasText: "Couldn’t import “broken.json”. That file isn’t valid JSON." })).toBeVisible()
  const teleport = { ...json, nodes: [...json.nodes, { id: "t", kind: "teleport", position: { x: 0, y: 0 }, options: {} }] }
  await importInput.setInputFiles({ name: "future.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(teleport)) })
  await expect(page.getByRole("alert").filter({ hasText: "It uses a step this version doesn’t have: “teleport”." })).toBeVisible()
  await expect(node(page, "split")).toHaveCount(1)
})

test("every template runs", async ({ page }) => {
  test.setTimeout(240_000)
  const pdfs = [await pdf("one.pdf", 2), await pdf("two.pdf", 1)]
  const photos = [{ name: "photo.jpg", mimeType: "image/jpeg", buffer: await browserImage(page, 640, 480) }]
  // Scan cleanup drops blank pages, so it gets a page with real ink on it.
  const scan = [await photoPdf(page, "scan.pdf")]
  const templates = [
    { id: "merge-compress", input: "pdf", files: pdfs, output: "merged.pdf" },
    { id: "scan-cleanup", input: "pdf", files: scan, output: "clean-scan.pdf" },
    { id: "number-watermark", input: "pdf", files: pdfs, output: "numbered.zip" },
    { id: "photos-to-pdf", input: "image", files: photos, output: "photos.pdf" },
    { id: "protect-batch", input: "pdf", files: pdfs, output: "protected.zip" },
    { id: "share-photos", input: "image", files: photos, output: "photos.zip" },
  ]
  for (const template of templates) {
    await page.goto(`/tools/workflow-builder#template=${template.id}`)
    const input = node(page, template.input === "pdf" ? "input-pdf" : "input-images")
    await expect(input).toHaveCount(1)
    await select(input)
    await page.getByLabel(template.input === "pdf" ? "Add PDFs" : "Add images", { exact: true }).setInputFiles(template.files)
    if (template.id === "protect-batch") {
      await select(node(page, "protect"))
      await settings(page).getByLabel("Password to open").fill("pw")
    }
    const [output] = await downloads(page, 1, () => run(page))
    expect(output.name, template.id).toBe(template.output)
    await expect(page.locator('[data-node-status="failed"]')).toHaveCount(0)
  }
})

test("workflows saved by earlier versions still open", async ({ page }) => {
  await page.evaluate(() => {
    localStorage.setItem("hell-yeah-pdf-workflow-graphs", JSON.stringify([{
      schemaVersion: 2, id: "v2", name: "First canvas", savedAt: "2026-11-01T00:00:00.000Z",
      nodes: [
        { id: "pdfs", kind: "input-pdf", position: { x: 0, y: 0 }, options: {} },
        { id: "photos", kind: "input-images", position: { x: 0, y: 200 }, options: { pageSize: "a4", margin: "small" } },
        { id: "merge", kind: "merge", position: { x: 260, y: 100 }, options: {} },
        { id: "numbers", kind: "page-numbers", position: { x: 520, y: 100 }, options: { format: "{n} / {total}", position: "bottom-right" } },
        { id: "out", kind: "output", position: { x: 780, y: 100 }, options: { fileName: "pack" } },
      ],
      edges: [{ id: "1", source: "pdfs", target: "merge" }, { id: "2", source: "photos", target: "merge" }, { id: "3", source: "merge", target: "numbers" }, { id: "4", source: "numbers", target: "out" }],
    }]))
    localStorage.setItem("hell-yeah-pdf-pdf-recipes", JSON.stringify([{ schemaVersion: 1, id: "old", name: "Old list recipe", mode: "each", savedAt: "2026-10-01", steps: [{ operation: "pdf.rotate", rotation: 90 }] }]))
    localStorage.setItem("hell-yeah-pdf-workflows", JSON.stringify([{ id: "s1", name: "Paper to PDF", steps: ["capture", "grayscale", "export"], savedAt: "2026-09-01" }]))
  })
  await page.goto("/workflow")
  await expect(page.getByTestId("saved-workflow")).toHaveCount(3)
  await expect(page.getByTestId("saved-workflow").filter({ hasText: "From the earlier list builder" })).toContainText("Old list recipe")
  await expect(page.getByTestId("saved-workflow").filter({ hasText: "Scan recipe" }).getByRole("button", { name: "Start scanning" })).toBeVisible()

  await page.getByRole("button", { name: "Open First canvas" }).click()
  await expect(page.getByLabel("Workflow name")).toHaveValue("First canvas")
  // The old image input made its own PDF; that is now an Images to PDF node.
  await expect(node(page, "images-to-pdf")).toHaveCount(1)
  await expect(edges(page)).toHaveCount(5)
  await select(node(page, "input-pdf"))
  await page.getByLabel("Add PDFs", { exact: true }).setInputFiles(await pdf("a.pdf", 2))
  await select(node(page, "input-images"))
  await page.getByLabel("Add images", { exact: true }).setInputFiles({ name: "p.jpg", mimeType: "image/jpeg", buffer: await browserImage(page, 300, 200) })
  const [output] = await downloads(page, 1, () => run(page))
  expect(output.name).toBe("pack.pdf")
  expect((await PDFDocument.load(output.bytes)).getPageCount()).toBe(3)

  await page.goto("/workflow")
  await page.getByRole("button", { name: "Open Old list recipe" }).click()
  await expect(node(page, "rotate")).toHaveCount(1)
  await expect(page.getByText(/Opened from the earlier list builder/)).toBeVisible()
})

test("the open workflow and its files survive a reload", async ({ page }) => {
  await page.getByLabel("Workflow name").fill("Kept")
  await select(node(page, "compress"))
  await settings(page).getByLabel("Level").selectOption("Strong")
  await add(page, "Grayscale")
  await select(node(page, "input-pdf"))
  await page.getByLabel("Add PDFs", { exact: true }).setInputFiles([await pdf("a.pdf", 1), await pdf("b.pdf", 2)])
  await expect(node(page, "input-pdf")).toContainText("2 PDFs")

  await page.reload()
  await expect(page.getByLabel("Workflow name")).toHaveValue("Kept")
  await expect(node(page, "grayscale")).toHaveCount(1)
  await expect(node(page, "input-pdf")).toContainText("2 PDFs")
  await select(node(page, "compress"))
  await expect(settings(page).getByLabel("Level")).toHaveValue(/./)
  await expect(settings(page).getByLabel("Level").locator("option:checked")).toHaveText("Strong")
})

test("Delete and Backspace edit text fields without removing nodes; Ctrl+K and Ctrl+B still work", async ({ page }) => {
  await select(node(page, "output"))
  const field = settings(page).getByLabel("File name")
  await field.fill("report")
  await field.press("Backspace")
  await field.press("Delete")
  await field.press("Control+z")
  await expect(node(page, "output")).toHaveCount(1)
  const inline = node(page, "output").getByLabel("File name")
  await inline.press("End")
  await inline.press("Backspace")
  await expect(node(page, "output")).toHaveCount(1)
  await expect(page.getByLabel("Workflow name")).toBeVisible()
  await page.getByLabel("Workflow name").press("Backspace")
  await expect(page.locator(".react-flow__node")).toHaveCount(4)

  await page.keyboard.press("Control+k")
  await expect(page.getByRole("dialog", { name: "Search everything" })).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(page.getByRole("dialog", { name: "Search everything" })).toHaveCount(0)
  const toggle = page.getByRole("navigation", { name: "Studios" }).getByRole("button", { name: /sidebar/ })
  const before = await toggle.getAttribute("aria-pressed")
  await page.locator(".react-flow__pane").click({ position: { x: 20, y: 20 } })
  await page.keyboard.press("Control+b")
  await expect(toggle).not.toHaveAttribute("aria-pressed", before!)
  await expect(page.locator(".react-flow__node")).toHaveCount(4)
})

test("by keyboard: Tab reaches the toolbar, the node list and the settings; Enter adds the focused node", async ({ page }) => {
  // Wide enough for the node list to be a column beside the canvas.
  await page.setViewportSize({ width: 1728, height: 1000 })
  await blankCanvas(page)
  const focusedLabel = () => page.evaluate(() => document.activeElement?.getAttribute("aria-label"))
  // Every button on the page says what it does, icon-only ones included.
  expect(await page.locator("main button").evaluateAll((buttons) => buttons.filter((button) => !(button.getAttribute("aria-label") || button.textContent?.trim())).map((button) => button.outerHTML))).toEqual([])

  await page.getByLabel("Workflow name").focus()
  const order: Array<string | null | undefined> = []
  for (let step = 0; step < 9; step++) { await page.keyboard.press("Tab"); order.push(await focusedLabel()) }
  // Undo and Redo are skipped while there is nothing to take back.
  expect(order).toEqual(["All workflows", "Full screen", "New", "Import", "Export", "Save", "Details", "Run", "Search nodes"])

  // The node list: Down enters it, Enter adds the focused node.
  await page.keyboard.press("ArrowDown")
  await expect(page.getByRole("button", { name: "Add PDF input", exact: true })).toBeFocused()
  await page.keyboard.press("Enter")
  await expect(node(page, "input-pdf")).toHaveCount(1)
  // Up from the first node goes back to search; a search and Down, Enter adds the match after the selected node.
  await page.keyboard.press("ArrowUp")
  await expect(page.getByRole("searchbox", { name: "Search nodes" })).toBeFocused()
  await page.keyboard.type("compress")
  await page.keyboard.press("ArrowDown")
  await expect(page.getByRole("button", { name: "Add Compress", exact: true })).toBeFocused()
  await page.keyboard.press("Enter")
  await expect(node(page, "compress")).toHaveCount(1)
  await expect(edges(page)).toHaveCount(1)
  await page.getByRole("searchbox", { name: "Search nodes" }).fill("")
  await page.getByRole("button", { name: "Add PDF input", exact: true }).focus()
  await page.keyboard.press("End")
  await expect(page.getByRole("complementary", { name: "Nodes" }).locator("button[data-node-option]").last()).toBeFocused()

  // The list is a single Tab stop: the next Tab goes to the canvas, where a focused node shows a ring.
  await page.keyboard.press("Tab")
  await expect.poll(() => page.evaluate(() => Boolean(document.activeElement?.closest(".react-flow")))).toBe(true)
  for (let step = 0; step < 6 && !(await page.evaluate(() => document.activeElement?.classList.contains("react-flow__node"))); step++) await page.keyboard.press("Tab")
  const focusedNode = page.locator(".react-flow__node:focus")
  await expect(focusedNode).toHaveCount(1)
  expect(await focusedNode.evaluate((element) => getComputedStyle(element).outlineStyle)).toBe("solid")

  // Enter selects it and its settings follow it in the Tab order.
  await page.keyboard.press("Enter")
  await expect(settings(page).getByRole("heading", { level: 2 })).not.toHaveText("This workflow")
  for (let step = 0; step < 20 && !(await settings(page).evaluate((aside) => aside.contains(document.activeElement))); step++) await page.keyboard.press("Tab")
  await expect.poll(() => settings(page).evaluate((aside) => aside.contains(document.activeElement))).toBe(true)
})
