import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { test } from "node:test"
import JSZip from "jszip"
import { PDFDocument } from "pdf-lib"

import type { PdfJobRequest } from "../../../lib/document-runtime/contracts.ts"
import { declaresEncryption } from "../../../lib/document-runtime/engines/pdf-lib-adapter.ts"
import { protectPdf } from "../../../lib/document-runtime/engines/qpdf-security.ts"
import { executePdfJob } from "../../../lib/document-runtime/operations/execute-pdf-job.ts"
import { getTool } from "../../../lib/registry/index.ts"
import { NODE_CATALOG, NODE_CATEGORIES, NODE_KINDS, TEMPLATES, nodesInCategory, type NodeKind } from "../../../lib/workflow/catalog.ts"
import { summarizeSaved } from "../../../lib/workflow/library.ts"
import { canConnect, createNode, edgeId, filesFromFolder, graphProblems, pipeline, starterGraph, type WorkflowGraph } from "../../../features/workflows/model/graph.ts"
import { NODE_SPECS, optionProblem } from "../../../features/workflows/model/nodes.ts"
import { packOutput, pageList, runWorkflow, uniqueNames, type Executors, type NodeUpdate } from "../../../features/workflows/model/run.ts"
import {
  duplicateSaved, exportJson, forStorage, fromListRecipe, fromScanRecipe, fromTemplate, importJson, loadSaved, parseGraph, removeSaved, renameSaved, upsertSaved, SAVED_LIMIT,
} from "../../../features/workflows/model/storage.ts"
import { runRecipe, type PdfRecipe } from "../../../features/workflows/model/pdf-recipe.ts"
import { pageOperators, pdfFixture } from "../../document-runtime/fixtures.ts"
import { nodeQpdf } from "../../document-runtime/qpdf-node.ts"

// The real worker operations; Protect loads qpdf from node_modules instead of /public.
async function pdfJob(request: PdfJobRequest) {
  if (request.operation === "pdf.protect") {
    const { password, ownerPassword, allowPrinting, allowCopying, allowEditing } = request
    const artifact = await protectPdf(request.sources[0], { password, ownerPassword, allowPrinting, allowCopying, allowEditing }, nodeQpdf)
    return { jobId: request.jobId, sessionId: request.sessionId, revision: request.revision, kind: "complete" as const, operation: "pdf.protect" as const, artifact }
  }
  // Compression needs a browser image codec; lossless keeps these tests about the graph.
  if (request.operation === "pdf.optimize") return executePdfJob({ ...request, level: "lossless" }, () => {})
  return executePdfJob(request, () => {})
}

/** PDF nodes run the real worker code; the browser-only engines (canvas, pdf.js, Tesseract) are stood in for. */
const executors = (overrides: Partial<Executors> = {}): Executors => ({
  pdf: (request) => pdfJob(request),
  image: async (file, job) => ({ blob: new Blob([await file.arrayBuffer()], { type: "image/png" }), input: "png", format: job.kind === "convert" ? job.format : "png", width: 10, height: 10, sourceWidth: 20, sourceHeight: 20 }),
  blankPages: async () => ({ blank: [], pageCount: 1 }),
  recognize: async () => [],
  renderPages: async () => [{ blob: new Blob(["png"], { type: "image/png" }), pageNumber: 1 }],
  readText: async () => "text",
  ...overrides,
})

type Spec = [string, NodeKind, number, number, Record<string, unknown>?]
function graph(nodes: Spec[], edges: Array<[string, string, string?]>): WorkflowGraph {
  return {
    schemaVersion: 3, id: "g", name: "Test", savedAt: "",
    nodes: nodes.map(([id, kind, x, y, options]) => { const node = createNode(kind, { x, y }, id); return { ...node, options: { ...node.options, ...options } } }),
    edges: edges.map(([source, target, handle = "in"]) => ({ id: edgeId(source, target, handle), source, target, targetHandle: handle })),
  }
}

const hex = (text: string) => Buffer.from(text).toString("hex").toUpperCase()
async function labels(file: File, candidates: string[]) {
  const document = await PDFDocument.load(new Uint8Array(await file.arrayBuffer()))
  return document.getPages().map((page) => candidates.find((label) => pageOperators(page).includes(hex(label))) ?? "?")
}
const errors = (g: WorkflowGraph, files: Record<string, File[]> | null = null) => graphProblems(g, files).filter((problem) => problem.severity === "error").map((problem) => problem.message)
const finalStatus = (updates: NodeUpdate[]) => Object.fromEntries(updates.filter((update) => update.status !== "running" || update.progress === 0).map((update) => [update.nodeId, update.status]))

