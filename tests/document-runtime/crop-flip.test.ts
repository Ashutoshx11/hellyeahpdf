import assert from "node:assert/strict"
import { createRequire } from "node:module"
import { join } from "node:path"
import { test } from "node:test"
import { pathToFileURL } from "node:url"
import { PDFArray, PDFDocument, PDFName, StandardFonts, degrees } from "pdf-lib"

import { isPdfJobEvent, type PdfOperationOptions } from "../../lib/document-runtime/contracts.ts"
import { executePdfJob } from "../../lib/document-runtime/operations/execute-pdf-job.ts"

const MM = 72 / 25.4

async function run(bytes: Uint8Array, name: string, options: PdfOperationOptions) {
  const file = new File([new Uint8Array(bytes)], `${name}.pdf`, { type: "application/pdf" })
  const result = await executePdfJob({ version: 1, jobId: "job", sessionId: "session", revision: 1, sources: [{ id: name, file }], ...options }, () => {})
  assert.ok(isPdfJobEvent(result))
  if (!("artifact" in result) || !("pageCount" in result.artifact)) throw new Error("Expected a PDF")
  return result.artifact
}

/** A page whose MediaBox doesn't start at 0,0, with a link and a form field, optionally stored sideways. */
async function awkwardPage(rotation = 0) {
  const document = await PDFDocument.create()
  const font = await document.embedFont(StandardFonts.Helvetica)
  const page = document.addPage([300, 400])
  page.setMediaBox(100, 200, 300, 400)
  page.drawText("INSIDE", { x: 160, y: 500, size: 20, font })
  const link = document.context.obj({ Type: "Annot", Subtype: "Link", Rect: [160, 500, 240, 520], Border: [0, 0, 0], A: { S: "URI", URI: "https://example.com" } })
  page.node.addAnnot(document.context.register(link))
  document.getForm().createTextField("name").addToPage(page, { x: 160, y: 300, width: 100, height: 20 })
  page.setRotation(degrees(rotation))
  return document.save()
}

const load = createRequire(join(process.cwd(), "package.json"))
const pdfjsPromise = import(pathToFileURL(load.resolve("pdfjs-dist/legacy/build/pdf.mjs")).href)

type Item = { text: string; x: number; y: number; xScale: number; angle: number }

/** Page 1 as a viewer shows it: size, and each text item's origin (y down) and angle. */
async function shown(bytes: Uint8Array) {
  const pdfjs = await pdfjsPromise
  const document = await pdfjs.getDocument({ data: new Uint8Array(bytes), useWorkerFetch: false, isEvalSupported: false }).promise
  const page = await document.getPage(1)
  const viewport = page.getViewport({ scale: 1 })
  const content = await page.getTextContent()
  const items: Item[] = content.items.filter((item: { str?: string }) => item.str?.trim()).map((item: { str: string; transform: number[] }): Item => {
    const [a, b, , , x, y] = pdfjs.Util.transform(viewport.transform, item.transform)
    return { text: item.str, x, y, xScale: Math.sign(a), angle: Math.round((Math.atan2(b, a) * 180) / Math.PI) }
  })
  return { width: Math.round(viewport.width), height: Math.round(viewport.height), items }
}

test("crop trims the page boxes in place, so links, form fields and an offset MediaBox all survive", async () => {
  const artifact = await run(await awkwardPage(), "offset", { operation: "pdf.crop", marginMm: 10, pageSize: "original" })
  assert.equal(artifact.fileName, "offset-cropped.pdf")
  const bytes = new Uint8Array(await artifact.blob.arrayBuffer())
  const document = await PDFDocument.load(bytes)
  const page = document.getPage(0)
  const box = page.getMediaBox()
  const margin = 10 * MM
  assert.deepEqual([box.x, box.y, box.width, box.height].map((value) => Math.round(value * 100) / 100),
    [100 + margin, 200 + margin, 300 - 2 * margin, 400 - 2 * margin].map((value) => Math.round(value * 100) / 100))
  assert.deepEqual(page.getCropBox(), box)
  const annots = page.node.lookup(PDFName.of("Annots"), PDFArray)
  assert.equal(annots.size(), 2, "the link and the form field's widget are still on the page")
  assert.deepEqual(document.getForm().getFields().map((field) => field.getName()), ["name"])
  assert.deepEqual((await shown(bytes)).items.map((item) => item.text), ["INSIDE"], "the content inside the offset box is what's kept")
})

test("crop follows the page as displayed and keeps its rotation", async () => {
  const bytes = new Uint8Array(await (await run(await awkwardPage(90), "turned", { operation: "pdf.crop", marginMm: 10, pageSize: "original" })).blob.arrayBuffer())
  const document = await PDFDocument.load(bytes)
  assert.equal(document.getPage(0).getRotation().angle, 90)
  const view = await shown(bytes)
  assert.deepEqual([view.width, view.height], [Math.round(400 - 20 * MM), Math.round(300 - 20 * MM)])
})

test("fitting a crop to A4 turns the paper to match a page shown landscape, and keeps it the way it was shown", async () => {
  const source = await awkwardPage(90)
  const before = await shown(source)
  const resized = await run(source, "turned", { operation: "pdf.crop", marginMm: 5, pageSize: "a4" })
  assert.equal(resized.fileName, "turned-resized.pdf")
  const after = await shown(new Uint8Array(await resized.blob.arrayBuffer()))
  assert.deepEqual([after.width, after.height], [842, 595])
  assert.deepEqual(after.items.map((item) => [item.text, item.angle]), before.items.map((item) => [item.text, item.angle]))
})

test("flip mirrors the page as the reader sees it, even when it is stored sideways or offset", async () => {
  for (const rotation of [0, 90, 180, 270]) {
    const source = await awkwardPage(rotation)
    const before = await shown(source)
    for (const direction of ["horizontal", "vertical"] as const) {
      const after = await shown(new Uint8Array(await (await run(source, "page", { operation: "pdf.flip", direction })).blob.arrayBuffer()))
      assert.deepEqual([after.width, after.height], [before.width, before.height], `${rotation}° page keeps its displayed size`)
      const [from, to] = [before.items[0], after.items[0]]
      assert.equal(to.text, "INSIDE")
      const expected = direction === "horizontal" ? [before.width - from.x, from.y] : [from.x, before.height - from.y]
      assert.ok(Math.abs(to.x - expected[0]) < 1 && Math.abs(to.y - expected[1]) < 1, `${rotation}° ${direction}: ${JSON.stringify({ from, to, expected })}`)
    }
  }
})
