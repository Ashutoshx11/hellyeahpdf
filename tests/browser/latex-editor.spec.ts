import { readFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import type { Page } from "@playwright/test"
import { expect, test } from "./support/test"
import JSZip from "jszip"

async function pdfText(bytes: Uint8Array) {
  const load = createRequire(join(process.cwd(), "package.json"))
  const pdfjs = await import(pathToFileURL(load.resolve("pdfjs-dist/legacy/build/pdf.mjs")).href)
  const document = await pdfjs.getDocument({ data: bytes.slice(), useWorkerFetch: false, isEvalSupported: false }).promise
  const texts: string[] = []
  for (let number = 1; number <= document.numPages; number += 1) texts.push((await (await document.getPage(number)).getTextContent()).items.map((item: { str?: string }) => item.str ?? "").join(" "))
  return texts.join("\n")
}

/** Replaces the open file's text, as if pasted (so brackets aren't closed twice). */
async function setSource(page: Page, text: string) {
  const editor = page.getByRole("textbox", { name: /^LaTeX source/ })
  await editor.click()
  await page.keyboard.press("ControlOrMeta+a")
  await page.keyboard.insertText(text)
  return editor
}

/** The open file's text, line by line from the editor's DOM. */
const sourceOf = (page: Page) => page.locator(".cm-content .cm-line").allInnerTexts().then((lines) => lines.map((line) => line.replace(/\n$/, "")).join("\n"))
const cursorLine = (page: Page) => page.locator(".cm-lineNumbers .cm-activeLineGutter").innerText()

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
  const site = new URL(test.info().project.use.baseURL!).origin
  page.on("request", (request) => { const url = new URL(request.url()); if (/^https?:$/.test(url.protocol) && url.origin !== site) remote.push(request.url()) })

  await page.goto("/tools/latex-editor")
  await expect(page.getByText("Compile to see your PDF here.", { exact: true })).toBeVisible()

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
  // Compiling as you type is switched off here, so each step compiles exactly once.
  await page.getByRole("switch", { name: /Compile as I type/ }).click()
  const editor = await setSource(page, BROKEN)
  await editor.press("Control+Enter")
  const alert = page.getByRole("main").getByRole("alert")
  await expect(alert).toContainText("Undefined control sequence", { timeout: 60_000 })
  // The line is marked in the editor too.
  await expect(page.locator(".cm-lintRange-error")).toHaveCount(1)
  await page.locator(".cm-line").first().click()
  await alert.getByRole("button", { name: /line 3/i }).click()
  await expect.poll(() => cursorLine(page)).toBe("3")

  // Fixing it compiles again.
  await setSource(page, BROKEN.replace("textbff", "textbf"))
  await editor.press("Control+Enter")
  await expect(page.getByText("Compiled", { exact: true })).toBeVisible({ timeout: 60_000 })
  await expect(alert).toHaveCount(0)

  expect(remote).toEqual([])
  expect(errors).toEqual([])
})

test("opening a .tex file loads it into the editor and names the download after it", async ({ page }) => {
  await page.goto("/tools/latex-editor")
  await page.getByLabel("Open a .tex file or a project ZIP").setInputFiles({ name: "notes.tex", mimeType: "application/x-tex", buffer: Buffer.from(BROKEN) })
  await expect.poll(() => sourceOf(page)).toBe(BROKEN)
  await expect(page.getByLabel("File name")).toHaveValue("notes")
})

const PAPER = String.raw`\documentclass[conference]{IEEEtran}
\usepackage{algorithm}
\usepackage{algpseudocode}
\usepackage[style=ieee]{biblatex}
\addbibresource{refs.bib}
\begin{document}
\title{On-demand packages}
\maketitle
As shown in \cite{knuth84}.
\begin{algorithm}\caption{Count}\begin{algorithmic}\State $x \gets 1$\end{algorithmic}\end{algorithm}
\printbibliography
\end{document}
`
const REFS = "@book{knuth84, author={Donald Knuth}, title={The TeXbook}, year={1984}, publisher={Addison-Wesley}}\n"