/* ------------------------------------------------------------- catalog */

test("every catalog node has a spec, a category, defaults its fields can show, and a real tool behind it", () => {
  assert.deepEqual(Object.keys(NODE_SPECS).sort(), [...NODE_KINDS].sort())
  assert.equal(NODE_CATEGORIES.reduce((sum, category) => sum + nodesInCategory(category.id).length, 0), NODE_KINDS.length)
  for (const kind of NODE_KINDS) {
    const entry = NODE_CATALOG[kind]
    if (entry.tool) assert.equal(getTool(entry.tool)?.status, "available", `${kind} runs ${entry.tool}`)
    assert.equal(optionProblem(kind, NODE_SPECS[kind].defaults), kind === "protect" ? "Enter a password to protect this PDF." : null, kind)
    for (const field of NODE_SPECS[kind].fields) assert.ok(field.key.split(".")[0] in NODE_SPECS[kind].defaults, `${kind}.${field.key} has a default`)
    assert.equal(entry.inputs.length === 0, NODE_SPECS[kind].run.kind === "input", kind)
    assert.equal(entry.output === null, NODE_SPECS[kind].run.kind === "download", kind)
  }
})

/* ---------------------------------------------------- sockets and order */

test("connections must fit their socket's type, and say why when they don't", () => {
  const g = graph([["pdf", "input-pdf", 0, 0], ["img", "input-images", 0, 200], ["merge", "merge", 300, 0], ["resize", "image-resize", 300, 200], ["text", "pdf-to-text", 300, 400], ["overlay", "overlay", 600, 0], ["out", "output", 900, 0]], [])
  assert.deepEqual(canConnect(g, { source: "pdf", target: "merge" }), { ok: true })
  assert.deepEqual(canConnect(g, { source: "img", target: "merge" }), { ok: false, reason: "Merge PDFs takes PDF, not Images. Add “Images to PDF” between them." })
  assert.deepEqual(canConnect(g, { source: "pdf", target: "resize" }), { ok: false, reason: "Resize images takes Images, not PDF. Add “PDF to images” between them." })
  assert.ok(canConnect(g, { source: "text", target: "out" }).ok, "downloads take any type")
  assert.ok(canConnect(g, { source: "img", target: "out" }).ok)
  assert.deepEqual(canConnect(g, { source: "out", target: "merge" }), { ok: false, reason: "Download ends a branch; nothing comes out of it." })
  assert.deepEqual(canConnect(g, { source: "merge", target: "pdf" }), { ok: false, reason: "PDF input has no input to connect to." })
  assert.deepEqual(canConnect(g, { source: "merge", target: "merge" }), { ok: false, reason: "A node can’t connect to itself." })
  assert.ok(canConnect(g, { source: "pdf", target: "overlay", targetHandle: "layer" }).ok)
  assert.equal(canConnect(g, { source: "pdf", target: "overlay", targetHandle: "nope" }).ok, false)

  const wired = graph([["a", "input-pdf", 0, 0], ["b", "input-pdf", 0, 200], ["rotate", "rotate", 300, 0], ["flip", "flip", 600, 0], ["merge", "merge", 300, 300]], [["a", "rotate"], ["rotate", "flip"], ["a", "merge"]])
  assert.deepEqual(canConnect(wired, { source: "b", target: "rotate" }), { ok: false, reason: "Rotate’s PDF input takes one connection. Use Merge PDFs to combine several." })
  assert.ok(canConnect(wired, { source: "b", target: "merge" }).ok, "Merge takes many")
  assert.deepEqual(canConnect(wired, { source: "a", target: "merge" }), { ok: false, reason: "These are already connected." })
  assert.deepEqual(canConnect(wired, { source: "flip", target: "merge" }).ok, true)
  assert.deepEqual(canConnect({ ...wired, edges: [...wired.edges, { id: "x", source: "flip", target: "merge", targetHandle: "in" }] }, { source: "merge", target: "rotate" }).ok, false)
  assert.deepEqual(canConnect({ nodes: wired.nodes, edges: wired.edges.filter((edge) => edge.target !== "rotate") }, { source: "flip", target: "rotate" }), { ok: false, reason: "That would make a loop." })
})

