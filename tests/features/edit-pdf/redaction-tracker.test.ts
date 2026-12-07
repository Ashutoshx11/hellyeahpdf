import assert from "node:assert/strict"
import { test } from "node:test"

import { readFile } from "node:fs/promises"

import { PDFIUM_BYTES, PDFIUM_VERSION } from "../../../features/edit-pdf/model/editor-assets.ts"
import { createRedactionTracker } from "../../../features/edit-pdf/model/redaction-tracker.ts"

const pending = (documentId: string, marks: Array<{ id: string; text?: string }>) => ({ kind: "pending" as const, documentId, pending: { 0: marks } })

test("marks that leave the pending list are applied, with their text", () => {
  const tracker = createRedactionTracker()
  tracker.record(pending("doc", [{ id: "a", text: "Asha Traders" }, { id: "b", text: "PAN ABCDE1234F\n9876543210" }, { id: "area" }]))
  assert.deepEqual(tracker.appliedTexts("doc"), [])
  tracker.record(pending("doc", []))
  assert.deepEqual(tracker.appliedTexts("doc"), ["Asha Traders", "PAN ABCDE1234F", "9876543210"])
})

test("removed or cleared marks are never treated as applied", () => {
  const tracker = createRedactionTracker()
  tracker.record(pending("doc", [{ id: "keep", text: "Secret" }, { id: "drop", text: "Not secret" }]))
  tracker.record({ kind: "removed", documentId: "doc", id: "drop" })
  tracker.record(pending("doc", [{ id: "keep", text: "Secret" }]))
  tracker.record({ kind: "cleared", documentId: "doc" })
  tracker.record(pending("doc", []))
  assert.deepEqual(tracker.appliedTexts("doc"), [])
})

test("applying one mark leaves others pending; documents are tracked separately and can be forgotten", () => {
  const tracker = createRedactionTracker()
  tracker.record(pending("one", [{ id: "a", text: "Alpha" }, { id: "b", text: "Beta" }]))
  tracker.record(pending("two", [{ id: "c", text: "Gamma" }]))
  tracker.record(pending("one", [{ id: "b", text: "Beta" }]))
  assert.deepEqual(tracker.appliedTexts("one"), ["Alpha"])
  assert.deepEqual(tracker.appliedTexts("two"), [])
  tracker.forget("one")
  assert.deepEqual(tracker.appliedTexts("one"), [])
})

test("a mark that comes back (undo) is pending again, and duplicates collapse", () => {
  const tracker = createRedactionTracker()
  tracker.record(pending("doc", [{ id: "a", text: "Asha" }, { id: "b", text: "asha" }]))
  tracker.record(pending("doc", []))
  assert.deepEqual(tracker.appliedTexts("doc"), ["Asha"])
  tracker.record(pending("doc", [{ id: "a" }]))
  assert.deepEqual(tracker.appliedTexts("doc"), ["asha"])
})

test("the editor's asset version matches the installed PDFium package", async () => {
  const installed = JSON.parse(await readFile(new URL("../../../node_modules/@embedpdf/pdfium/package.json", import.meta.url), "utf8")).version
  assert.equal(PDFIUM_VERSION, installed)
})

test("the size used for the editor's download progress is the real size of the served pdfium.wasm", async () => {
  const { stat } = await import("node:fs/promises")
  assert.equal((await stat(new URL(`../../../public/embedpdf/${PDFIUM_VERSION}/pdfium.wasm`, import.meta.url))).size, PDFIUM_BYTES)
})
