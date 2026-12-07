import { expect, test, type Page } from "./support/test"

// Image, video and audio tools are drawn as what they are: their own studio's art, icons and words, never a PDF's.

async function openPalette(page: Page) {
  const palette = page.getByRole("dialog", { name: "Search everything" })
  await expect(async () => {
    if (!(await palette.isVisible())) await page.keyboard.press("Control+k")
    await expect(palette).toBeVisible({ timeout: 1000 })
  }).toPass()
  return palette
}

for (const { studio, path, tool, query, studioName } of [
  { studio: "video", path: "/video", tool: "Compress Video", query: "compress", studioName: "Video Studio" },
  { studio: "image", path: "/image", tool: "Compress Images", query: "image", studioName: "Image Studio" },
]) {
  test(`${studioName} shows ${studio} art and no PDF art or wording`, async ({ page }) => {
    await page.goto(path)
    const main = page.locator("main")
    await expect(main.getByRole("heading", { level: 1, name: studioName })).toBeVisible()
    await expect(main).not.toContainText("PDF")

    // Every working tool's card carries this studio's illustration, not the generic document page.
    const card = main.getByRole("link", { name: new RegExp(tool) })
    await expect(card.locator(`linearGradient[id="studio-surface-${studio}"]`)).toHaveCount(1)
    await expect(main.locator('linearGradient[id="univ-surface"]')).toHaveCount(0)
    await expect(main.locator('linearGradient[id^="studio-surface-"]:not([id="studio-surface-' + studio + '"])')).toHaveCount(0)

    const palette = await openPalette(page)
    // Only the PDF editor takes a picked file, so the PDF action isn't listed here unless searched for.
    await expect(palette.getByRole("option", { name: /Open a PDF/ })).toHaveCount(0)
    await palette.getByRole("combobox").fill(query)
    const first = palette.getByRole("option").first()
    await expect(first).toContainText(studioName)
    await expect(first).not.toContainText("PDF")
    await palette.getByRole("combobox").fill("open a pdf")
    await expect(palette.getByRole("option", { name: /Open a PDF in the editor/ })).toBeVisible()
  })
}

test("PDF Studio and Home still list the PDF open action", async ({ page }) => {
  for (const path of ["/dashboard", "/pdf"]) {
    await page.goto(path)
    const palette = await openPalette(page)
    await expect(palette.getByRole("option", { name: /Open a PDF in the editor/ })).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(palette).toHaveCount(0)
  }
})

test("a photo-only workflow template shows photos, a PDF one a document", async ({ page }) => {
  await page.goto("/workflow")
  const photos = page.locator("main").getByRole("link", { name: /Clean photos for sharing/ })
  await expect(photos.locator('linearGradient[id="studio-surface-image"]')).toHaveCount(1)
  const pdf = page.locator("main").getByRole("link", { name: /Merge → compress → download/ })
  await expect(pdf.locator('linearGradient[id="univ-surface"]')).toHaveCount(1)
})

test("Recent files shows each file with its tool's icon, and the sidebar tagline fits", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("hell-yeah-pdf-history", JSON.stringify([
      { fileName: "clip.mp4", path: "/tools/compress-video", title: "Compress Video", at: "2026-12-02T10:00:00.000Z" },
    ]))
  })
  await page.goto("/recent-files")
  const row = page.getByRole("list", { name: "Recently downloaded files" }).getByRole("listitem").first()
  await expect(row).toContainText("clip.mp4")
  await expect(row.locator("svg").first()).toBeVisible()

  const tagline = page.getByText("The creative studio in your browser.", { exact: true }).first()
  await expect(tagline).toBeVisible()
  expect(await tagline.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true)
})

test("an unknown URL gets a themed 404 with a way home", async ({ page }) => {
  const response = await page.request.get("/no-such-page")
  expect(response.status()).toBe(404)
  const html = await response.text()
  expect(html).toContain("<title>Page not found · HellYeah</title>")
  expect(html).toContain("This page doesn’t exist")
  expect(html).toContain('href="/dashboard"')
})

test("studio cards show their whole description, or have it on hover", async ({ page }) => {
  for (const path of ["/video", "/audio"]) {
    await page.goto(path)
    const descriptions = page.getByRole("main").locator("a p")
    expect(await descriptions.count()).toBeGreaterThan(3)
    const cut = await descriptions.evaluateAll((elements) => elements.flatMap((element) => {
      const text = element.textContent ?? ""
      if (element.getAttribute("title") !== text) return [`no title: ${text}`]
      return element.scrollHeight > element.clientHeight + 1 ? [`cut off: ${text}`] : []
    }))
    expect(cut, path).toEqual([])
  }
})