test("only nodes leading to a download run, in dependency order with ties top to bottom", () => {
  const g = graph([
    ["late", "input-pdf", 0, 400], ["early", "input-pdf", 0, 0], ["merge", "merge", 300, 200], ["stray", "rotate", 300, 600], ["out", "output", 600, 200],
  ], [["late", "merge"], ["early", "merge"], ["merge", "out"], ["late", "stray"]])
  const { order, hasCycle } = pipeline(g)
  assert.equal(hasCycle, false)
  assert.deepEqual(order.map((node) => node.id), ["early", "late", "merge", "out"])
  assert.deepEqual(graphProblems(g).map((problem) => [problem.severity, problem.message]), [["warning", "Rotate isn’t connected to a Download, so it won’t run."]])
})

test("problems are reported per node before anything runs: cycles, missing inputs, bad settings, wrong types", () => {
  assert.deepEqual(errors(starterGraph()), [])
  assert.deepEqual(errors(starterGraph(), {}), ["Add files to PDF input."])
  assert.deepEqual(errors(graph([["in", "input-pdf", 0, 0]], [])), ["Add a Download node to collect the result."])
  assert.deepEqual(errors(graph([["merge", "merge", 0, 0], ["out", "output", 250, 0]], [["merge", "out"]])), ["Connect an input to a Download node.", "Merge PDFs has nothing connected before it."])

  const loop = graph([["in", "input-pdf", 0, 0], ["a", "merge", 250, 0], ["b", "rotate", 500, 0], ["out", "output", 750, 0]], [["in", "a"], ["a", "b"], ["b", "a"], ["b", "out"]])
  assert.ok(errors(loop).includes("Some connections form a loop. Remove one to continue."))

  const protect = graph([["in", "input-pdf", 0, 0], ["lock", "protect", 250, 0], ["rotate", "rotate", 500, 0], ["out", "output", 750, 0]], [["in", "lock"], ["lock", "rotate"], ["rotate", "out"]])
  assert.deepEqual(graphProblems(protect).map((problem) => [problem.nodeId, problem.message]), [
    ["lock", "Protect must connect straight to a Download; a locked PDF can’t be changed further."],
    ["lock", "Protect: Enter a password to protect this PDF."],
  ])
  const badOption = graph([["in", "input-pdf", 0, 0], ["rotate", "rotate", 250, 0, { rotation: 45 }], ["out", "output", 500, 0]], [["in", "rotate"], ["rotate", "out"]])
  assert.deepEqual(errors(badOption), ["Rotate: Choose a clockwise."])
  const emptyMark = graph([["in", "input-pdf", 0, 0], ["mark", "watermark", 250, 0, { watermarkText: " " }], ["out", "output", 500, 0]], [["in", "mark"], ["mark", "out"]])
  assert.deepEqual(errors(emptyMark), ["Watermark: Enter some text to add."])
  const pair = graph([["in", "input-pdf", 0, 0], ["over", "overlay", 250, 0], ["out", "output", 500, 0]], [["in", "over", "base"], ["over", "out"]])
  assert.deepEqual(errors(pair), ["Overlay PDFs needs something connected to Layer."])
  // A file edited by hand can still carry a connection the canvas would refuse.
  const typed = graph([["img", "input-images", 0, 0], ["merge", "merge", 250, 0], ["out", "output", 500, 0]], [["img", "merge"], ["merge", "out"]])
  assert.deepEqual(errors(typed), ["Merge PDFs takes PDF, not Images."])
})

/* ------------------------------------------------------------- running */

test("branches run independently, Merge orders inputs top to bottom, and each download gets its files", async () => {
  const layout = (topIsB: boolean) => graph([
    ["a", "input-pdf", 0, topIsB ? 300 : 0], ["b", "input-pdf", 0, topIsB ? 0 : 300],
    ["merge", "merge", 300, 150], ["rotate", "rotate", 300, 500, { rotation: 180 }],
    ["out1", "output", 600, 150, { fileName: "combined" }], ["out2", "output", 600, 500, { fileName: "rotated" }],
  ], [["a", "merge"], ["b", "merge"], ["merge", "out1"], ["a", "rotate"], ["rotate", "out2"]])
  const files = { a: [await pdfFixture("a.pdf", ["A1", "A2"])], b: [await pdfFixture("b.pdf", ["B1"])] }

  const outputs = await runWorkflow(layout(false), files, executors(), () => {})
  assert.deepEqual(outputs.map((output) => [output.fileName, output.files.length]), [["combined", 1], ["rotated", 1]])
  assert.deepEqual(await labels(outputs[0].files[0], ["A1", "A2", "B1"]), ["A1", "A2", "B1"])
  const rotated = await PDFDocument.load(new Uint8Array(await outputs[1].files[0].arrayBuffer()))
  assert.deepEqual(rotated.getPages().map((page) => page.getRotation().angle), [180, 180])
  assert.deepEqual((await packOutput(outputs[0])).fileName, "combined.pdf")

  const swapped = await runWorkflow(layout(true), files, executors(), () => {})
  assert.deepEqual(await labels(swapped[0].files[0], ["A1", "A2", "B1"]), ["B1", "A1", "A2"])
})

