import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { test } from "node:test"
import { PDFDocument } from "pdf-lib"

import type { PdfJobRequest } from "../../../lib/document-runtime/contracts.ts"
import { declaresEncryption } from "../../../lib/document-runtime/engines/pdf-lib-adapter.ts"
import { protectPdf } from "../../../lib/document-runtime/engines/qpdf-security.ts"
import { executePdfJob } from "../../../lib/document-runtime/operations/execute-pdf-job.ts"
import { runRecipe, type PdfRecipe } from "../../../features/workflows/model/pdf-recipe.ts"
import {
  canConnect, createNode, forStorage, fromListRecipe, graphProblems, parseGraph, runWorkflow, starterGraph,
  type NodeKind, type NodeUpdate, type WorkflowGraph,
} from "../../../features/workflows/model/workflow-graph.ts"
import { pageOperators, pdfFixture } from "../../document-runtime/fixtures.ts"
import { nodeQpdf } from "../../document-runtime/qpdf-node.ts"

// The real worker operations; Protect loads qpdf from node_modules instead of /public.
async function run(request: PdfJobRequest) {
  if (request.operation === "pdf.protect") {
    const { password, ownerPassword, allowPrinting, allowCopying, allowEditing } = request
    const artifact = await protectPdf(request.sources[0], { password, ownerPassword, allowPrinting, allowCopying, allowEditing }, nodeQpdf)
    return { jobId: request.jobId, sessionId: request.sessionId, revision: request.revision, kind: "complete" as const, operation: "pdf.protect" as const, artifact }
  }
  return executePdfJob(request, () => {})
}

function graph(nodes: Array<[string, NodeKind, number, number, Record<string, unknown>?]>, edges: Array<[string, string]>): WorkflowGraph {
  return {
    schemaVersion: 2, id: "g", name: "Test", savedAt: "",
    nodes: nodes.map(([id, kind, x, y, options]) => ({ ...createNode(kind, { x, y }, id), ...(options ? { options: { ...createNode(kind, { x, y }).options, ...options } } : {}) })),
    edges: edges.map(([source, target]) => ({ id: `${source}-${target}`, source, target })),
  }
}

const hex = (text: string) => Buffer.from(text).toString("hex").toUpperCase()
async function labels(file: File, candidates: string[]) {
  const document = await PDFDocument.load(new Uint8Array(await file.arrayBuffer()))
  return document.getPages().map((page) => candidates.find((label) => pageOperators(page).includes(hex(label))) ?? "?")
}

test("the starter graph is valid once files are added", async () => {
  const starter = starterGraph()
  assert.deepEqual(graphProblems(starter), [])
  assert.deepEqual(graphProblems(starter, {}).map((problem) => problem.message), ["Add files to PDF input."])
  const outputs = await runWorkflow(starter, { input: [await pdfFixture("a.pdf", ["A"]), await pdfFixture("b.pdf", ["B"])] }, async (request) => {
    // Compress needs a browser image codec; this stand-in keeps the test about the graph.
    if (request.operation === "pdf.optimize") return run({ ...request, level: "lossless" })
    return run(request)
  }, () => {})
  assert.equal(outputs.length, 1)
  assert.deepEqual(await labels(outputs[0].files[0], ["A", "B"]), ["A", "B"])
})

