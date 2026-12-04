import { readFile } from "node:fs/promises"
import { dirname } from "node:path"
import { expect, test, type Page } from "./support/test"
import { PDFBool, PDFDict, PDFDocument, PDFHexString, PDFName, StandardFonts, degrees, rgb, type PDFFont, type PDFPage } from "pdf-lib"
import { OPS, PermissionFlag, Util, getDocument } from "pdfjs-dist/legacy/build/pdf.mjs"

// Edit & annotate and security tools, run as a user would against the production build. Every test opens the
// downloaded file and checks what the tool promises: where things land, the text, the form, the encryption.

type Upload = { name: string; mimeType: string; buffer: Buffer }
const standardFontDataUrl = `${dirname(require.resolve("pdfjs-dist/package.json"))}/standard_fonts/`

async function upload(name: string, document: PDFDocument, options: { updateFieldAppearances?: boolean } = {}): Promise<Upload> {
  return { name, mimeType: "application/pdf", buffer: Buffer.from(await document.save(options)) }
}

async function download(page: Page, click: () => Promise<void>) {
  const pending = page.waitForEvent("download")
  await click()
  const file = await pending
  return { name: file.suggestedFilename(), bytes: await readFile((await file.path())!) }
}

const run = (page: Page, action: string) => download(page, () => page.getByRole("button", { name: action, exact: true }).click())

/** Opens a page tool with one PDF and waits until it has been read. */
async function open(page: Page, path: string, file: Upload, pages: number) {
  await page.goto(path)
  await page.locator('main input[type="file"]').setInputFiles(file)
  await expect(page.getByText(new RegExp(`1 file · ${pages} pages?`))).toBeVisible()
}

/** pdf.js's view of a PDF: per page, the size shown and each text item where it starts, top-left origin. */
async function shown(bytes: Uint8Array, password?: string) {
  const loading = getDocument({ data: new Uint8Array(bytes), password, standardFontDataUrl })
  const document = await loading.promise
  const pages = []
  for (let number = 1; number <= document.numPages; number++) {
    const page = await document.getPage(number)
    const viewport = page.getViewport({ scale: 1 })
    const items = (await page.getTextContent()).items.flatMap((item) => "str" in item && item.str.trim() ? [item] : [])
    const list = await page.getOperatorList()
    let matrix = [1, 0, 0, 1, 0, 0]
    const stack: number[][] = []
    const images: number[][] = []
    list.fnArray.forEach((fn, index) => {
      if (fn === OPS.save) stack.push(matrix)
      else if (fn === OPS.restore) matrix = stack.pop() ?? matrix
      else if (fn === OPS.transform) matrix = Util.transform(matrix, list.argsArray[index])
      else if (fn === OPS.paintImageXObject) images.push(Util.transform(viewport.transform, matrix))
    })
    pages.push({
      width: viewport.width, height: viewport.height, images,
      text: items.map((item) => item.str).join(" "),
      items: items.map((item) => {
        const [a, b, , , x, y] = Util.transform(viewport.transform, item.transform)
        return { text: item.str, x, y, size: Math.hypot(a, b), angle: Math.round((Math.atan2(-b, a) * 180) / Math.PI) || 0, width: item.width * (Math.hypot(a, b) / Math.hypot(item.transform[0], item.transform[1])) }
      }),
    })
  }
  const metadata = await document.getMetadata()
  const permissions = await document.getPermissions()
  const labels = await document.getPageLabels()
  await loading.destroy()
  return { pages, metadata, permissions, labels }
}

const errors = new WeakMap<Page, string[]>()
test.beforeEach(({ page }) => {
  const list: string[] = []
  errors.set(page, list)
  page.on("pageerror", (error) => list.push(error.message))
})
test.afterEach(async ({ page }) => expect(errors.get(page)).toEqual([]))

