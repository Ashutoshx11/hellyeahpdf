import assert from "node:assert/strict"
import { test } from "node:test"
import { PDFDocument } from "pdf-lib"

import { DocumentJobError } from "../../lib/document-runtime/contracts.ts"
import { repairPdf } from "../../lib/document-runtime/engines/qpdf-security.ts"
import { pageOperators } from "./fixtures.ts"
import { nodeQpdf } from "./qpdf-node.ts"
import { richPdf } from "./rich-fixtures.ts"

// Repair against the ways files really break: an interrupted download, and a cross-reference table that
// points at the wrong place or is missing. qpdf's WebAssembly build can't recover either, so pdf-lib salvages.

const labels = ["Page one", "Page two", "Page three", "Page four", "Page five"]

/** The fixture rewritten by qpdf with a classic cross-reference table (or object streams), as many producers write it. */
async function layout(args: string[]) {
  const qpdf = await nodeQpdf()
  qpdf.FS.writeFile("/in.pdf", new Uint8Array(await (await richPdf("in.pdf", labels)).arrayBuffer()))
  try { qpdf.callMain([...args, "/in.pdf", "/out.pdf"]) } catch { /* exit status */ }
  return qpdf.FS.readFile("/out.pdf")
}

async function repair(bytes: Uint8Array) {
  const result = await repairPdf({ id: "A", file: new File([new Uint8Array(bytes)], "damaged.pdf", { type: "application/pdf" }) }, nodeQpdf)
  const document = await PDFDocument.load(await result.blob.arrayBuffer())
  assert.equal(result.pageCount, document.getPageCount())
  return { result, drawn: document.getPages().map((page) => labels.find((label) => pageOperators(page).includes(Buffer.from(label).toString("hex").toUpperCase())) ?? "blank") }
}

const latin1 = (bytes: Uint8Array) => Buffer.from(bytes).toString("latin1")
const bytesOf = (text: string) => new Uint8Array(Buffer.from(text, "latin1"))

test("a file cut off part-way keeps every page whose drawing arrived, in order, and drops the ones that didn't", async () => {
  const classic = await layout(["--object-streams=disable"])
  const whole = await repair(classic.subarray(0, Math.floor(classic.length * 0.9)))
  assert.deepEqual(whole.drawn, labels, "only the index and the end were lost")
  assert.equal(whole.result.problemsFound, true)

  // Cut anywhere: the result is either a clear error or the pages that survived, in order, none of them blank.
  let partials = 0
  for (let tenth = 3; tenth <= 9; tenth += 1) {
    for (const bytes of [classic, await layout(["--object-streams=generate"])]) {
      try {
        const { drawn } = await repair(bytes.subarray(0, Math.floor(bytes.length * tenth / 10)))
        assert.ok(!drawn.includes("blank") && drawn.length >= 1, `${tenth}0%: ${drawn}`)
        assert.deepEqual(drawn, labels.filter((label) => drawn.includes(label)), `${tenth}0% keeps page order`)
        if (drawn.length < labels.length) partials += 1
      } catch (error) {
        assert.ok(error instanceof DocumentJobError && error.code === "INVALID_PDF", `${tenth}0%: ${error}`)
      }
    }
  }
  assert.ok(partials > 0, "some cuts recover only part of the document")

})

test("a wrong startxref, shifted offsets or a missing table are rebuilt with every page", async () => {
  const text = latin1(await layout(["--object-streams=disable"]))
  const table = text.indexOf("\nxref")
  const cases = {
    "wrong startxref": `${text.slice(0, text.lastIndexOf("startxref"))}startxref\n999999\n%%EOF\n`,
    "shifted offsets": text.slice(0, table) + text.slice(table).replace(/(\d{10}) 00000 n/g, (_, offset) => `${String(Number(offset) + 7).padStart(10, "0")} 00000 n`),
    "no table or trailer": `${text.slice(0, table)}\n%%EOF\n`,
  }
  for (const [label, broken] of Object.entries(cases)) {
    const { drawn, result } = await repair(bytesOf(broken))
    assert.deepEqual(drawn, labels, label)
    assert.equal(result.problemsFound, true, label)
  }
})

test("a file with no pages left in it fails clearly", async () => {
  const classic = await layout(["--object-streams=disable"])
  await assert.rejects(repair(classic.subarray(0, 200)), (error: unknown) => error instanceof DocumentJobError && error.code === "INVALID_PDF" && /too damaged/.test(error.message))
})
