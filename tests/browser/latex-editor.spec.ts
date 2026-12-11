import { readFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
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
  const editor = page.getByRole("textbox", { name: "LaTeX source" })
  await page.getByLabel("Add pictures, .bib or .sty files").setInputFiles({ name: "refs.bib", mimeType: "text/plain", buffer: Buffer.from(REFS) })
  await editor.fill(PAPER)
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
  await editor.fill(String.raw`\documentclass{article}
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
