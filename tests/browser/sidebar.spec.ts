import { expect, test } from "@playwright/test"

test("every tool category opens into its tools, the current page's category starts open, and search narrows them", async ({ page }) => {
  await page.goto("/tools/sign-pdf")
  const sidebar = page.getByRole("navigation").filter({ has: page.getByText("Resources") })
  // On a tool page its category is open, with the tool marked as the current page.
  await expect(sidebar.getByRole("button", { name: /Edit & Annotate/ })).toHaveAttribute("aria-expanded", "true")
  await expect(sidebar.getByRole("link", { name: "Sign PDF" })).toHaveAttribute("aria-current", "page")

  // Each category opens like Business does, one at a time.
  for (const [category, tool] of [["Create & Convert", "Office to PDF"], ["Convert → Other", "PDF to Word"], ["Security & Privacy", "Unlock PDF"], ["Business", "GST Invoice"]]) {
    await sidebar.getByRole("button", { name: new RegExp(category) }).click()
    await expect(sidebar.getByRole("button", { name: new RegExp(category) })).toHaveAttribute("aria-expanded", "true")
    await expect(sidebar.getByRole("link", { name: tool, exact: true })).toBeVisible()
  }
  await expect(sidebar.getByRole("button", { name: /Edit & Annotate/ })).toHaveAttribute("aria-expanded", "false")
  // Categories that aren't built yet still say so.
  await expect(sidebar.getByRole("link", { name: /AI Tools\s*Soon/ })).toBeVisible()

  await sidebar.getByRole("button", { name: /Security & Privacy/ }).click()
  await sidebar.getByRole("link", { name: "Unlock PDF" }).click()
  await expect(page).toHaveURL(/\/tools\/unlock-pdf$/)

  await page.getByRole("searchbox", { name: "Search tools" }).first().fill("pdf to")
  await expect(sidebar.getByRole("link", { name: "PDF to Word" })).toBeVisible()
  await expect(sidebar.getByRole("link", { name: "PDF to ZIP" })).toBeVisible()
  await expect(sidebar.getByRole("link", { name: "Unlock PDF" })).toHaveCount(0)
})