test("branches run independently and Merge orders inputs top to bottom", async () => {
  const layout = (topIsB: boolean) => graph([
    ["a", "input-pdf", 0, topIsB ? 300 : 0], ["b", "input-pdf", 0, topIsB ? 0 : 300],
    ["merge", "merge", 300, 150], ["rotate", "rotate", 300, 500, { rotation: 180 }],
    ["out1", "output", 600, 150, { fileName: "combined" }], ["out2", "output", 600, 500, { fileName: "rotated" }],
  ], [["a", "merge"], ["b", "merge"], ["merge", "out1"], ["a", "rotate"], ["rotate", "out2"]])
  const files = { a: [await pdfFixture("a.pdf", ["A1", "A2"])], b: [await pdfFixture("b.pdf", ["B1"])] }

  const outputs = await runWorkflow(layout(false), files, run, () => {})
  assert.deepEqual(outputs.map((output) => [output.fileName, output.files.length]), [["combined", 1], ["rotated", 1]])
  assert.deepEqual(await labels(outputs[0].files[0], ["A1", "A2", "B1"]), ["A1", "A2", "B1"])
  const rotated = await PDFDocument.load(new Uint8Array(await outputs[1].files[0].arrayBuffer()))
  assert.deepEqual(rotated.getPages().map((page) => page.getRotation().angle), [180, 180])

  const swapped = await runWorkflow(layout(true), files, run, () => {})
  assert.deepEqual(await labels(swapped[0].files[0], ["A1", "A2", "B1"]), ["B1", "A1", "A2"])
})

test("single-file steps apply to each PDF, and split feeds its pages onward", async () => {
  const outputs = await runWorkflow(graph(
    [["in", "input-pdf", 0, 0], ["split", "split", 250, 0], ["flip", "flip", 500, 0], ["out", "output", 750, 0]],
    [["in", "split"], ["split", "flip"], ["flip", "out"]],
  ), { in: [await pdfFixture("one.pdf", ["P1", "P2"]), await pdfFixture("two.pdf", ["Q1"])] }, run, () => {})
  assert.equal(outputs[0].files.length, 3)
  assert.deepEqual(outputs[0].files.map((file) => file.name), ["one-pages-1-horizontal-flip.pdf", "one-pages-2-horizontal-flip.pdf", "two-pages-1-horizontal-flip.pdf"])
})

test("a failed step skips only what depends on it", async () => {
  const updates: NodeUpdate[] = []
  const outputs = await runWorkflow(graph(
    [["in", "input-pdf", 0, 0], ["pick", "organize", 250, 0, { order: "2" }], ["out1", "output", 500, 0], ["flip", "flip", 250, 200], ["out2", "output", 500, 200]],
    [["in", "pick"], ["pick", "out1"], ["in", "flip"], ["flip", "out2"]],
  ), { in: [await pdfFixture("short.pdf", ["ONLY"])] }, run, (update) => updates.push(update))
  const final = Object.fromEntries(updates.map((update) => [update.nodeId, update.status]))
  assert.deepEqual(final, { in: "completed", pick: "failed", out1: "skipped", flip: "completed", out2: "completed" })
  assert.match(updates.find((update) => update.status === "failed")!.error!.message, /between 1 and 1/)
  assert.deepEqual(outputs.map((output) => output.nodeId), ["out2"])
})

test("problems are reported per node before anything runs", () => {
  const base = graph([["in", "input-pdf", 0, 0], ["protect", "protect", 250, 0], ["rotate", "rotate", 500, 0], ["merge", "merge", 250, 300], ["out", "output", 750, 0]],
    [["in", "protect"], ["protect", "rotate"], ["rotate", "out"]])
  assert.deepEqual(graphProblems(base).map((problem) => [problem.nodeId, problem.message]), [
    ["protect", "Protect must connect straight to a Download; locked PDFs can’t be changed further."],
    ["protect", "Protect: Enter a password to protect this PDF."],
  ])
  assert.deepEqual(graphProblems(graph([["in", "input-pdf", 0, 0]], [])).map((problem) => problem.message), ["Add a Download node to collect the result."])
  assert.deepEqual(graphProblems(graph([["merge", "merge", 0, 0], ["out", "output", 250, 0]], [["merge", "out"]])).map((problem) => problem.message), [
    "Connect a PDF or Images input to a Download node.", "Merge PDFs has nothing connected before it.",
  ])
  const badOption = graph([["in", "input-pdf", 0, 0], ["rotate", "rotate", 250, 0, { rotation: 45 }], ["out", "output", 500, 0]], [["in", "rotate"], ["rotate", "out"]])
  assert.match(graphProblems(badOption)[0].message, /^Rotate: Choose a rotation/)
})

