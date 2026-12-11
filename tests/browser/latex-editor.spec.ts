import { readFile } from "node:fs/promises"
import { expect, test } from "./support/test"
import JSZip from "jszip"

const BROKEN = String.raw`\documentclass{article}
\begin{document}
Hello \textbff{world}.
\end{document}
`

test("LaTeX compiles to a PDF in the browser, with readable errors and a Word copy", async ({ page }) => {
  // The first compile downloads the engine (~41 MB) and builds its file system.
  test.setTimeout(240_000)
  const errors: string[] = []
  page.on("pageerror", (error) => errors.push(error.message))
  const remote: string[] = []
  page.on("request", (request) => { if (!request.url().startsWith("http://localhost") && !request.url().startsWith("http://127.0.0.1") && !request.url().startsWith("blob:") && !request.url().startsWith("data:")) remote.push(request.url()) })

  await page.goto("/tools/latex-editor")
  await expect(page.getByText("Press Compile PDF", { exact: true })).toBeVisible()

  // The starter resume compiles and is shown in the preview.
  await page.getByRole("button", { name: "Compile PDF" }).click()
  await expect(page.getByText("Compiled", { exact: true })).toBeVisible({ timeout: 200_000 })
  const pending = page.waitForEvent("download")
  await page.getByRole("button", { name: "Download PDF" }).click()
  const pdf = await readFile((await (await pending).path())!)
  expect(pdf.subarray(0, 5).toString()).toBe("%PDF-")

  // The Word copy carries the document's text.
  const word = page.waitForEvent("download")
  await page.getByRole("button", { name: "Word (.docx)" }).click()
  const docx = await word
  expect(docx.suggestedFilename()).toMatch(/\.docx$/)
  const xml = await (await JSZip.loadAsync(await readFile((await docx.path())!))).file("word/document.xml")!.async("string")
  expect(xml.length).toBeGreaterThan(1000)

  // A typo gives a plain error with the line, and the line button moves the caret there. Ctrl+Enter compiles.
  const editor = page.getByRole("textbox", { name: "LaTeX source" })
  await editor.fill(BROKEN)
  await editor.press("Control+Enter")
  const alert = page.getByRole("main").getByRole("alert")
  await expect(alert).toContainText("Undefined control sequence", { timeout: 60_000 })
  await alert.getByRole("button", { name: /Line 3/ }).click()
  await expect.poll(() => editor.evaluate((element: HTMLTextAreaElement) => element.value.slice(0, element.selectionStart).split("\n").length)).toBe(3)

  // Fixing it compiles again.
  await editor.fill(BROKEN.replace("textbff", "textbf"))
  await editor.press("Control+Enter")
  await expect(page.getByText("Compiled", { exact: true })).toBeVisible({ timeout: 60_000 })
  await expect(alert).toHaveCount(0)

  expect(remote).toEqual([])
  expect(errors).toEqual([])
})

test("opening a .tex file loads it into the editor and names the download after it", async ({ page }) => {
  await page.goto("/tools/latex-editor")
  await page.getByLabel("Open a .tex file").setInputFiles({ name: "notes.tex", mimeType: "application/x-tex", buffer: Buffer.from(BROKEN) })
  await expect(page.getByRole("textbox", { name: "LaTeX source" })).toHaveValue(BROKEN)
  await expect(page.getByLabel("File name")).toHaveValue("notes")
})
