import { readFile } from "node:fs/promises"
import { expect, test, type Page } from "./support/test"
import { PDFDocument } from "pdf-lib"

/* The Workflow Builder and Workflow Studio on a phone (390×844) and a tablet (768×1024), in both themes. */

async function pdf(name: string, pages: number) {
  const document = await PDFDocument.create()
  for (let index = 0; index < pages; index++) document.addPage([200, 300])
  return { name, mimeType: "application/pdf", buffer: Buffer.from(await document.save()) }
}

const node = (page: Page, kind: string) => page.locator(`.react-flow__node:has([data-node-kind="${kind}"])`)
const sheet = (page: Page, name: "Nodes" | "Node settings") => page.getByRole("complementary", { name, exact: true })
const zoom = (page: Page) => page.locator(".react-flow__viewport").evaluate((element) => new DOMMatrix(getComputedStyle(element).transform).a)
const pan = (page: Page) => page.locator(".react-flow__viewport").evaluate((element) => { const matrix = new DOMMatrix(getComputedStyle(element).transform); return { x: matrix.e, y: matrix.f } })

/** Nothing on the page is wider than the window, so it never scrolls sideways. */
async function expectNoSidewaysScroll(page: Page) {
  const widths = await page.evaluate(() => ({ window: window.innerWidth, page: document.documentElement.scrollWidth, main: document.querySelector("main")!.scrollWidth }))
  expect(widths.page).toBeLessThanOrEqual(widths.window)
  expect(widths.main).toBeLessThanOrEqual(widths.window)
}

/** The node cards' text is at least this big on screen (the cards are scaled with the canvas). */
const READABLE_ZOOM = 0.7