/** Five awkward pages: A4, A4 turned 90°, a reversed media box, a 200 × 120 label and a cropped Letter page turned 270°. */
async function awkwardPages() {
  const document = await PDFDocument.create()
  const font = await document.embedFont(StandardFonts.Helvetica)
  const add = (size: [number, number], build: (page: PDFPage) => void = () => {}) => {
    const page = document.addPage(size)
    page.drawText("Body text", { x: 30, y: 60, size: 9, font })
    build(page)
  }
  add([595, 842])
  add([595, 842], (page) => page.setRotation(degrees(90)))
  add([612, 792], (page) => page.node.set(PDFName.of("MediaBox"), document.context.obj([0, 792, 612, 0])))
  add([200, 120])
  add([612, 792], (page) => { page.node.set(PDFName.of("CropBox"), document.context.obj([40, 50, 560, 700])); page.setRotation(degrees(270)) })
  return upload("awkward.pdf", document)
}

test("header and footer land along the visible edges of turned, reversed, cropped and small pages, in Cyrillic too", async ({ page }) => {
  await open(page, "/tools/header-footer", await awkwardPages(), 5)
  await page.getByLabel("Top left").fill("Отчёт {n}")
  const output = await run(page, "Add header & footer")
  expect(output.name).toBe("awkward-stamped.pdf")
  const { pages } = await shown(output.bytes)
  expect(pages.map((item) => [Math.round(item.width), Math.round(item.height)])).toEqual([[595, 842], [842, 595], [612, 792], [200, 120], [650, 520]])
  for (const [index, sheet] of pages.entries()) {
    const margin = Math.min(28, Math.min(sheet.width, sheet.height) * 0.1)
    const header = sheet.items.find((item) => item.text === `Отчёт ${index + 1}`)
    const footer = sheet.items.find((item) => item.text === `Page ${index + 1} of 5`)
    const file = sheet.items.find((item) => item.text === "awkward")
    expect(header, `page ${index + 1} header`).toBeTruthy()
    expect(footer, `page ${index + 1} footer`).toBeTruthy()
    expect(file, `page ${index + 1} file name`).toBeTruthy()
    for (const item of [header!, footer!, file!]) expect(item.angle, `page ${index + 1} ${item.text} reads level`).toBe(0)
    expect(header!.x).toBeCloseTo(margin, 0)
    expect(header!.y).toBeGreaterThan(margin)
    expect(header!.y).toBeLessThan(margin + 14)
    expect(file!.x).toBeCloseTo(margin, 0)
    expect(footer!.y).toBeCloseTo(sheet.height - margin, 0)
    // Right-aligned, and the whole footer stays on the page (on the 200 pt label it is drawn smaller to fit).
    expect(footer!.x + footer!.width).toBeLessThanOrEqual(sheet.width - margin + 1)
    expect(footer!.x).toBeGreaterThan(sheet.width / 2 - 1)
  }
})

test("a watermark is centred on the page as shown, turned or reversed, and Hindi stays real text", async ({ page }) => {
  await open(page, "/tools/add-watermark", await awkwardPages(), 5)
  await page.getByLabel("Watermark text").fill("गोपनीय")
  const output = await run(page, "Add watermark")
  const { pages } = await shown(output.bytes)
  for (const [index, sheet] of pages.entries()) {
    const mark = sheet.items.find((item) => item.text.includes("गोपनीय"))
    expect(mark, `page ${index + 1} watermark`).toBeTruthy()
    expect(mark!.angle).toBe(45)
    // The middle of the text's baseline, half its width along 45°, sits near the centre of the page as shown.
    const middle = [mark!.x + (mark!.width / 2) * Math.SQRT1_2, mark!.y - (mark!.width / 2) * Math.SQRT1_2]
    expect(Math.abs(middle[0] - sheet.width / 2), `page ${index + 1} across`).toBeLessThan(sheet.width * 0.08)
    expect(Math.abs(middle[1] - sheet.height / 2), `page ${index + 1} down`).toBeLessThan(sheet.height * 0.12)
  }
})