test("single-file nodes apply to each PDF, split feeds its pages onward, and a ZIP keeps names apart", async () => {
  const outputs = await runWorkflow(graph(
    [["in", "input-pdf", 0, 0], ["split", "split", 250, 0], ["flip", "flip", 500, 0], ["out", "output", 750, 0, { fileName: "pages" }]],
    [["in", "split"], ["split", "flip"], ["flip", "out"]],
  ), { in: [await pdfFixture("one.pdf", ["P1", "P2"]), await pdfFixture("two.pdf", ["Q1"])] }, executors(), () => {})
  assert.deepEqual(outputs[0].files.map((file) => file.name), ["one-pages-1-horizontal-flip.pdf", "one-pages-2-horizontal-flip.pdf", "two-pages-1-horizontal-flip.pdf"])
  const packed = await packOutput(outputs[0])
  assert.equal(packed.fileName, "pages.zip")
  assert.deepEqual(Object.keys((await JSZip.loadAsync(await packed.blob.arrayBuffer())).files).sort(), outputs[0].files.map((file) => file.name))
  assert.deepEqual(uniqueNames(["a.pdf", "A.pdf", "a.pdf"]), ["a.pdf", "A (2).pdf", "a (3).pdf"])
  assert.equal(pageList([4, 0, 1, 2, 7]), "1-3, 5, 8")
})

test("a failed node skips only what depends on it", async () => {
  const updates: NodeUpdate[] = []
  const outputs = await runWorkflow(graph(
    [["in", "input-pdf", 0, 0], ["pick", "organize", 250, 0, { pageOrder: "2" }], ["out1", "output", 500, 0], ["flip", "flip", 250, 200], ["out2", "output", 500, 200]],
    [["in", "pick"], ["pick", "out1"], ["in", "flip"], ["flip", "out2"]],
  ), { in: [await pdfFixture("short.pdf", ["ONLY"])] }, executors(), (update) => updates.push(update))
  assert.deepEqual(finalStatus(updates), { in: "completed", pick: "failed", out1: "skipped", flip: "completed", out2: "completed" })
  assert.match(updates.find((update) => update.status === "failed")!.error!.message, /between 1 and 1/)
  assert.deepEqual(outputs.map((output) => output.nodeId), ["out2"])
})

test("cancelling stops the running node and every node after it", async () => {
  const abort = new AbortController()
  const updates: NodeUpdate[] = []
  const slow: Executors["pdf"] = async (request) => { abort.abort(); return pdfJob(request) }
  const outputs = await runWorkflow(graph(
    [["in", "input-pdf", 0, 0], ["rotate", "rotate", 250, 0], ["flip", "flip", 500, 0], ["out", "output", 750, 0]],
    [["in", "rotate"], ["rotate", "flip"], ["flip", "out"]],
  ), { in: [await pdfFixture("a.pdf", ["A"])] }, executors({ pdf: slow }), (update) => updates.push(update), abort.signal)
  assert.deepEqual(outputs, [])
  assert.deepEqual(finalStatus(updates), { in: "completed", rotate: "cancelled", flip: "cancelled", out: "cancelled" })
})

test("page-tool nodes run the page tools' own operations: delete, watermark, number, reverse, strip metadata", async () => {
  const source = await pdfFixture("pack.pdf", ["ONE", "TWO", "THREE"], 240, 0, "Secret title")
  const [output] = await runWorkflow(graph(
    [["in", "input-pdf", 0, 0], ["drop", "delete-pages", 250, 0, { removePages: "2" }], ["mark", "watermark", 500, 0, { watermarkText: "DRAFT" }],
      ["number", "page-numbers", 750, 0, { numberFormat: "n-of-total" }], ["flip", "reverse", 1000, 0], ["clean", "remove-metadata", 1250, 0], ["out", "output", 1500, 0]],
    [["in", "drop"], ["drop", "mark"], ["mark", "number"], ["number", "flip"], ["flip", "clean"], ["clean", "out"]],
  ), { in: [source] }, executors(), () => {})
  const [file] = output.files
  assert.deepEqual(await labels(file, ["ONE", "THREE"]), ["THREE", "ONE"])
  const document = await PDFDocument.load(new Uint8Array(await file.arrayBuffer()), { updateMetadata: false })
  assert.ok(document.getPages().every((page) => pageOperators(page).includes(hex("DRAFT"))))
  assert.ok(pageOperators(document.getPage(0)).includes(hex("2 / 2")))
  assert.equal(document.getTitle(), undefined)
})

