import { readFile } from "node:fs/promises"
import { expect, test, type Page } from "@playwright/test"
import { PDFDocument, StandardFonts } from "pdf-lib"

async function fixture(name: string, pages: number, width = 300) {
  const pdf = await PDFDocument.create()
  const font = await pdf.embedFont(StandardFonts.Helvetica)
  for (let index = 0; index < pages; index++) pdf.addPage([width + index * 10, 500]).drawText(`${name} ${index + 1}`, { x: 20, y: 450, size: 18, font })
  return { name: `${name}.pdf`, mimeType: "application/pdf", buffer: Buffer.from(await pdf.save()) }
}

async function open(page: Page, path: string, file: Awaited<ReturnType<typeof fixture>>, pages: number) {
  await page.goto(path)
  await page.locator('main input[type="file"]').setInputFiles(file)
  await expect(page.getByText(new RegExp(`1 file · ${pages} pages?`))).toBeVisible()
}

async function runTool(page: Page, action: string) {
  const download = page.waitForEvent("download")
  await page.getByRole("button", { name: action, exact: true }).click()
  const file = await download
  return { name: file.suggestedFilename(), document: await PDFDocument.load(await readFile((await file.path())!)) }
}

const sizes = (document: PDFDocument) => document.getPages().map((page) => [Math.round(page.getWidth()), Math.round(page.getHeight())])

const errors = new WeakMap<Page, string[]>()
test.beforeEach(({ page }) => {
  const list: string[] = []
  errors.set(page, list)
  page.on("pageerror", (error) => list.push(error.message))
})
test.afterEach(async ({ page }) => expect(errors.get(page)).toEqual([]))

test("a booklet of six pages prints on two sheets, both sides", async ({ page }) => {
  await open(page, "/tools/booklet", await fixture("zine", 6), 6)
  await expect(page.getByText(/2 sheets of paper, printed on both sides\. 2 blank pages are added/)).toBeVisible()
  await page.getByRole("button", { name: "US Letter" }).click()
  const output = await runTool(page, "Make booklet")
  expect(output.name).toBe("zine-booklet.pdf")
  expect(sizes(output.document)).toEqual(Array(4).fill([792, 612]))
  await expect(page.getByText("2 sheets to print on both sides (4 sides)")).toBeVisible()
})

test("pages per sheet goes up to 16, and blank pages and halves land where asked", async ({ page }) => {
  await open(page, "/tools/pages-per-sheet", await fixture("notes", 10), 10)
  await page.getByRole("button", { name: "9", exact: true }).click()
  await expect(page.getByText(/10 pages fit on 2 sheets/)).toBeVisible()
  expect(sizes((await runTool(page, "Create sheets")).document)).toEqual([[595, 842], [595, 842]])

  await open(page, "/tools/add-blank-pages", await fixture("form", 4), 4)
  await page.getByLabel("Where").selectOption("every")
  await page.getByRole("spinbutton", { name: "Every pages" }).fill("2")
  const padded = await runTool(page, "Add blank pages")
  expect(padded.name).toBe("form-with-blanks.pdf")
  expect(sizes(padded.document).map(([width]) => width)).toEqual([300, 310, 310, 320, 330, 330])
  await expect(page.getByText("2 blank pages added · 6 pages in all")).toBeVisible()

  await open(page, "/tools/split-pages-in-half", await fixture("spread", 2, 600), 2)
  const halves = await runTool(page, "Split & download")
  expect(halves.name).toBe("spread-halves.pdf")
  expect(sizes(halves.document)).toEqual([[300, 500], [300, 500], [305, 500], [305, 500]])
})
