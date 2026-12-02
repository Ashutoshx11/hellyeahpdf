import assert from "node:assert/strict"
import { test } from "node:test"

import { namedFile } from "../../lib/document-runtime/exports/download-name.ts"

test("the typed name replaces the stem and the suggested extension stays", () => {
  assert.equal(namedFile("GST March return", "scan-compressed.pdf"), "GST March return.pdf")
  assert.equal(namedFile("pages", "minutes-split.zip"), "pages.zip")
  assert.equal(namedFile("my flow", "my.workflow.json"), "my flow.json")
})

test("an extension typed by the user is not doubled, whatever its case", () => {
  assert.equal(namedFile("invoice.pdf", "scan.pdf"), "invoice.pdf")
  assert.equal(namedFile("invoice.PDF", "scan.pdf"), "invoice.pdf")
  assert.equal(namedFile("invoice.pdf.pdf", "scan.pdf"), "invoice.pdf.pdf")
  assert.equal(namedFile("invoice.zip", "scan.pdf"), "invoice.zip.pdf")
})

test("characters invalid in file names become dashes and whitespace collapses", () => {
  assert.equal(namedFile('a/b\\c:d*e?f"g<h>i|j', "x.pdf"), "a-b-c-d-e-f-g-h-i-j.pdf")
  assert.equal(namedFile("  Q1 \t  report \n final  ", "x.pdf"), "Q1 report final.pdf")
  assert.equal(namedFile("a   b", "x.pdf"), "a b.pdf")
})

test("nothing usable typed falls back to the suggested name", () => {
  assert.equal(namedFile("", "scan-compressed.pdf"), "scan-compressed.pdf")
  assert.equal(namedFile("   ", "scan-compressed.pdf"), "scan-compressed.pdf")
  assert.equal(namedFile("...", "scan-compressed.pdf"), "scan-compressed.pdf")
  assert.equal(namedFile(".pdf", "scan-compressed.pdf"), "scan-compressed.pdf")
})

test("leading and trailing dots and spaces are stripped", () => {
  assert.equal(namedFile("..hidden", "x.pdf"), "hidden.pdf")
  assert.equal(namedFile("name. .", "x.pdf"), "name.pdf")
})

test("a suggestion without an extension gets none", () => {
  assert.equal(namedFile("notes", "README"), "notes")
  assert.equal(namedFile("notes.txt", "README"), "notes.txt")
})

test("the stem is capped at 150 characters", () => {
  assert.equal(namedFile("a".repeat(200), "x.pdf"), `${"a".repeat(150)}.pdf`)
})