test("two-input nodes pair their PDFs, and Edit metadata keeps details left empty", async () => {
  const [output] = await runWorkflow(graph(
    [["odd", "input-pdf", 0, 0], ["even", "input-pdf", 0, 200], ["mix", "alternate", 300, 0], ["meta", "edit-metadata", 600, 0, { author: "Asha" }], ["out", "output", 900, 0]],
    [["odd", "mix", "first"], ["even", "mix", "second"], ["mix", "meta"], ["meta", "out"]],
  ), { odd: [await pdfFixture("odd.pdf", ["P1", "P3"], 240, 0, "Kept title")], even: [await pdfFixture("even.pdf", ["P2", "P4"])] }, executors(), () => {})
  assert.deepEqual(await labels(output.files[0], ["P1", "P2", "P3", "P4"]), ["P1", "P2", "P3", "P4"])
  const document = await PDFDocument.load(new Uint8Array(await output.files[0].arrayBuffer()), { updateMetadata: false })
  assert.equal(document.getAuthor(), "Asha")
})

test("images become a PDF and Protect encrypts it for real", async () => {
  const photo = new File([await readFile(new URL("../../fixtures/images/photo.jpg", import.meta.url))], "photo.jpg", { type: "image/jpeg" })
  const outputs = await runWorkflow(graph(
    [["img", "input-images", 0, 0], ["pdf", "images-to-pdf", 250, 0, { pageSize: "image", margin: "none" }], ["lock", "protect", 500, 0, { password: "pw" }], ["out", "output", 750, 0]],
    [["img", "pdf"], ["pdf", "lock"], ["lock", "out"]],
  ), { img: [photo, photo] }, executors(), () => {})
  const bytes = new Uint8Array(await outputs[0].files[0].arrayBuffer())
  assert.ok(declaresEncryption(bytes))
  await assert.rejects(PDFDocument.load(bytes))
})

test("image nodes use Image Studio's jobs and names; blank pages, OCR and conversions use their tools' engines", async () => {
  const jobs: string[] = []
  const photo = new File(["png"], "Holiday.png", { type: "image/png" })
  const source = await pdfFixture("scan.pdf", ["ONE", "BLANK", "TWO"])
  const run = executors({
    image: async (file, job) => { jobs.push(job.kind === "resize" ? `resize:${JSON.stringify(job.resize)}` : job.kind); return { blob: new Blob(["x"], { type: "image/webp" }), input: "png", format: job.kind === "convert" ? job.format : "png", width: 1, height: 1, sourceWidth: 2, sourceHeight: 2 } },
    blankPages: async (_file, sensitivity) => { jobs.push(`blank:${sensitivity}`); return { blank: [1], pageCount: 3 } },
    recognize: async (_file, options) => { jobs.push(`ocr:${options.languages.join("+")}@${options.dpi}`); return [] },
    readText: async () => "Hello",
  })
  const outputs = await runWorkflow(graph([
    ["img", "input-images", 0, 0], ["resize", "image-resize", 250, 0, { size: 800 }], ["convert", "image-convert", 500, 0, { format: "webp" }], ["imgs", "output-zip", 750, 0, { fileName: "photos" }],
    ["pdf", "input-pdf", 0, 300], ["blank", "remove-blank-pages", 250, 300, { sensitivity: "scans" }], ["ocr", "ocr", 500, 300], ["text", "pdf-to-text", 750, 300], ["texts", "output", 1000, 300, { fileName: "notes" }],
    ["clean", "output", 750, 500, { fileName: "clean" }],
  ], [["img", "resize"], ["resize", "convert"], ["convert", "imgs"], ["pdf", "blank"], ["blank", "ocr"], ["ocr", "text"], ["text", "texts"], ["ocr", "clean"]]),
  { img: [photo], pdf: [source] }, run, () => {})
  assert.deepEqual(jobs, ['resize:{"mode":"longest","size":800,"allowUpscale":false}', "convert", "blank:scans", "ocr:eng@200"])
  assert.deepEqual(outputs.map((output) => output.files.map((file) => file.name)), [["Holiday-resized.webp"], ["scan-no-blanks.txt"], ["scan-no-blanks.pdf"]])
  assert.deepEqual(await labels(outputs[2].files[0], ["ONE", "TWO"]), ["ONE", "TWO"])
  assert.equal((await packOutput(outputs[0])).fileName, "photos.zip", "a ZIP node always packs")
  assert.equal((await packOutput(outputs[1])).fileName, "notes.txt")
})

