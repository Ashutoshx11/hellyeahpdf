import { expect, test } from "./support/test"

test("the studio rail marks the current studio and the sidebar follows it", async ({ page }) => {
  await page.goto("/tools/merge-pdfs")
  const rail = page.getByRole("navigation", { name: "Studios" })
  await expect(rail.getByRole("link", { name: "PDF Studio", exact: true })).toHaveAttribute("data-active", "true")
  await expect(page.getByRole("complementary", { name: "PDF Studio tools" })).toBeVisible()

  // Every studio in the rail works; none is only planned, and the removed Motion Studio is gone.
  await expect(rail.getByRole("link", { name: /\(planned\)/ })).toHaveCount(0)
  await expect(rail.getByRole("link", { name: /Motion Studio/ })).toHaveCount(0)
  await rail.getByRole("link", { name: "Design Studio", exact: true }).click()
  await expect(page).toHaveURL(/\/design$/)
  await expect(rail.getByRole("link", { name: "Design Studio", exact: true })).toHaveAttribute("data-active", "true")

  // Home shows every studio in the sidebar.
  await rail.getByRole("link", { name: "Home", exact: true }).click()
  await expect(page).toHaveURL(/\/dashboard$/)
  await expect(page.getByRole("complementary", { name: "Workspace" }).getByRole("link", { name: /PDF Studio/ })).toBeVisible()
})

test("Ctrl+K searches every tool and opens the one you pick with the keyboard", async ({ page }) => {
  await page.goto("/dashboard")
  const palette = page.getByRole("dialog", { name: "Search everything" })
  // The rail is server-rendered, so it shows before the shortcut is listening: retry until it opens.
  await expect(async () => {
    if (!(await palette.isVisible())) await page.keyboard.press("Control+k")
    await expect(palette).toBeVisible({ timeout: 1000 })
  }).toPass()
  // Empty search offers a few suggested tools (nothing is starred or recent yet), studios and actions.
  await expect(palette.getByRole("group", { name: "Suggested" }).getByRole("option", { name: /^Merge PDFs/ })).toBeVisible()
  await expect(palette.getByRole("option", { name: /^Image Studio/ })).toBeVisible()

  const input = palette.getByRole("combobox")
  await expect(input).toBeFocused()
  await input.fill("split")
  await expect(palette.getByRole("option").first()).toContainText("Split PDF")
  await page.keyboard.press("Enter")
  await expect(page).toHaveURL(/\/tools\/split-pdf$/)
  await expect(palette).toHaveCount(0)

  // Arrow keys move the selection, Escape closes, and nothing matches nonsense.
  await page.keyboard.press("Control+k")
  await input.fill("zzzz-nothing")
  await expect(palette.getByText(/Nothing matches/)).toBeVisible()
  await input.fill("theme")
  await expect(palette.getByRole("option", { name: /Switch to (dark|light) theme/ })).toHaveAttribute("aria-selected", "true")
  await page.keyboard.press("Escape")
  await expect(palette).toHaveCount(0)

  // The rail's search button opens it too.
  await page.getByRole("navigation", { name: "Studios" }).getByRole("button", { name: "Search everything" }).click()
  await expect(palette).toBeVisible()
  await page.keyboard.press("ArrowDown")
  await expect(palette.getByRole("option").nth(1)).toHaveAttribute("aria-selected", "true")
})

test("closing the sidebar hides all navigation, like a chat app, and Ctrl+Shift+B does too", async ({ page }) => {
  await page.goto("/tools/merge-pdfs")
  const rail = page.getByRole("navigation", { name: "Studios" })
  const toggle = rail.getByRole("button", { name: /sidebar/ })
  await expect(toggle).toHaveAttribute("aria-pressed", "true")
  // Wait for React to attach the shortcut before pressing it.
  await page.waitForFunction(() => {
    const button = document.querySelector('nav[aria-label="Studios"] button')
    return Boolean(button && Object.keys(button).some((key) => key.startsWith("__reactProps")))
  })

  // Ctrl+B hides the rail with the sidebar; the page goes full-bleed and a floating button brings both back.
  const restore = page.getByRole("button", { name: "Show navigation" })
  await page.keyboard.press("Control+b")
  await expect(page.locator("aside[inert]")).toHaveCount(1)
  await expect(rail).not.toBeInViewport()
  await expect(restore).toBeVisible()
  await expect(page.locator(".workspace-floating").getByRole("button", { name: "Search tools" })).toBeVisible()
  await restore.click()
  await expect(restore).toHaveCount(0)
  await expect(toggle).toHaveAttribute("aria-pressed", "true")
  // So does the rail's own button.
  await toggle.click()
  await expect(rail).not.toBeInViewport()
  await page.keyboard.press("Control+b")
  await expect(rail).toBeInViewport()
  await expect(toggle).toHaveAttribute("aria-pressed", "true")

  await page.keyboard.press("Control+Shift+B")
  await expect(restore).toBeVisible()
  await expect(rail).not.toBeInViewport()
  await restore.click()
  await expect(restore).toHaveCount(0)
  await expect(rail).toBeInViewport()
})

