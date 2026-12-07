import { devices, expect, test } from "@playwright/test"

/** What Chrome hands the page when the site can be installed. The real one needs a non-incognito profile. */
async function offerInstall(page: import("@playwright/test").Page, outcome: "accepted" | "dismissed") {
  await page.evaluate((outcome) => {
    const event = new Event("beforeinstallprompt") as Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> }
    event.prompt = async () => { (window as unknown as { prompted: number }).prompted = ((window as unknown as { prompted?: number }).prompted ?? 0) + 1 }
    event.userChoice = Promise.resolve({ outcome })
    window.dispatchEvent(event)
  }, outcome)
}

test("Install app shows when the browser offers it, opens the browser's dialog, and goes away once installed", async ({ page }) => {
  await page.goto("/dashboard")
  const button = page.getByRole("button", { name: "Install app" })
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible()
  await expect(button).toHaveCount(0)

  await offerInstall(page, "dismissed")
  await expect(button).toBeVisible()
  await button.click()
  await expect.poll(() => page.evaluate(() => (window as unknown as { prompted?: number }).prompted)).toBe(1)
  // Dismissed: the event is used up, so the button waits for the browser to offer again.
  await expect(button).toHaveCount(0)

  await offerInstall(page, "accepted")
  await page.getByRole("button", { name: "Workspace settings" }).click()
  await page.getByRole("menuitem", { name: "Install as an app" }).click()
  await expect.poll(() => page.evaluate(() => (window as unknown as { prompted?: number }).prompted)).toBe(2)
  await expect(page.getByRole("menu")).toHaveCount(0)
  await expect(button).toHaveCount(0)
  await page.getByRole("button", { name: "Workspace settings" }).click()
  await expect(page.getByRole("menuitem", { name: "Install as an app" })).toHaveCount(0)
})

test("tools and editors keep the corner clear; the settings menu still offers it", async ({ page }) => {
  for (const path of ["/tools/merge-pdfs", "/design"]) {
    await page.goto(path)
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible()
    await offerInstall(page, "accepted")
    await expect(page.getByRole("button", { name: "Install app" })).toHaveCount(0)
  }
  await page.goto("/tools/merge-pdfs")
  await expect(page.getByRole("button", { name: /Star Merge PDFs/ })).toBeVisible()
  await offerInstall(page, "accepted")
  await page.getByRole("button", { name: "Workspace settings" }).first().click()
  await expect(page.getByRole("menuitem", { name: "Install as an app" })).toBeVisible()
})

test.describe("on an iPhone", () => {
  const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch } = devices["iPhone 13"]
  test.use({ viewport, userAgent, deviceScaleFactor, isMobile, hasTouch })

  test("Install app explains Add to Home Screen", async ({ page }) => {
    await page.goto("/dashboard")
    await page.getByRole("button", { name: "Install app" }).click()
    const dialog = page.getByRole("dialog", { name: "Install HellYeah" })
    await expect(dialog).toBeVisible()
    await expect(dialog).toContainText("Add to Home Screen")
    await dialog.getByRole("button", { name: "Close" }).click()
    await expect(dialog).toHaveCount(0)
  })
})
