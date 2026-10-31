import assert from "node:assert/strict"
import { test } from "node:test"

import { HISTORY_LIMIT, addToHistory, parseHistory, parseStarred, type HistoryEntry } from "../../../lib/workspace/library.ts"

const entry = (fileName: string, path = "/tools/merge-pdfs", at = "2026-10-31T10:00:00.000Z"): HistoryEntry => ({ fileName, path, title: "Merge PDFs", at })

test("starred tools keep only real, unique tool paths", () => {
  assert.deepEqual(parseStarred(JSON.stringify(["/tools/merge-pdfs", "/tools/merge-pdfs", "/tools/gone", 42, "/tools/edit-pdf"])), ["/tools/merge-pdfs", "/tools/edit-pdf"])
  assert.deepEqual(parseStarred("not json"), [])
  assert.deepEqual(parseStarred(null), [])
})

test("history is newest first, capped, and a repeat download moves to the top", () => {
  let history: HistoryEntry[] = []
  for (let index = 0; index < HISTORY_LIMIT + 5; index += 1) history = addToHistory(history, entry(`file-${index}.pdf`))
  assert.equal(history.length, HISTORY_LIMIT)
  assert.equal(history[0].fileName, `file-${HISTORY_LIMIT + 4}.pdf`)
  history = addToHistory(history, entry("file-20.pdf", "/tools/merge-pdfs", "2026-11-01T00:00:00.000Z"))
  assert.equal(history[0].at, "2026-11-01T00:00:00.000Z")
  assert.equal(history.filter((item) => item.fileName === "file-20.pdf").length, 1)
  assert.equal(addToHistory(history, entry("file-20.pdf", "/tools/split-pdf")).filter((item) => item.fileName === "file-20.pdf").length, 2, "the same name from another tool is a separate entry")
})

test("stored history drops malformed entries", () => {
  assert.deepEqual(parseHistory(JSON.stringify([entry("ok.pdf"), { fileName: "no-date.pdf", path: "/x", title: "X", at: "nope" }, null, "x"])).map((item) => item.fileName), ["ok.pdf"])
  assert.deepEqual(parseHistory("{"), [])
})
