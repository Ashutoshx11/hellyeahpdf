import assert from "node:assert/strict"
import { test } from "node:test"

import { acceptSources, PDF_LIMITS, validateImageSources, validatePdfSources } from "../../lib/document-runtime/contracts.ts"

const pdf = (id: string, name: string, bytes = 10) => ({ id, file: new File([new Uint8Array(bytes)], name, { type: "application/pdf" }) })

test("one empty or wrong file is named and left out; the others are kept in order", () => {
  const { accepted, rejected } = acceptSources([], [pdf("a", "normal.pdf"), pdf("b", "empty.pdf", 0), { id: "c", file: new File(["x"], "notes.txt") }, pdf("d", "normal2.pdf")], validatePdfSources)
  assert.deepEqual(accepted.map((source) => source.id), ["a", "d"])
  assert.match(rejected ?? "", /“empty\.pdf” is empty/)
  assert.match(rejected ?? "", /“notes\.txt” isn’t a PDF/)
})

test("the count limit keeps the earliest files that fit and says so once", () => {
  const existing = Array.from({ length: PDF_LIMITS.maximumFiles - 1 }, (_, index) => pdf(`kept-${index}`, `${index}.pdf`))
  const { accepted, rejected } = acceptSources(existing, [pdf("x", "x.pdf"), pdf("y", "y.pdf"), pdf("z", "z.pdf")], validatePdfSources)
  assert.deepEqual(accepted.map((source) => source.id), ["x"])
  assert.equal(rejected, "Choose no more than 30 PDFs.")
})

test("a HEIC photo is explained without dropping the JPGs around it", () => {
  const image = (id: string, name: string, type: string) => ({ id, file: new File(["x"], name, { type }) })
  const { accepted, rejected } = acceptSources([], [image("a", "one.jpg", "image/jpeg"), image("b", "photo.heic", "image/heic"), image("c", "two.png", "image/png")], validateImageSources)
  assert.deepEqual(accepted.map((source) => source.id), ["a", "c"])
  assert.match(rejected ?? "", /“photo\.heic” is a HEIC photo/)
})

test("a clean selection has nothing rejected", () => {
  assert.equal(acceptSources([], [pdf("a", "a.pdf")], validatePdfSources).rejected, null)
})