test("on a phone the rail and sidebar open together as a drawer", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto("/tools/merge-pdfs")
  await page.getByRole("button", { name: "Open navigation" }).click()
  const rail = page.getByRole("navigation", { name: "Studios" })
  await expect(rail).toBeInViewport()
  await expect(page.getByRole("complementary", { name: "PDF Studio tools" })).toBeInViewport()

  await rail.getByRole("link", { name: "File Utilities" }).click()
  await expect(page).toHaveURL(/\/files$/)
  await expect(page.getByRole("button", { name: "Open navigation" })).toBeVisible()
  await expect(rail).not.toBeInViewport()
})

test("the corner tab grows to hold the star on tool pages", async ({ page }) => {
  for (const path of ["/tools/merge-pdfs", "/dashboard"]) {
    await page.goto(path)
    await expect(page.getByRole("button", { name: "Workspace settings" })).toBeVisible()
    const fits = await page.evaluate(() => {
      const controls = document.querySelector(".fixed.top-3\\.5.right-3\\.5 > div")!.getBoundingClientRect()
      const tab = document.querySelector("svg.skew-x-\\[30deg\\]")!.getBoundingClientRect()
      // The tab is drawn 86px wider than the buttons (curve, slant and overhang); skewing adds about 21px more.
      return { controls: controls.width, tab: tab.width }
    })
    expect(fits.tab).toBeGreaterThanOrEqual(fits.controls + 86)
  }
})

test("business tools fit at small-laptop width, where navigation is a drawer", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 700 })
  for (const path of ["/tools/gst-invoice", "/tools/pos-billing", "/tools/gst-filing-prep"]) {
    await page.goto(path)
    await expect(page.locator("[class*='-workspace']").first()).toBeVisible()
    const overflow = await page.evaluate(() => [...document.querySelectorAll("[class*='-workspace'] *")].filter((el) => {
      const r = el.getBoundingClientRect()
      return r.width > 0 && r.right > window.innerWidth + 1 && !el.closest(".overflow-x-auto")
    }).length)
    expect(overflow, path).toBe(0)
  }
})

test("Skip to content is the first Tab stop and moves focus to the page", async ({ page }) => {
  await page.goto("/tools/merge-pdfs")
  const skip = page.getByRole("link", { name: "Skip to content" })
  await expect(skip).not.toBeInViewport()
  await expect(async () => {
    await page.locator("body").focus()
    await page.keyboard.press("Tab")
    await expect(skip).toBeFocused({ timeout: 500 })
  }).toPass()
  await expect(skip).toBeInViewport()
  await page.keyboard.press("Enter")
  await expect(page.locator("#main-content")).toBeFocused()
  await expect(page.locator("main #main-content")).toHaveCount(1)
  expect(new URL(page.url()).hash).toBe("")
})

test("the sidebar's tool search shows where focus is", async ({ page }) => {
  await page.goto("/tools/merge-pdfs")
  const search = page.getByRole("complementary", { name: "PDF Studio tools" }).getByRole("searchbox", { name: "Search tools" })
  const ring = () => search.evaluate((input) => getComputedStyle(input.parentElement!).boxShadow)
  expect(await ring()).toBe("none")
  await search.focus()
  await expect.poll(ring).not.toBe("none")
})

test("the home page lists every working tool and nothing planned", async ({ page }) => {
  await page.goto("/dashboard")
  const toolkit = page.getByRole("region", { name: "Every tool" })
  for (const name of ["POS Billing", "GST Filing Prep", "Alternate & Mix", "Flip / Mirror", "Crop & Resize", "PDF to ZIP", "Screen Recorder", "Device Mockups", "Design Editor"]) {
    await expect(toolkit.getByRole("link").filter({ hasText: name }).first()).toBeVisible()
  }
  await expect(toolkit.getByText("Planned", { exact: true })).toHaveCount(0)
})