test("Bates numbers and page numbers count the chosen pages on every kind of page", async ({ page }) => {
  await open(page, "/tools/bates-numbering", await awkwardPages(), 5)
  await page.getByLabel("Prefix").fill("ACME-")
  await page.getByLabel("Start at").fill("7")
  const bates = await shown((await run(page, "Add Bates numbers")).bytes)
  expect(bates.pages.map((sheet) => sheet.items.find((item) => item.text.startsWith("ACME-"))?.text)).toEqual(["ACME-000007", "ACME-000008", "ACME-000009", "ACME-000010", "ACME-000011"])
  for (const sheet of bates.pages) {
    const stamp = sheet.items.find((item) => item.text.startsWith("ACME-"))!
    expect(stamp.x + stamp.width).toBeLessThanOrEqual(sheet.width + 0.5)
    expect(stamp.y).toBeGreaterThan(sheet.height * 0.8)
  }

  await open(page, "/tools/page-numbers", await awkwardPages(), 5)
  await page.getByRole("textbox", { name: /^Pages / }).fill("2-5")
  const numbered = await shown((await run(page, "Add page numbers")).bytes)
  expect(numbered.pages.map((sheet) => sheet.items.filter((item) => item.text.startsWith("Page")).map((item) => item.text))).toEqual([[], ["Page 1 of 5"], ["Page 2 of 5"], ["Page 3 of 5"], ["Page 4 of 5"]])
})

test("a signature lands where it was placed, at the size shown, on a turned page with a reversed media box", async ({ page }) => {
  const document = await PDFDocument.create()
  const font = await document.embedFont(StandardFonts.Helvetica)
  const sheet = document.addPage([600, 800])
  sheet.drawText("Sign here", { x: 40, y: 740, size: 18, font })
  sheet.node.set(PDFName.of("MediaBox"), document.context.obj([0, 800, 600, 0]))
  sheet.setRotation(degrees(90))
  await page.goto("/tools/sign-pdf")
  await page.getByLabel("Choose a PDF to sign").setInputFiles(await upload("lease.pdf", document))
  await expect(page.getByText("Page 1 of 1")).toBeVisible()
  await page.getByLabel("Your name").fill("Asha Rao")
  await page.getByRole("button", { name: "Use this signature" }).click()
  await expect(page.locator('[data-page-ready="true"]')).toBeVisible()
  const canvas = (await page.locator('canvas[aria-label="Page 1"]').boundingBox())!
  // Shown turned: wider than tall.
  expect(canvas.width).toBeGreaterThan(canvas.height)
  await page.mouse.click(canvas.x + canvas.width * 0.7, canvas.y + canvas.height * 0.8)
  const placed = (await page.getByRole("group", { name: "Placed signature" }).boundingBox())!
  const expected = [(placed.x - canvas.x) / canvas.width, (placed.y - canvas.y) / canvas.height, placed.width / canvas.width, placed.height / canvas.height]

  const output = await download(page, () => page.getByRole("button", { name: "Sign & download" }).click())
  const [signed] = (await shown(output.bytes)).pages
  expect(signed.images).toHaveLength(1)
  const [a, b, c, d, e, f] = signed.images[0]
  // Upright in the view (not mirrored or turned), and in the box the preview showed.
  expect(a).toBeGreaterThan(0)
  expect(d).toBeLessThan(0)
  expect(Math.abs(b) + Math.abs(c)).toBeLessThan(1e-6)
  const actual = [e / signed.width, (f + d) / signed.height, a / signed.width, -d / signed.height]
  actual.forEach((value, index) => expect(value, `box ${index}: ${actual} vs ${expected}`).toBeCloseTo(expected[index], 2))
  expect(signed.text).toContain("Sign here")
})

/** One page of a contract: lines of text (pieces in their own font) and a coloured logo. */
async function contract(name: string, lines: Array<Array<[string, "regular" | "bold"]>>, logo: [number, number, number]) {
  const document = await PDFDocument.create()
  const fonts: Record<"regular" | "bold", PDFFont> = { regular: await document.embedFont(StandardFonts.Helvetica), bold: await document.embedFont(StandardFonts.HelveticaBold) }
  const sheet = document.addPage([400, 500])
  lines.forEach((pieces, index) => {
    let x = 30
    for (const [text, weight] of pieces) {
      sheet.drawText(text, { x, y: 440 - index * 30, size: 14, font: fonts[weight] })
      x += fonts[weight].widthOfTextAtSize(text, 14)
    }
  })
  sheet.drawRectangle({ x: 250, y: 60, width: 100, height: 100, color: rgb(...logo) })
  return upload(name, document)
}