test("packages beyond the preloaded set, Biber and XeLaTeX all work, with no request for a file the site lacks", async ({ page }) => {
  test.setTimeout(300_000)
  const errors: string[] = []
  page.on("pageerror", (error) => errors.push(error.message))
  const onDemand: Array<{ url: string; status: number }> = []
  page.context().on("response", (response) => { if (response.url().includes("/latex/1.4.1/tl/")) onDemand.push({ url: response.url(), status: response.status() }) })

  await page.goto("/tools/latex-editor")
  await page.getByLabel("Add pictures, .bib, .sty or more .tex files").setInputFiles({ name: "refs.bib", mimeType: "text/plain", buffer: Buffer.from(REFS) })
  await page.getByRole("tab", { name: "main.tex" }).click()
  const editor = await setSource(page, PAPER)
  await editor.press("Control+Enter")
  await expect(page.getByText("Compiled", { exact: true })).toBeVisible({ timeout: 240_000 })
  const pending = page.waitForEvent("download")
  await page.getByRole("button", { name: "Download PDF" }).click()
  const text = await pdfText(new Uint8Array(await readFile((await (await pending).path())!)))
  expect(text).toContain("On-demand packages")
  expect(text).toContain("Knuth")
  expect(text).toContain("Algorithm 1")
  // IEEEtran and algorithms came from tl/; nothing was asked for that the site doesn't have.
  expect(onDemand.some(({ url }) => url.endsWith("/IEEEtran.cls"))).toBe(true)
  expect(onDemand.some(({ url }) => url.endsWith("/algorithm.sty"))).toBe(true)
  expect(onDemand.filter(({ status }) => status !== 200)).toEqual([])

  // fontspec switches Automatic to XeLaTeX.
  await setSource(page, String.raw`\documentclass{article}
\usepackage{fontspec}
\setmainfont{TeX Gyre Pagella}
\begin{document}
Price: ₹100, café.
\end{document}
`)
  await expect(page.getByText("Using XeLaTeX, for fontspec.", { exact: false })).toBeVisible()
  await editor.press("Control+Enter")
  await expect(page.getByText("Compiled", { exact: true })).toBeVisible({ timeout: 240_000 })
  const xetex = page.waitForEvent("download")
  await page.getByRole("button", { name: "Download PDF" }).click()
  expect(await pdfText(new Uint8Array(await readFile((await (await xetex).path())!)))).toContain("café")
  expect(errors).toEqual([])
})

const PROJECT_MAIN = String.raw`\documentclass{article}
\begin{document}
\section{Start}\label{sec:start}
First paragraph in main.
\input{sections/intro}
As shown in \cite{knuth84}.
\bibliographystyle{plain}
\bibliography{refs}
\end{document}
`
const INTRO = String.raw`\section{Introduction}
Some words about the introduction, long enough to make a full line of text on the page.
Here is a \textbff{typo}.
`

