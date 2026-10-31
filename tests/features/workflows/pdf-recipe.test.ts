import assert from "node:assert/strict"
import { test } from "node:test"
import JSZip from "jszip"
import { PDFDocument } from "pdf-lib"

import { DocumentJobError, type PdfJobRequest } from "../../../lib/document-runtime/contracts.ts"
import { executePdfJob } from "../../../lib/document-runtime/operations/execute-pdf-job.ts"
import { parseRecipes, recipeProblems, removeRecipe, runRecipe, upsertRecipe, type PdfRecipe, type RecipeStep, type RunUpdate } from "../../../features/workflows/model/pdf-recipe.ts"
import { pageOperators, pdfFixture } from "../../document-runtime/fixtures.ts"

const hex = (text: string) => Buffer.from(text).toString("hex").toUpperCase()

function recipe(steps: RecipeStep[], mode: PdfRecipe["mode"] = "combine", name = "Monthly bills"): PdfRecipe {
  return { schemaVersion: 1, id: "recipe-1", name, mode, steps, savedAt: "2026-10-31T00:00:00.000Z" }
}

const run = (request: PdfJobRequest) => executePdfJob(request, () => {})

async function labels(blob: Blob, candidates: string[]) {
  const document = await PDFDocument.load(await blob.arrayBuffer())
  return document.getPages().map((page) => candidates.find((label) => pageOperators(page).includes(hex(label))) ?? "?")
}

test("combine mode merges in order, then runs every step on the result", async () => {
  const inputs = [
    { id: "A", file: await pdfFixture("first.pdf", ["A1", "A2"]) },
    { id: "B", file: await pdfFixture("second.pdf", ["B1"]) },
  ]
  const updates: RunUpdate[] = []
  const [output] = await runRecipe(recipe([
    { operation: "pdf.organize", order: "3, 1" },
    { operation: "pdf.rotate", rotation: 90 },
  ]), inputs, run, (update) => updates.push(update))

  assert.equal(output.error, null)
  assert.equal(output.artifact?.fileName, "monthly-bills.pdf")
  assert.deepEqual(await labels(output.artifact!.blob, ["A1", "A2", "B1"]), ["B1", "A1"])
  const document = await PDFDocument.load(await output.artifact!.blob.arrayBuffer())
  assert.deepEqual(document.getPages().map((page) => page.getRotation().angle), [90, 90])
  // merge + 2 steps, each running then completed
  assert.deepEqual(updates.map((update) => `${update.step}:${update.status}`), ["0:running", "0:completed", "1:running", "1:completed", "2:running", "2:completed"])
})

test("a final split step returns a ZIP named after the recipe", async () => {
  const inputs = [{ id: "A", file: await pdfFixture("deck.pdf", ["P1", "P2"]) }]
  const [output] = await runRecipe(recipe([{ operation: "pdf.flip", direction: "vertical" }, { operation: "pdf.split", mode: "every", ranges: "" }]), inputs, run, () => {})
  assert.equal(output.artifact?.fileName, "monthly-bills.zip")
  assert.equal(Object.keys((await JSZip.loadAsync(await output.artifact!.blob.arrayBuffer())).files).length, 2)
})

test("each mode keeps going after one PDF fails and reports the failing step", async () => {
  const inputs = [
    { id: "good", file: await pdfFixture("good.pdf", ["G1", "G2", "G3"]) },
    { id: "short", file: await pdfFixture("short.pdf", ["S1"]) },
    { id: "also-good", file: await pdfFixture("also.pdf", ["O1", "O2", "O3"]) },
  ]
  const updates: RunUpdate[] = []
  const outputs = await runRecipe(recipe([{ operation: "pdf.rotate", rotation: 180 }, { operation: "pdf.organize", order: "3-1" }], "each", "Fix scans"), inputs, run, (update) => updates.push(update))

  assert.deepEqual(outputs.map((output) => output.artifact?.fileName ?? null), ["good-fix-scans.pdf", null, "also-fix-scans.pdf"])
  assert.equal(outputs[1].failedStep, 1)
  assert.equal(outputs[1].error?.code, "INVALID_REQUEST")
  assert.match(outputs[1].error!.message, /between 1 and 1/)
  assert.deepEqual(await labels(outputs[2].artifact!.blob, ["O1", "O2", "O3"]), ["O3", "O2", "O1"])
  assert.ok(updates.some((update) => update.input === 1 && update.step === 1 && update.status === "failed"))
})