test("compare ignores a word made partly bold, and finds a changed logo on a page whose words also changed", async ({ page }) => {
  const orange: [number, number, number] = [0.9, 0.3, 0.1]
  await page.goto("/tools/compare-pdfs")
  await page.getByLabel("Choose the original PDF").setInputFiles(await contract("v1.pdf", [[["Payment is due quickly.", "regular"]]], orange))
  await page.getByLabel("Choose the revised PDF").setInputFiles(await contract("v2.pdf", [[["Payment is due ", "regular"], ["quick", "bold"], ["ly.", "regular"]]], orange))
  // Only five letters turned bold: no word is reported as changed (pdf.js splits "quickly." into three runs).
  await expect(page.getByText("No differences found.")).toBeVisible({ timeout: 30_000 })

  await page.getByLabel("Choose the revised PDF").setInputFiles(await contract("v3.pdf", [[["Payment is due slowly.", "regular"]]], [0.1, 0.4, 0.9]))
  await expect(page.getByText("1 change to the text · 1 page looks different")).toBeVisible({ timeout: 30_000 })
  const differences = page.getByRole("list", { name: "Differences" })
  await expect(differences).toContainText("Page 1 Changed “quickly.” to “slowly.”")
  await expect(differences).toContainText("Page 1 Pictures, drawings or layout look different")

  // Same logo, words changed: the page is not also reported as looking different.
  await page.getByLabel("Choose the revised PDF").setInputFiles(await contract("v4.pdf", [[["Payment is due at once.", "regular"]]], orange))
  await expect(page.getByText(/^1 change to the text$/)).toBeVisible({ timeout: 30_000 })
})

test("greyscale and invert keep the text as real, selectable text and add no pictures", async ({ page }) => {
  const document = await PDFDocument.create()
  const font = await document.embedFont(StandardFonts.Helvetica)
  for (const rotation of [0, 90]) {
    const sheet = document.addPage([300, 400])
    sheet.drawRectangle({ x: 0, y: 200, width: 300, height: 200, color: rgb(0.1, 0.5, 0.9) })
    sheet.drawText(`Quarterly report ${rotation}`, { x: 20, y: 100, size: 16, font, color: rgb(0.8, 0.1, 0.1) })
    sheet.setRotation(degrees(rotation))
  }
  const source = await upload("report.pdf", document)
  for (const [path, action] of [["/tools/grayscale-pdf", "Convert to greyscale"], ["/tools/invert-colors", "Invert & download"]]) {
    await open(page, path, source, 2)
    const output = await run(page, action)
    const { pages } = await shown(output.bytes)
    expect(pages.map((sheet) => sheet.text)).toEqual(["Quarterly report 0", "Quarterly report 90"])
    expect(pages.flatMap((sheet) => sheet.images)).toEqual([])
    const fonts = (await PDFDocument.load(output.bytes)).getPages().map((sheet) => sheet.node.Resources()?.lookupMaybe(PDFName.of("Font"), PDFDict)?.keys().length ?? 0)
    expect(fonts).toEqual([1, 1])
  }
})

test("flatten bakes in the value a form holds even when its stored picture is stale", async ({ page }) => {
  const document = await PDFDocument.create()
  document.addPage([400, 600])
  const form = document.getForm()
  const field = form.createTextField("payee")
  field.setText("Old name")
  field.addToPage(document.getPage(0), { x: 40, y: 500, width: 260, height: 24 })
  form.updateFieldAppearances()
  // Filled in by an app that sets NeedAppearances instead of redrawing the field.
  field.acroField.dict.set(PDFName.of("V"), PDFHexString.fromText("Asha Rao ₹ 500"))
  document.catalog.lookup(PDFName.of("AcroForm"), PDFDict).set(PDFName.of("NeedAppearances"), PDFBool.True)
  await open(page, "/tools/flatten-pdf", await upload("claim.pdf", document, { updateFieldAppearances: false }), 1)
  const output = await run(page, "Flatten & download")
  const [sheet] = (await shown(output.bytes)).pages
  expect(sheet.text.replace(/\s+/g, " ")).toBe("Asha Rao ₹ 500")
  const flattened = await PDFDocument.load(output.bytes)
  expect(flattened.catalog.lookup(PDFName.of("AcroForm"))).toBeUndefined()
  expect(flattened.getPage(0).node.lookup(PDFName.of("Annots"))).toBeUndefined()
})