test("connections go forward only, never into inputs, out of downloads, twice or in a loop", () => {
  const g = graph([["in", "input-pdf", 0, 0], ["a", "rotate", 250, 0], ["b", "flip", 500, 0], ["out", "output", 750, 0]], [["in", "a"], ["a", "b"]])
  assert.equal(canConnect(g, "b", "out"), true)
  assert.equal(canConnect(g, "b", "a"), false, "would form a loop")
  assert.equal(canConnect(g, "a", "b"), false, "already connected")
  assert.equal(canConnect(g, "a", "in"), false, "inputs take no connections")
  assert.equal(canConnect(g, "out", "a"), false, "downloads have no output")
  assert.equal(canConnect(g, "a", "a"), false)
})

test("saving blanks passwords; loading drops unknown nodes and their connections", () => {
  const g = graph([["in", "input-pdf", 0, 0], ["protect", "protect", 250, 0, { password: "secret", ownerPassword: "boss" }], ["out", "output", 500, 0]], [["in", "protect"], ["protect", "out"]])
  const stored = forStorage(g)
  assert.equal(stored.nodes[1].options.password, "")
  assert.equal(stored.nodes[1].options.ownerPassword, "")
  assert.equal(g.nodes[1].options.password, "secret", "the open canvas keeps its password")

  const future = JSON.parse(JSON.stringify(stored))
  future.nodes.push({ id: "ocr", kind: "ocr", position: { x: 0, y: 0 }, options: {} })
  future.edges.push({ id: "x", source: "protect", target: "ocr" })
  const loaded = parseGraph(future)!
  assert.equal(loaded.droppedNodes, 1)
  assert.deepEqual(loaded.edges.map((edge) => edge.id), ["in-protect", "protect-out"])
  assert.equal(parseGraph({ schemaVersion: 1 }), null)
})

test("old list recipes become graphs that produce the same result", async () => {
  const recipe: PdfRecipe = { schemaVersion: 1, id: "r", name: "Monthly Pack", mode: "combine", savedAt: "", steps: [{ operation: "pdf.organize", order: "2-1" }, { operation: "pdf.optimize" }] }
  const converted = fromListRecipe(recipe)
  assert.deepEqual(converted.nodes.map((node) => node.kind), ["input-pdf", "merge", "organize", "compress", "output"])
  assert.equal(converted.nodes[3].options.level, "lossless", "compress steps saved before levels keep their lossless meaning")
  assert.equal(converted.nodes[4].options.fileName, "monthly-pack")

  const a = await pdfFixture("a.pdf", ["A"])
  const b = await pdfFixture("b.pdf", ["B"])
  const [graphOutput] = await runWorkflow(converted, { input: [a, b] }, run, () => {})
  const [listOutput] = await runRecipe(recipe, [{ id: "A", file: a }, { id: "B", file: b }], run, () => {})
  assert.deepEqual(await labels(graphOutput.files[0], ["A", "B"]), await labels(new File([listOutput.artifact!.blob], "x.pdf"), ["A", "B"]))
  assert.deepEqual(fromListRecipe({ ...recipe, mode: "each" }).nodes.map((node) => node.kind), ["input-pdf", "organize", "compress", "output"])
})

test("images input and protect run for real", async () => {
  const photo = new File([await readFile(new URL("../../fixtures/images/photo.jpg", import.meta.url))], "photo.jpg", { type: "image/jpeg" })
  const outputs = await runWorkflow(graph(
    [["img", "input-images", 0, 0, { pageSize: "image", margin: "none" }], ["lock", "protect", 250, 0, { password: "pw" }], ["out", "output", 500, 0]],
    [["img", "lock"], ["lock", "out"]],
  ), { img: [photo, photo] }, run, () => {})
  const bytes = new Uint8Array(await outputs[0].files[0].arrayBuffer())
  assert.ok(declaresEncryption(bytes))
  await assert.rejects(PDFDocument.load(bytes))
})