/* ----------------------------------------------------------- templates */

test("every template is a valid graph that runs", async () => {
  assert.ok(TEMPLATES.length >= 4 && TEMPLATES.length <= 6)
  for (const template of TEMPLATES) {
    const g = fromTemplate(template)
    const ids = new Set(template.nodes.map((node) => node.id))
    for (const edge of template.edges) assert.ok(ids.has(edge.source) && ids.has(edge.target), `${template.id}: ${edge.source} → ${edge.target}`)
    for (const edge of g.edges) assert.ok(canConnect({ nodes: g.nodes, edges: g.edges.filter((other) => other !== edge) }, edge).ok, `${template.id}: ${edge.id}`)
    const needsPassword = g.nodes.some((node) => node.kind === "protect")
    assert.deepEqual(errors(g), needsPassword ? ["Protect: Enter a password to protect this PDF."] : [], template.id)
    if (needsPassword) g.nodes.find((node) => node.kind === "protect")!.options.password = "pw"
    const inputs = Object.fromEntries(await Promise.all(g.nodes.filter((node) => NODE_CATALOG[node.kind].inputs.length === 0).map(async (node) =>
      [node.id, node.kind === "input-pdf" ? [await pdfFixture("a.pdf", ["A"]), await pdfFixture("b.pdf", ["B"])] : [new File([await readFile(new URL("../../fixtures/images/photo.jpg", import.meta.url))], "photo.jpg", { type: "image/jpeg" })]] as const)))
    const run = executors({ image: async (file) => ({ blob: file, input: "jpeg", format: "jpeg", width: 1, height: 1, sourceWidth: 1, sourceHeight: 1 }) })
    const outputs = await runWorkflow(g, inputs, run, () => {})
    assert.equal(outputs.length, 1, template.id)
    assert.ok(outputs[0].files.length >= 1, template.id)
  }
})

/* ------------------------------------------------- storage and migration */

test("saving and exporting blank passwords; the open canvas keeps them", () => {
  const g = graph([["in", "input-pdf", 0, 0], ["lock", "protect", 250, 0, { password: "secret", ownerPassword: "boss" }], ["out", "output", 500, 0]], [["in", "lock"], ["lock", "out"]])
  assert.equal(forStorage(g).nodes[1].options.password, "")
  assert.equal(g.nodes[1].options.password, "secret")
  assert.equal(JSON.parse(exportJson(g)).nodes[1].options.ownerPassword, "")
  const saved = upsertSaved(null, g)
  assert.ok("raw" in saved && !saved.raw.includes("secret") && !saved.raw.includes("boss"))
})

test("export and import round-trip; bad files are refused with a reason", () => {
  const g = graph([["in", "input-pdf", 0, 0], ["rotate", "rotate", 250, 0, { rotation: 270 }], ["over", "overlay", 500, 0], ["out", "output", 750, 0]], [["in", "rotate"], ["rotate", "over", "base"], ["in", "over", "layer"], ["over", "out"]])
  const text = exportJson(g)
  assert.equal(JSON.parse(text).format, "hellyeah-workflow")
  const imported = importJson(text)
  assert.ok(imported.ok)
  assert.notEqual(imported.graph.id, g.id, "an import never replaces a saved workflow")
  assert.deepEqual(imported.graph.edges.map((edge) => [edge.source, edge.target, edge.targetHandle]), g.edges.map((edge) => [edge.source, edge.target, edge.targetHandle]))
  assert.equal(imported.graph.nodes[1].options.rotation, 270)

  const refuse = (value: unknown) => { const result = importJson(typeof value === "string" ? value : JSON.stringify(value)); assert.ok(!result.ok); return result.reason }
  assert.equal(refuse("{not json"), "That file isn’t valid JSON.")
  assert.equal(refuse({ hello: "world" }), "That file isn’t a HellYeah workflow.")
  assert.equal(refuse({ format: "something-else", schemaVersion: 3 }), "That file isn’t a HellYeah workflow.")
  assert.equal(refuse({ ...JSON.parse(text), schemaVersion: 9 }), "It was made by a newer version of HellYeah. Update and try again.")
  assert.equal(refuse({ ...JSON.parse(text), nodes: [...JSON.parse(text).nodes, { id: "x", kind: "teleport", position: { x: 0, y: 0 }, options: {} }] }), "It uses a step this version doesn’t have: “teleport”.")
  assert.equal(refuse({ ...JSON.parse(text), nodes: [{ id: "x" }] }), "Some of its nodes are damaged (missing an id, a kind or a position).")
  const imageIntoRotate = { ...JSON.parse(text), nodes: [...JSON.parse(text).nodes, { id: "img", kind: "input-images", position: { x: 0, y: 0 }, options: {} }], edges: [{ source: "img", target: "rotate", targetHandle: "in" }] }
  assert.equal(refuse(imageIntoRotate), "One of its connections isn’t allowed: Rotate takes PDF, not Images. Add “Images to PDF” between them.")
})