test("page labels keep a Cyrillic prefix as typed", async ({ page }) => {
  const document = await PDFDocument.create()
  for (let index = 0; index < 3; index++) document.addPage([300, 400])
  await open(page, "/tools/page-labels", await upload("book.pdf", document), 3)
  await page.getByRole("group", { name: "Rule 1" }).getByRole("textbox", { name: /^Prefix/ }).fill("Глава ")
  const output = await run(page, "Save labels")
  expect((await shown(output.bytes)).labels).toEqual(["Глава 1", "Глава 2", "Глава 3"])
})

test("protect with a password that starts with a dash: pdf.js needs it, opens with it and sees the limits; unlock removes it", async ({ page }) => {
  const document = await PDFDocument.create()
  const font = await document.embedFont(StandardFonts.Helvetica)
  document.addPage([300, 400]).drawText("Salary slip", { x: 30, y: 300, size: 14, font })
  await page.goto("/tools/protect-pdf")
  await page.locator('main input[type="file"]').setInputFiles(await upload("slip.pdf", document))
  await expect(page.getByText("1 page")).toBeVisible()
  await page.getByLabel("Password to open").fill("-pass word €")
  await page.getByLabel("Type it again").fill("-pass word €")
  await page.getByLabel("Allow copying").uncheck()
  await page.getByLabel("Owner password (to change limits)").fill("--owner")
  const output = await download(page, () => page.getByRole("button", { name: "Protect & download" }).click())
  await expect(page.getByText("Protected with AES-256 and checked.")).toBeVisible()
  await expect(shown(output.bytes)).rejects.toThrow(/password/i)
  const opened = await shown(output.bytes, "-pass word €")
  expect(opened.pages[0].text).toBe("Salary slip")
  expect(opened.permissions).toContain(PermissionFlag.PRINT)
  expect(opened.permissions).not.toContain(PermissionFlag.COPY)

  await page.goto("/tools/unlock-pdf")
  await page.locator('main input[type="file"]').setInputFiles({ name: "slip-protected.pdf", mimeType: "application/pdf", buffer: output.bytes })
  const dialog = page.getByRole("dialog", { name: "Enter the password" })
  await dialog.getByPlaceholder("PDF password").fill("pass word €")
  await dialog.getByRole("button", { name: "Unlock" }).click()
  await expect(dialog.getByRole("alert")).toHaveText("That password didn’t work. Check it and try again.")
  await dialog.getByPlaceholder("PDF password").fill("-pass word €")
  await dialog.getByRole("button", { name: "Unlock" }).click()
  const unlocked = await download(page, () => page.getByRole("button", { name: "Download unlocked PDF" }).click())
  const plain = await PDFDocument.load(unlocked.bytes)
  expect(plain.context.trailerInfo.Encrypt).toBeUndefined()
  expect((await shown(unlocked.bytes)).pages[0].text).toBe("Salary slip")
})

test("Edit Metadata shows details kept only in XMP, and saves them to the info and XMP alike", async ({ page }) => {
  const document = await PDFDocument.create({ updateMetadata: false })
  document.addPage([300, 400])
  const xmp = `<?xpacket begin="﻿" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:pdf="http://ns.adobe.com/pdf/1.3/" xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/" pdfaid:part="2" pdfaid:conformance="B"><dc:title><rdf:Alt><rdf:li xml:lang="x-default">Отчёт 2026</rdf:li></rdf:Alt></dc:title><dc:creator><rdf:Seq><rdf:li>राम</rdf:li></rdf:Seq></dc:creator><pdf:Producer>Scan Desk</pdf:Producer></rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="w"?>`
  document.catalog.set(PDFName.of("Metadata"), document.context.register(document.context.flateStream(new TextEncoder().encode(xmp), { Type: "Metadata", Subtype: "XML" })))
  await page.goto("/tools/edit-metadata")
  await page.getByLabel("Choose a PDF").setInputFiles(await upload("scan.pdf", document))
  await expect(page.getByRole("textbox", { name: /^Title/ })).toHaveValue("Отчёт 2026")
  await expect(page.getByRole("textbox", { name: /^Author/ })).toHaveValue("राम")
  await expect(page.getByRole("textbox", { name: /^PDF producer/ })).toHaveValue("Scan Desk")

  await page.getByRole("textbox", { name: /^Title/ }).fill("अनुबंध – final")
  const saved = await download(page, () => page.getByRole("button", { name: "Save details" }).click())
  const { metadata } = await shown(saved.bytes)
  expect((metadata.info as Record<string, unknown>).Title).toBe("अनुबंध – final")
  expect((metadata.info as Record<string, unknown>).Author).toBe("राम")
  expect(metadata.metadata?.get("dc:title")).toBe("अनुबंध – final")
  expect(metadata.metadata?.get("dc:creator")).toEqual(["राम"])
  expect(metadata.metadata?.get("pdf:producer")).toBe("Scan Desk")
  expect(metadata.metadata?.get("pdfaid:part")).toBe("2")
})