test("a cancelled step stops its lane and skips the rest", async () => {
  const inputs = [{ id: "A", file: await pdfFixture("a.pdf", ["A1"]) }]
  const updates: RunUpdate[] = []
  const cancelling = async (request: PdfJobRequest) => {
    if (request.operation === "pdf.flip") throw new DocumentJobError("CANCELLED", "Cancelled.")
    return run(request)
  }
  const [output] = await runRecipe(recipe([{ operation: "pdf.rotate", rotation: 90 }, { operation: "pdf.flip", direction: "horizontal" }, { operation: "pdf.optimize" }]), inputs, cancelling, (update) => updates.push(update))
  assert.equal(output.artifact, null)
  assert.equal(output.error?.code, "CANCELLED")
  assert.deepEqual(updates.filter((update) => update.status !== "running").map((update) => `${update.step}:${update.status}`), ["0:completed", "1:cancelled", "2:skipped"])
})

test("problems are found before any PDF is read", async () => {
  const one = [{ id: "A", file: new File(["%PDF"], "a.pdf") }]
  assert.deepEqual(recipeProblems(recipe([]), one), ["Add at least one step."])
  assert.deepEqual(recipeProblems(recipe([]), [...one, { id: "B", file: new File(["%PDF"], "b.pdf") }]), [])
  assert.deepEqual(recipeProblems(recipe([{ operation: "pdf.split", mode: "every", ranges: "" }, { operation: "pdf.optimize" }])), ["Step 1: Split must be the last step."])
  assert.deepEqual(recipeProblems(recipe([{ operation: "pdf.split", mode: "every", ranges: "" }], "each")), ["Step 1: Split can’t be used when each PDF is processed separately."])
  assert.match(recipeProblems(recipe([{ operation: "pdf.rotate", rotation: 45 } as unknown as RecipeStep]))[0], /^Step 1: Choose a rotation/)
  assert.deepEqual(recipeProblems(recipe([{ operation: "pdf.optimize" }], "combine", " ")), ["Give the recipe a name."])
  let called = false
  await assert.rejects(runRecipe(recipe([]), one, async (request) => { called = true; return run(request) }, () => {}), /at least one step/)
  assert.equal(called, false)
})

test("saving keeps unknown stored entries; loading drops only unsupported steps", () => {
  const legacy = { id: "scan", name: "Old scan recipe", steps: ["capture", "export"], savedAt: "2025-01-01" }
  const future = { schemaVersion: 1, id: "future", name: "Future", mode: "combine", savedAt: "2027-01-01", steps: [{ operation: "pdf.ocr" }, { operation: "pdf.optimize" }] }
  let raw = JSON.stringify([legacy, future])

  const loaded = parseRecipes(raw)
  assert.deepEqual(loaded.map((item) => [item.id, item.steps.length, item.droppedSteps]), [["future", 1, 1]])

  raw = upsertRecipe(raw, recipe([{ operation: "pdf.optimize" }]))
  raw = upsertRecipe(raw, { ...recipe([{ operation: "pdf.rotate", rotation: 180 }]), name: "Renamed" })
  const stored = JSON.parse(raw)
  assert.deepEqual(stored.map((item: { id: string }) => item.id), ["recipe-1", "scan", "future"])
  assert.deepEqual(stored[1], legacy)
  assert.deepEqual(stored[2], future, "entries this version can't fully read are kept byte-for-byte")
  assert.equal(parseRecipes(raw)[0].name, "Renamed")

  assert.deepEqual(JSON.parse(removeRecipe(raw, "recipe-1")).map((item: { id: string }) => item.id), ["scan", "future"])
  assert.deepEqual(parseRecipes("not json"), [])
})
