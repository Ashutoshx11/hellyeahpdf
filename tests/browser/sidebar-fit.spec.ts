// The plain Playwright `test`: studio pages have no controls in <main>, so whenInteractive would wait out its timeout.
// The resize handle showing the saved width is the sign the shell has hydrated.
import { expect, test, type Page } from "@playwright/test"

// On a laptop, with the sidebar dragged to its narrowest and the browser zoomed in, every sidebar label must still
// read: long names wrap to two lines rather than cutting down to a stub like "Launch Vi…".

// The sidebar docks from 1100 CSS px; narrower it is a drawer (tested below).
const SIZES = [
  { name: "1280×800", width: 1280, height: 800 },
  // 150% browser zoom on a 1680-wide window: the page sees 1120×700 CSS pixels, just above the dock breakpoint.
  { name: "1680×1050 at 150% zoom", width: 1120, height: 700 },
]
const PAGES = ["/dashboard", "/pdf", "/image", "/video", "/audio", "/product", "/files", "/workflow", "/design", "/motion"]
const FOLDED = new Set(["/design"])
const MIN_VISIBLE = 10

/** Labels in the sidebar that show fewer characters than they have, with how many are visible. */
async function cutLabels(page: Page) {
  return page.getByRole("complementary").first().evaluate((aside, min) => {
    const cut: { text: string; visible: number }[] = []
    for (const element of aside.querySelectorAll<HTMLElement>("a, button, span, p, div")) {
      if (element.closest("[aria-hidden=true]") || element.closest("[inert]")) continue
      const box = element.getBoundingClientRect()
      if (!box.width || !box.height) continue
      const nodes = [...element.childNodes].filter((node): node is Text => node.nodeType === Node.TEXT_NODE && Boolean(node.textContent?.trim()))
      if (!nodes.length) continue
      // React can split one label over several text nodes ("All ", name, " tools"): count them together.
      // A cut-off label ends in "…", which covers about one em of the last characters that still fit.
      const overflowing = element.scrollWidth > element.clientWidth + 1 || element.scrollHeight > element.clientHeight + 1
      const right = box.right + 0.5 - (overflowing ? parseFloat(getComputedStyle(element).fontSize) : 0)
      const range = document.createRange()
      let visible = 0
      let total = 0
      for (const node of nodes) {
        for (let i = 0; i < node.length; i++) {
          if (!node.data[i].trim()) continue
          total++
          range.setStart(node, i)
          range.setEnd(node, i + 1)
          const rect = range.getBoundingClientRect()
          if (rect.width && rect.right <= right && rect.bottom <= box.bottom + 0.5) visible++
        }
      }
      if (visible < total && visible < min) cut.push({ text: element.textContent!.trim(), visible })
    }
    return cut
  }, MIN_VISIBLE)
}

for (const size of SIZES) {
  test(`sidebar labels stay readable at its narrowest, ${size.name}`, async ({ page }) => {
    await page.setViewportSize({ width: size.width, height: size.height })
    await page.goto("/dashboard")
    await expect(page.getByRole("separator", { name: "Resize sidebar" })).toHaveAttribute("aria-valuenow", /\d+/)
    // Narrowest the sidebar goes: Home on the resize handle.
    const handle = page.getByRole("separator", { name: "Resize sidebar" })
    await handle.focus()
    await page.keyboard.press("Home")
    const min = Number(await handle.getAttribute("aria-valuemin"))
    await expect(handle).toHaveAttribute("aria-valuenow", String(min))

    for (const path of PAGES) {
      await page.goto(path)
      // Full editors open with the sidebar folded; Ctrl+B brings it back at the width it had.
      if (FOLDED.has(path)) {
        await expect(page.getByRole("separator", { name: "Resize sidebar" }), path).toHaveCount(0)
        await page.keyboard.press("Control+b")
      }
      await expect(page.getByRole("separator", { name: "Resize sidebar" }), path).toHaveAttribute("aria-valuenow", String(min))
      const aside = page.getByRole("complementary").first()
      // Each category in turn, since only one is open at a time.
      const groups = aside.locator("button[aria-expanded]")
      const count = await groups.count()
      for (let i = 0; i < Math.max(1, count); i++) {
        if (count) {
          const group = groups.nth(i)
          if ((await group.getAttribute("aria-expanded")) !== "true") await group.click()
          await expect(group).toHaveAttribute("aria-expanded", "true")
          await page.waitForTimeout(300)
        }
        expect(await cutLabels(page), `${path}, category ${i + 1}`).toEqual([])
      }
    }
  })
}

// 150% browser zoom on a 1280-wide window: the page sees 853×533 CSS pixels. The sidebar is a drawer there, so the
// page keeps its full width, and the drawer's labels still read in full.
test("at 1280×800 and 150% zoom the sidebar is a drawer and the page keeps its width", async ({ page }) => {
  await page.setViewportSize({ width: 853, height: 533 })
  await page.goto("/pdf")
  const open = page.getByRole("button", { name: "Open navigation" })
  await expect(open).toBeVisible()
  await expect(page.getByRole("separator", { name: "Resize sidebar" })).toHaveCount(0)
  const main = await page.locator("main").boundingBox()
  expect(main!.x).toBe(0)
  expect(main!.width).toBeGreaterThanOrEqual(853 - 1)

  await open.click()
  const aside = page.getByRole("complementary").first()
  await expect(aside).toBeInViewport()
  const groups = aside.locator("button[aria-expanded]")
  const count = await groups.count()
  for (let i = 0; i < Math.max(1, count); i++) {
    if (count) {
      const group = groups.nth(i)
      if ((await group.getAttribute("aria-expanded")) !== "true") await group.click()
      await expect(group).toHaveAttribute("aria-expanded", "true")
      await page.waitForTimeout(300)
    }
    expect(await cutLabels(page), `category ${i + 1}`).toEqual([])
  }
})
