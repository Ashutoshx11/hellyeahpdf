import { test as base, type Page } from "@playwright/test"

export * from "@playwright/test"

/**
 * Pages are server-rendered and tool screens load in their own chunk, so buttons and file inputs exist a moment
 * before React is listening to them. A click or setInputFiles in that gap is silently lost, which made tests flaky
 * on slower loads (like the live site). This waits until every button and input on the page is wired up.
 */
export async function whenInteractive(page: Page) {
  await page
    .waitForFunction(() => {
      const main = document.querySelector("main")
      if (!main) return false
      const controls = main.querySelectorAll("button, input")
      return controls.length > 0 && [...controls].every((element) => Object.keys(element).some((key) => key.startsWith("__reactProps")))
    }, null, { timeout: 20_000 })
    // A page whose controls aren't all React's (or that has none) shouldn't fail here; the test's own checks will.
    .catch(() => undefined)
}

/** `test` whose page waits for interactivity after every goto and reload. */
export const test = base.extend({
  page: async ({ page }, provide) => {
    const goto = page.goto.bind(page)
    const reload = page.reload.bind(page)
    page.goto = async (...args) => { const response = await goto(...args); await whenInteractive(page); return response }
    page.reload = async (...args) => { const response = await reload(...args); await whenInteractive(page); return response }
    await provide(page)
  },
})