test("a ZIP project opens with its files, errors point into the right file, and SyncTeX links the PDF and source", async ({ page }) => {
  test.setTimeout(240_000)
  const errors: string[] = []
  page.on("pageerror", (error) => errors.push(error.message))
  await page.goto("/tools/latex-editor")

  // An Overleaf-style ZIP: everything in one folder, plus the folder macOS adds.
  const zip = new JSZip()
  zip.file("paper/main.tex", PROJECT_MAIN)
  zip.file("paper/sections/intro.tex", INTRO)
  zip.file("paper/refs.bib", REFS)
  zip.file("__MACOSX/paper/._main.tex", "junk")
  await page.getByLabel("Open a .tex file or a project ZIP").setInputFiles({ name: "paper.zip", mimeType: "application/zip", buffer: await zip.generateAsync({ type: "nodebuffer" }) })
  for (const name of ["main.tex", "refs.bib", "sections/intro.tex"]) await expect(page.getByRole("tab", { name })).toBeVisible()
  await expect(page.getByRole("tab")).toHaveCount(3)
  await expect(page.getByLabel("File name")).toHaveValue("main")
  const outline = page.getByRole("navigation", { name: "Document outline" })
  await expect(outline.getByRole("button", { name: "Start" })).toBeVisible()
  await expect(outline.getByRole("button", { name: "Introduction" })).toBeVisible()

  // The error is in sections/intro.tex; its button opens that file at the line.
  await page.getByRole("button", { name: "Compile PDF" }).click()
  const alert = page.getByRole("main").getByRole("alert")
  await expect(alert).toContainText("Undefined control sequence", { timeout: 200_000 })
  await alert.getByRole("button", { name: "sections/intro.tex, line 3" }).click()
  await expect(page.getByRole("tab", { name: /sections\/intro\.tex/ })).toHaveAttribute("aria-selected", "true")
  await expect.poll(() => cursorLine(page)).toBe("3")

  // Fixing it compiles again on its own.
  await setSource(page, INTRO.replace("textbff", "textbf"))
  await expect(page.getByText("Compiled", { exact: true })).toBeVisible({ timeout: 60_000 })
  await expect(alert).toHaveCount(0)

  // Forward search: the cursor's line is marked in the PDF.
  await page.locator(".cm-line").nth(1).click()
  await page.getByRole("button", { name: "Find in PDF" }).click()
  const mark = page.locator("[data-page-number='1'] span.ring-2").first()
  await expect(mark).toBeAttached()
  expect((await mark.boundingBox())!.width).toBeGreaterThan(100)

  // Inverse search: double-clicking that place opens the file at that line.
  await page.getByRole("tab", { name: "main.tex" }).click()
  // The PDF scrolls smoothly to the mark; measure once it has stopped.
  await expect.poll(async () => { const before = (await mark.boundingBox())!.y; await page.waitForTimeout(200); return (await mark.boundingBox())!.y === before }).toBe(true)
  const box = (await mark.boundingBox())!
  await page.mouse.dblclick(box.x + box.width / 3, box.y + box.height / 2)
  await expect(page.getByRole("tab", { name: /sections\/intro\.tex/ })).toHaveAttribute("aria-selected", "true")
  await expect.poll(() => cursorLine(page)).toBe("2")

  // Autocomplete offers the project's labels inside \ref{}.
  await page.getByRole("tab", { name: "main.tex" }).click()
  await page.locator(".cm-line").nth(3).click()
  await page.keyboard.press("End")
  await page.keyboard.type(" See \\ref{")
  await expect(page.locator(".cm-tooltip-autocomplete")).toContainText("sec:start")
  // CodeMirror ignores Enter for 75 ms after the list opens, so a fast typist doesn't pick by accident.
  await page.waitForTimeout(150)
  await page.keyboard.press("Enter")
  await expect.poll(() => sourceOf(page)).toContain("See \\ref{sec:start}")

  // A picture dropped on the editor joins the project and isn't pasted in as text.
  const before = await sourceOf(page)
  const drop = await page.evaluateHandle(() => {
    const transfer = new DataTransfer()
    transfer.items.add(new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0])], "figure.png", { type: "image/png" }))
    return transfer
  })
  await page.locator(".cm-content").dispatchEvent("dragover", { dataTransfer: drop })
  await page.locator(".cm-content").dispatchEvent("drop", { dataTransfer: drop })
  await expect(page.getByRole("list", { name: "Project files" })).toContainText("figure.png")
  expect(await sourceOf(page)).toBe(before)

  // The project downloads as a ZIP with its folders.
  const pending = page.waitForEvent("download")
  await page.getByRole("button", { name: "Download the project as a ZIP" }).click()
  const saved = await JSZip.loadAsync(await readFile((await (await pending).path())!))
  expect(Object.keys(saved.files).filter((name) => !saved.files[name].dir).sort()).toEqual(["figure.png", "main.tex", "refs.bib", "sections/intro.tex"])
  expect(await saved.file("sections/intro.tex")!.async("string")).toContain("\\textbf{typo}")
  expect(errors).toEqual([])
})