test("schema 2 graphs from the first canvas open with their settings and still produce the same result", async () => {
  const old = {
    schemaVersion: 2, id: "old", name: "Old canvas", savedAt: "2026-11-01T00:00:00.000Z",
    nodes: [
      { id: "pdfs", kind: "input-pdf", position: { x: 0, y: 0 }, options: {} },
      { id: "photos", kind: "input-images", position: { x: 0, y: 300 }, options: { pageSize: "image", margin: "none" } },
      { id: "merge", kind: "merge", position: { x: 250, y: 100 }, options: {} },
      { id: "order", kind: "organize", position: { x: 500, y: 100 }, options: { order: "2-1" } },
      { id: "numbers", kind: "page-numbers", position: { x: 750, y: 100 }, options: { format: "{n} / {total}", position: "bottom-right" } },
      { id: "squash", kind: "compress", position: { x: 1000, y: 100 }, options: { level: "strong" } },
      { id: "out", kind: "output", position: { x: 1250, y: 100 }, options: { fileName: "pack" } },
      { id: "future", kind: "teleport", position: { x: 0, y: 0 }, options: {} },
    ],
    edges: [{ id: "1", source: "pdfs", target: "merge" }, { id: "2", source: "photos", target: "merge" }, { id: "3", source: "merge", target: "order" }, { id: "4", source: "order", target: "numbers" }, { id: "5", source: "numbers", target: "squash" }, { id: "6", source: "squash", target: "out" }],
  }
  const parsed = parseGraph(old)
  assert.ok(parsed.ok)
  assert.deepEqual(parsed.notes, ["1 step this version can’t run was left out."])
  const byId = Object.fromEntries(parsed.graph.nodes.map((node) => [node.id, node]))
  assert.equal(byId["photos-pdf"].kind, "images-to-pdf", "the old images input made its own PDF; that's now a node")
  assert.deepEqual([byId["photos-pdf"].options.pageSize, byId["photos-pdf"].options.margin], ["image", "none"])
  assert.equal(byId.order.options.pageOrder, "2-1")
  assert.equal(byId.numbers.options.numberFormat, "n-of-total")
  assert.equal(byId.squash.options.compression, "strong")
  assert.deepEqual(errors(parsed.graph), [])
  assert.ok(parsed.graph.edges.some((edge) => edge.source === "photos-pdf" && edge.target === "merge"))

  const photo = new File([await readFile(new URL("../../fixtures/images/photo.jpg", import.meta.url))], "photo.jpg", { type: "image/jpeg" })
  const [output] = await runWorkflow(parsed.graph, { pdfs: [await pdfFixture("a.pdf", ["A"])], photos: [photo] }, executors(), () => {})
  assert.equal(output.fileName, "pack")
  assert.equal((await PDFDocument.load(new Uint8Array(await output.files[0].arrayBuffer()))).getPageCount(), 2)
})

test("old list recipes and scan recipes open as workflows that produce the same result", async () => {
  const recipe: PdfRecipe = { schemaVersion: 1, id: "r", name: "Monthly Pack", mode: "combine", savedAt: "", steps: [{ operation: "pdf.organize", order: "2-1" }, { operation: "pdf.optimize" }] }
  const converted = fromListRecipe(recipe)
  assert.deepEqual(converted.nodes.map((node) => node.kind), ["input-pdf", "merge", "organize", "compress", "output"])
  assert.equal(converted.nodes[3].options.compression, "lossless", "compress steps saved before levels keep their lossless meaning")
  assert.equal(converted.nodes[4].options.fileName, "monthly-pack")
  const a = await pdfFixture("a.pdf", ["A"])
  const b = await pdfFixture("b.pdf", ["B"])
  const [graphOutput] = await runWorkflow(converted, { input: [a, b] }, executors(), () => {})
  const [listOutput] = await runRecipe(recipe, [{ id: "A", file: a }, { id: "B", file: b }], pdfJob, () => {})
  assert.deepEqual(await labels(graphOutput.files[0], ["A", "B"]), await labels(new File([listOutput.artifact!.blob], "x.pdf"), ["A", "B"]))
  assert.deepEqual(fromListRecipe({ ...recipe, mode: "each" }).nodes.map((node) => node.kind), ["input-pdf", "organize", "compress", "output"])

  const scan = fromScanRecipe({ id: "s", name: "Paper to clean PDF", steps: ["capture", "rotate", "grayscale", "compress", "export"], savedAt: "2026-10-01" })!
  assert.deepEqual(scan.graph.nodes.map((node) => node.kind), ["input-images", "images-to-pdf", "grayscale", "compress", "output"])
  assert.equal(scan.notes.length, 1, "the hand rotation step is explained, not silently dropped")
  assert.deepEqual(errors(scan.graph), [])
})

