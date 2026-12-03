import { expect, test, type Page } from "./support/test"

/* The Workflow Builder opens with the whole workflow on screen and its node names readable (11px or more). */

/** The canvas transform once it has stopped changing (it can animate, and follows resizes a frame later). */
async function settled(page: Page) {
  let last = ""
  for (let tries = 0; tries < 40; tries++) {
    await page.waitForTimeout(100)
    const now = await page.locator(".react-flow__viewport").evaluate((element) => getComputedStyle(element).transform)
    if (now === last) return now
    last = now
  }
  return last
}

/** Each node's name size on screen and whether the node is inside the canvas, once the view has settled. */
async function layout(page: Page) {
  await expect(page.locator(".react-flow__node").first()).toBeVisible()
  await settled(page)
  return page.evaluate(() => {
    const canvas = document.querySelector("[data-testid=workflow-canvas]")!.getBoundingClientRect()
    return [...document.querySelectorAll<HTMLElement>(".react-flow__node")].map((node) => {
      const box = node.getBoundingClientRect()
      const title = node.querySelector<HTMLElement>("[data-node-header] .font-semibold")!
      // The rendered size: the CSS size scaled by the canvas zoom, measured from the line box (leading 16px).
      const scale = title.getBoundingClientRect().height / title.offsetHeight
      return {
        name: title.textContent,
        titlePx: Math.round(parseFloat(getComputedStyle(title).fontSize) * scale * 10) / 10,
        inside: box.left >= canvas.left - 0.5 && box.right <= canvas.right + 0.5 && box.top >= canvas.top - 0.5 && box.bottom <= canvas.bottom + 0.5,
      }
    })
  })
}

async function expectReadableAndInside(page: Page, count: number) {
  const nodes = await layout(page)
  expect(nodes).toHaveLength(count)
  for (const node of nodes) {
    expect(node.titlePx, `${node.name} name size`).toBeGreaterThanOrEqual(11)
    expect(node.inside, `${node.name} inside the canvas`).toBe(true)
  }
}

const sizes = [
  { name: "1440×900", viewport: { width: 1440, height: 900 } },
  { name: "150% zoom on a 1280×800 screen", viewport: { width: 853, height: 533 }, deviceScaleFactor: 1.5 },
  { name: "390×844 phone", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
]

for (const size of sizes) {
  test.describe(size.name, () => {
    test.use({ viewport: size.viewport, deviceScaleFactor: size.deviceScaleFactor, isMobile: size.isMobile, hasTouch: size.hasTouch })

    test("the opening workflow and a template fit the canvas with readable node names", async ({ page }) => {
      await page.goto("/tools/workflow-builder")
      await expectReadableAndInside(page, 4)
      await page.goto("/tools/workflow-builder#template=scan-cleanup")
      await expect(page.getByLabel("Workflow name")).toHaveValue("Scan cleanup")
      await page.getByRole("button", { name: "Dismiss message" }).click()
      await expectReadableAndInside(page, 5)
    })
  })
}

test("the view follows the canvas size until the user pans or zooms", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto("/tools/workflow-builder")
  await expectReadableAndInside(page, 4)
  // The sidebar toggled and a smaller window: the workflow is fitted again.
  await page.getByRole("navigation", { name: "Studios" }).getByRole("button", { name: /sidebar/ }).click()
  await expectReadableAndInside(page, 4)
  await page.setViewportSize({ width: 1180, height: 760 })
  await expectReadableAndInside(page, 4)

  // After zooming in by hand, a resize leaves the view alone.
  await page.getByRole("button", { name: "Zoom In" }).click()
  const zoomed = await settled(page)
  await page.setViewportSize({ width: 1300, height: 800 })
  expect(await settled(page)).toBe(zoomed)
})
