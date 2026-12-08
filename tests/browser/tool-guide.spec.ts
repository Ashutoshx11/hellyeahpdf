import { expect, test } from "@playwright/test"

test("a tool page explains itself under the tool, in plain HTML that fits a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const response = await page.request.get("/tools/merge-pdfs")
  const html = await response.text()
  // Search engines get the guide in the first response, without running any script.
  expect(html).toContain("How to merge PDF files")
  expect(html).toContain("How many files can I combine?")

  await page.goto("/tools/merge-pdfs")
  const guide = page.getByTestId("tool-guide")
  await guide.scrollIntoViewIfNeeded()
  await expect(guide.getByRole("heading", { level: 2, name: "How to merge PDF files" })).toBeVisible()
  await expect(guide.locator("ol > li")).toHaveCount(3)
  await expect(guide.locator("dt")).toHaveCount(4)
  // The tool still comes first: the drop zone is above the guide.
  const dropBox = await page.getByText(/choose up to 30 files/i).first().boundingBox()
  const guideBox = await guide.boundingBox()
  expect(dropBox!.y).toBeLessThan(guideBox!.y)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
})

test("tools without a guide, and editors, show none", async ({ page }) => {
  for (const path of ["/tools/screen-recorder", "/tools/reverse-pages", "/pdf"]) {
    await page.goto(path)
    await expect(page.getByTestId("tool-guide")).toHaveCount(0)
  }
})