test("Edit PDF keeps added text where it was put, in its font and size, and the page text stays selectable", async ({ page }) => {
  const document = await PDFDocument.create()
  const font = await document.embedFont(StandardFonts.Helvetica)
  document.addPage([595, 842]).drawText("Party: Asha Traders", { x: 60, y: 760, size: 18, font })
  const turned = document.addPage([595, 842])
  turned.drawText("Second page", { x: 60, y: 760, size: 18, font })
  turned.setRotation(degrees(90))
  await page.goto("/tools/edit-pdf")
  await page.getByLabel("Choose a PDF to edit").setInputFiles(await upload("deal.pdf", document))
  await expect(page.getByRole("button", { name: "Download edited PDF" })).toBeEnabled({ timeout: 30_000 })
  await page.evaluate(async () => {
    type Task<T> = { toPromise(): Promise<T> }
    const viewer = document.querySelector("embedpdf-container") as unknown as { registry: Promise<{ getPlugin(name: string): { provides(): unknown } }> }
    const registry = await viewer.registry
    const annotations = registry.getPlugin("annotation").provides() as { createAnnotation(pageIndex: number, annotation: unknown): void; commit(): Task<boolean> }
    // The same object the free text tool makes: 14 pt Helvetica in a box 100 pt from the left, 200 pt from the top.
    annotations.createAnnotation(0, {
      type: 3, id: "free-text-1", pageIndex: 0, rect: { origin: { x: 100, y: 200 }, size: { width: 220, height: 30 } },
      contents: "Approved by Asha", fontFamily: 4, fontSize: 14, fontColor: "#1a1a1a", textAlign: 0, verticalAlign: 0, opacity: 1, created: new Date(),
    })
    await annotations.commit().toPromise()
  })
  const output = await download(page, () => page.getByRole("button", { name: /^Download edited PDF$/ }).click())
  const edited = await PDFDocument.load(output.bytes)
  const annots = edited.getPage(0).node.lookup(PDFName.of("Annots"))
  expect(annots, "the added text is saved").toBeTruthy()
  const free = (annots as unknown as { asArray(): unknown[] }).asArray().map((ref) => edited.context.lookup(ref as never) as PDFDict).find((item) => item.lookup(PDFName.of("Subtype")) === PDFName.of("FreeText"))!
  expect(free).toBeTruthy()
  const rect = (free.lookup(PDFName.of("Rect")) as unknown as { asArray(): Array<{ asNumber(): number }> }).asArray().map((value) => value.asNumber())
  // PDF space has its origin at the bottom left: top = 842 − 200, bottom = top − 30.
  expect(rect.map(Math.round)).toEqual([100, 612, 320, 642])
  expect(free.lookup(PDFName.of("DA"))?.toString()).toMatch(/14(\.0+)? Tf/)
  expect((free.lookup(PDFName.of("Contents")) as PDFHexString).decodeText()).toBe("Approved by Asha")
  // It carries its own appearance, so every viewer draws it the same.
  expect(free.lookup(PDFName.of("AP"))).toBeInstanceOf(PDFDict)
  const { pages } = await shown(output.bytes)
  expect(pages[0].text).toContain("Party: Asha Traders")
  expect(pages[1].text).toContain("Second page")
  expect([Math.round(pages[1].width), Math.round(pages[1].height)]).toEqual([842, 595])
})