for (const theme of ["light", "dark"] as const) {
  for (const size of [{ width: 390, height: 844 }, { width: 768, height: 1024 }]) {
    test.describe(`${size.width}px, ${theme}`, () => {
      test.use({ viewport: size, hasTouch: true, isMobile: size.width < 500 })
      test.beforeEach(async ({ page }) => {
        await page.addInitScript((value) => window.localStorage.setItem("theme", value), theme)
      })

      test("Workflow Studio and the builder fit the screen; templates open at a readable zoom", async ({ page }) => {
        const errors: string[] = []
        page.on("pageerror", (error) => errors.push(error.message))
        await page.goto("/workflow")
        if (theme === "dark") await expect(page.locator("html")).toHaveClass(/\bdark\b/)
        else await expect(page.locator("html")).not.toHaveClass(/\bdark\b/)
        await expect(page.getByRole("heading", { level: 1, name: "Workflow Studio" })).toBeVisible()
        await expectNoSidewaysScroll(page)

        await page.goto("/tools/workflow-builder#template=scan-cleanup")
        await expect(page.getByLabel("Workflow name")).toHaveValue("Scan cleanup")
        await expectNoSidewaysScroll(page)
        // The whole editor is on screen: Run at the top, the zoom controls at the bottom.
        await expect(page.getByRole("button", { name: "Run", exact: true })).toBeInViewport({ ratio: 1 })
        await expect(page.getByRole("button", { name: "Zoom In" })).toBeInViewport({ ratio: 1 })
        await expect(page.getByRole("button", { name: "Fit View" })).toBeInViewport({ ratio: 1 })
        // The top bar is at most two rows: name, file actions and Run, then the editing tools (the studio editors' stacked bar).
        const tops = await page.locator("header").filter({ has: page.getByLabel("Workflow name") }).locator("button[title]").evaluateAll((buttons) => buttons.filter((button) => (button as HTMLElement).offsetParent).map((button) => Math.round(button.getBoundingClientRect().top)))
        expect(new Set(tops).size).toBeLessThanOrEqual(2)
        await expect.poll(() => zoom(page)).toBeGreaterThanOrEqual(READABLE_ZOOM)
        await expect(node(page, "input-pdf")).toBeInViewport()
        expect(errors).toEqual([])
      })
    })
  }
}

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

  test("nodes are added by tap from the node sheet, and the two sheets open and close cleanly", async ({ page }) => {
    await page.goto("/tools/workflow-builder#new")
    await expect(page.locator(".react-flow__node")).toHaveCount(0)
    // A blank workflow opens with the node list up.
    await expect(sheet(page, "Nodes")).toBeVisible()
    await page.getByRole("button", { name: "Close nodes" }).tap()
    await expect(sheet(page, "Nodes")).toBeHidden()

    const nodesButton = page.getByRole("button", { name: "Add node", exact: true })
    await nodesButton.tap()
    await expect(nodesButton).toHaveAttribute("aria-expanded", "true")
    await page.getByRole("button", { name: "Add PDF input", exact: true }).tap()
    await expect(sheet(page, "Nodes")).toBeHidden()
    await expect(node(page, "input-pdf")).toBeVisible()
    await expect.poll(() => zoom(page)).toBeGreaterThanOrEqual(READABLE_ZOOM)

    // With the input selected, the next node is connected after it and brought into view.
    await nodesButton.tap()
    await page.getByRole("searchbox", { name: "Search nodes" }).fill("compress")
    await page.getByRole("button", { name: "Add Compress", exact: true }).tap()
    await expect(page.locator(".react-flow__edge")).toHaveCount(1)
    await expect(node(page, "compress")).toBeInViewport()

    // Tapping a node opens its settings; opening the node list closes them, so sheets never stack.
    await node(page, "compress").locator("[data-node-header]").tap()
    await expect(sheet(page, "Node settings")).toBeVisible()
    await expect(sheet(page, "Node settings").getByRole("heading", { name: "Compress" })).toBeVisible()
    await nodesButton.tap()
    await expect(sheet(page, "Nodes")).toBeVisible()
    await expect(sheet(page, "Node settings")).toBeHidden()
    // Escape closes the sheet, even from its search box, and focus goes back to the button that opened it.
    await page.getByRole("searchbox", { name: "Search nodes" }).focus()
    await page.keyboard.press("Escape")
    await expect(sheet(page, "Nodes")).toBeHidden()
    await expect(nodesButton).toBeFocused()
    // Tapping the dimmed canvas closes a sheet too.
    await page.getByRole("button", { name: "Details", exact: true }).tap()
    await expect(sheet(page, "Node settings")).toBeVisible()
    await page.touchscreen.tap(195, 200)
    await expect(sheet(page, "Node settings")).toBeHidden()
  })

  test("a template runs from the phone layout", async ({ page }) => {
    await page.goto("/tools/workflow-builder#template=merge-compress")
    await expect(node(page, "input-pdf")).toBeVisible()
    await node(page, "input-pdf").locator("[data-node-header]").tap()
    await expect(sheet(page, "Node settings")).toBeVisible()
    await page.getByLabel("Add PDFs", { exact: true }).setInputFiles([await pdf("one.pdf", 2), await pdf("two.pdf", 1)])
    await expect(sheet(page, "Node settings")).toContainText("2 PDFs")
    const download = page.waitForEvent("download")
    await page.getByRole("button", { name: "Run", exact: true }).tap()
    const file = await download
    expect(file.suggestedFilename()).toBe("merged.pdf")
    expect((await PDFDocument.load(await readFile((await file.path())!))).getPageCount()).toBe(3)
    await expect(page.getByRole("status").filter({ hasText: "Done. 1 download ready." })).toBeVisible()
    // The results are a tap away: with nothing selected, the settings sheet lists them.
    await page.getByRole("button", { name: "Close settings" }).tap()
    await page.getByRole("button", { name: "Details", exact: true }).tap()
    await expect(sheet(page, "Node settings").getByRole("button", { name: /Download merged\.pdf/ })).toBeVisible()
  })

  test("the canvas pans with a finger and zooms with a pinch", async ({ page }) => {
    // The opening workflow, a column of four with room above it.
    await page.goto("/tools/workflow-builder")
    await expect.poll(() => zoom(page)).toBeGreaterThanOrEqual(READABLE_ZOOM)
    const before = { zoom: await zoom(page), ...(await pan(page)) }
    const client = await page.context().newCDPSession(page)
    // A drag on empty canvas, between the zoom controls and the first row of nodes.
    const box = (await page.getByTestId("workflow-canvas").boundingBox())!
    const start = { x: box.x + box.width / 2, y: box.y + 40 }
    await client.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [start] })
    for (let step = 1; step <= 8; step++) await client.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: start.x - step * 10, y: start.y + step * 12 }] })
    await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
    await expect.poll(async () => (await pan(page)).y).toBeGreaterThan(before.y + 40)
    expect((await pan(page)).x).toBeLessThan(before.x - 30)

    // Two fingers moving apart.
    const middle = { x: box.x + box.width / 2, y: box.y + 60 }
    const fingers = (spread: number) => [{ x: middle.x - spread, y: middle.y, id: 0 }, { x: middle.x + spread, y: middle.y, id: 1 }]
    await client.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: fingers(30) })
    for (let step = 1; step <= 8; step++) await client.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: fingers(30 + step * 8) })
    await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
    await expect.poll(() => zoom(page)).toBeGreaterThan(before.zoom * 1.2)
  })
})
