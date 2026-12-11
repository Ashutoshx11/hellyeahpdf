import { expect, test, type Page } from "./support/test"
import { PDFDocument } from "pdf-lib"

// A file dropped outside a tool's drop zone used to fall through to the browser, which opens it in the tab and
// leaves the app (and whatever was in progress). The workspace now refuses drops nothing took; drop zones still work.

/** Drags a file over `selector` and drops it there; reports whether the page cancelled each event. */
function dropOn(page: Page, selector: string, files: { name: string; type: string; base64: string }[]) {
  return page.evaluate(({ selector, files }) => {
    const data = new DataTransfer()
    for (const file of files) data.items.add(new File([Uint8Array.from(atob(file.base64), (char) => char.charCodeAt(0))], file.name, { type: file.type }))
    const target = document.querySelector(selector)!
    const fire = (type: string) => { const event = new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: data }); target.dispatchEvent(event); return event }
    fire("dragenter")
    const over = fire("dragover")
    const drop = fire("drop")
    return { overCancelled: over.defaultPrevented, dropEffect: data.dropEffect, dropCancelled: drop.defaultPrevented }
  }, { selector, files })
}

const video = { name: "clip.mp4", type: "video/mp4", base64: btoa("not really a video") }

for (const path of ["/dashboard", "/tools/social-resize-video", "/tools/merge-pdfs", "/tools/compress-video"]) {
  test(`a file dropped outside a drop zone on ${path} is refused, and the page stays`, async ({ page }) => {
    await page.goto(path)
    const result = await dropOn(page, "h1", [video])
    expect(result).toEqual({ overCancelled: true, dropEffect: "none", dropCancelled: true })
    await expect(page).toHaveURL(new RegExp(`${path.replace(/\//g, "\\/")}$`))
  })
}

test("a drop zone still takes the files dropped on it", async ({ page }) => {
  await page.goto("/tools/merge-pdfs")
  const pdf = async () => { const doc = await PDFDocument.create(); doc.addPage([400, 560]); return Buffer.from(await doc.save()).toString("base64") }
  const files = [{ name: "one.pdf", type: "application/pdf", base64: await pdf() }, { name: "two.pdf", type: "application/pdf", base64: await pdf() }]
  const zone = await page.getByText("Drop PDFs here", { exact: true }).evaluate((element) => { element.setAttribute("data-test-drop", ""); return true })
  expect(zone).toBe(true)
  const result = await dropOn(page, "[data-test-drop]", files)
  expect(result.dropCancelled).toBe(true)
  await expect(page.getByText(/2 files · 2 pages/)).toBeVisible()
})