test("edit steps chain: delete a page, watermark, number, reverse and strip metadata", async () => {
  const source = await pdfFixture("pack.pdf", ["ONE", "TWO", "THREE"])
  const [output] = await runWorkflow(graph(
    [["in", "input-pdf", 0, 0], ["drop", "delete-pages", 250, 0, { pages: "2" }], ["mark", "watermark", 500, 0, { text: "DRAFT" }],
      ["number", "page-numbers", 750, 0, { format: "{n} / {total}" }], ["flip", "reverse", 1000, 0], ["clean", "remove-metadata", 1250, 0], ["out", "output", 1500, 0]],
    [["in", "drop"], ["drop", "mark"], ["mark", "number"], ["number", "flip"], ["flip", "clean"], ["clean", "out"]],
  ), { in: [source] }, run, () => {})
  const [file] = output.files
  assert.deepEqual(await labels(file, ["ONE", "THREE"]), ["THREE", "ONE"])
  const document = await PDFDocument.load(new Uint8Array(await file.arrayBuffer()), { updateMetadata: false })
  assert.ok(document.getPages().every((page) => pageOperators(page).includes(hex("DRAFT"))))
  assert.ok(pageOperators(document.getPage(0)).includes(hex("2 / 2")))
  assert.equal(document.getProducer(), undefined)
  assert.deepEqual(graphProblems(graph([["in", "input-pdf", 0, 0], ["mark", "watermark", 250, 0, { text: "" }], ["out", "output", 500, 0]], [["in", "mark"], ["mark", "out"]]))
    .map((problem) => problem.message), ["Watermark: Enter some text to add."])
})

test("layout steps chain: split spreads in half, pad with a blank, then make a booklet", async () => {
  // Three 600 pt wide spreads become six pages; one blank at the end makes seven, which a booklet pads to eight.
  const spreads = await pdfFixture("spreads.pdf", ["S1", "S2", "S3"], 600)
  const [output] = await runWorkflow(graph(
    [["in", "input-pdf", 0, 0], ["halves", "split-halves", 250, 0], ["blank", "blank-pages", 500, 0], ["book", "booklet", 750, 0, { sheet: "letter" }], ["out", "output", 1000, 0]],
    [["in", "halves"], ["halves", "blank"], ["blank", "book"], ["book", "out"]],
  ), { in: [spreads] }, run, () => {})
  const document = await PDFDocument.load(new Uint8Array(await output.files[0].arrayBuffer()))
  assert.equal(document.getPageCount(), 4)
  assert.deepEqual(document.getPages().map((page) => [page.getWidth(), page.getHeight()]), Array(4).fill([792, 612]))
  assert.deepEqual(graphProblems(graph([["in", "input-pdf", 0, 0], ["sheet", "pages-per-sheet", 250, 0, { perSheet: 9 }], ["out", "output", 500, 0]], [["in", "sheet"], ["sheet", "out"]])), [])
})

test("grayscale and invert steps recolour every page through the worker", async () => {
  const source = await pdfFixture("flyer.pdf", ["ONE", "TWO"])
  const [output] = await runWorkflow(graph(
    [["in", "input-pdf", 0, 0], ["grey", "grayscale", 250, 0], ["swap", "invert", 500, 0], ["out", "output", 750, 0]],
    [["in", "grey"], ["grey", "swap"], ["swap", "out"]],
  ), { in: [source] }, run, () => {})
  const document = await PDFDocument.load(new Uint8Array(await output.files[0].arrayBuffer()))
  assert.deepEqual(await labels(output.files[0], ["ONE", "TWO"]), ["ONE", "TWO"])
  // Each step adds its own blend layer on top.
  assert.ok(document.getPages().every((page) => (pageOperators(page).match(/\/Recolor-\d+ gs/g) ?? []).length === 2))
})