test("the saved library saves, lists, renames, duplicates, deletes and opens every older format", () => {
  const g = { ...starterGraph(), id: "mine", name: "  Mine  " }
  const first = upsertSaved(null, g, new Date("2026-12-01"))
  assert.ok("raw" in first)
  assert.equal(first.graph.name, "Mine")
  const renamed = renameSaved(first.raw, "mine", "Monthly")!
  assert.equal(renameSaved(first.raw, "mine", "   "), null)
  const duplicated = duplicateSaved(renamed, "mine", new Date("2026-12-02"))
  assert.equal(typeof duplicated, "string")
  const lists = { saved: duplicated as string, listRecipes: JSON.stringify([{ schemaVersion: 1, id: "old", name: "Old list", mode: "each", savedAt: "2026-10-01", steps: [{ operation: "pdf.rotate", rotation: 90 }] }]), scanRecipes: JSON.stringify([{ id: "s1", name: "Scan it", steps: ["capture", "export"], savedAt: "2026-09-01" }]) }
  const summaries = summarizeSaved([lists.saved, lists.listRecipes, lists.scanRecipes].join("\u0000"))
  assert.deepEqual(summaries.map((item) => [item.name, item.source]), [["Monthly copy", "graph"], ["Monthly", "graph"], ["Old list", "list"], ["Scan it", "scan"]])
  for (const item of summaries) assert.ok("graph" in loadSaved(lists, item.id), item.name)
  assert.deepEqual((loadSaved(lists, "old") as { graph: WorkflowGraph }).graph.nodes.map((node) => node.kind), ["input-pdf", "rotate", "output"])
  assert.ok("error" in loadSaved(lists, "missing"))
  assert.deepEqual(JSON.parse(removeSaved(lists.saved, "mine")).map((item: { name: string }) => item.name), ["Monthly copy"])

  const full = JSON.stringify(Array.from({ length: SAVED_LIMIT }, (_, index) => ({ id: `w${index}`, name: "x", nodes: [] })))
  assert.deepEqual(upsertSaved(full, g), { error: `You can keep up to ${SAVED_LIMIT} workflows. Delete one first.` })
  assert.ok("raw" in upsertSaved(full, { ...g, id: "w3" }), "replacing one that's already saved is fine")
})

test("a chosen folder gives an input node only the files it takes, in natural name order", () => {
  const folder = ["b10.pdf", "b2.PDF", ".hidden.pdf", "notes.txt", "photo.png"].map((name) => new File(["x"], name))
  assert.deepEqual(filesFromFolder("input-pdf", folder).map((file) => file.name), ["b2.PDF", "b10.pdf"])
  assert.deepEqual(filesFromFolder("input-images", folder).map((file) => file.name), ["photo.png"])
  assert.deepEqual(filesFromFolder("input-files", folder).map((file) => file.name), ["b2.PDF", "b10.pdf", "notes.txt", "photo.png"])
})

test("a chosen folder skips hidden folders and keeps subfolders in path order", () => {
  const at = (path: string) => {
    const file = new File(["x"], path.split("/").pop()!)
    Object.defineProperty(file, "webkitRelativePath", { value: path })
    return file
  }
  const folder = ["scans/b/1.pdf", "scans/a/2.pdf", "scans/a/10.pdf", "scans/.git/x.pdf", "scans/__MACOSX/a/._2.pdf", "scans/__MACOSX/c.pdf"].map(at)
  assert.deepEqual(filesFromFolder("input-pdf", folder).map((file) => file.webkitRelativePath), ["scans/a/2.pdf", "scans/a/10.pdf", "scans/b/1.pdf"])
})
