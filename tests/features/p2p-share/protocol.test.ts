import assert from "node:assert/strict"
import { test } from "node:test"

import { FileAssembler, MAX_FILE_BYTES, MAX_FILES, formatRate, formatSize, pieces, readControl, readPieceHeader, safeFileName, uniqueNames } from "../../../features/p2p-share/model/protocol.ts"

const file = (id: string, size = 10, name = `${id}.pdf`) => ({ id, name, size, type: "application/pdf" })

test("control messages are checked before they are trusted", () => {
  assert.deepEqual(readControl({ type: "manifest", files: [file("a")] }), { type: "manifest", files: [file("a")] })
  assert.deepEqual(readControl({ type: "request", fileIds: ["a", "b"], transfer: "t" }), { type: "request", fileIds: ["a", "b"], transfer: "t" })
  assert.deepEqual(readControl({ type: "cancel", extra: 1 }), { type: "cancel" })
  assert.deepEqual(readControl({ type: "stopped" }), { type: "stopped" })
  const bad = [null, "manifest", [], { type: "nope" }, { type: "manifest" }, { type: "manifest", files: [{ id: "a" }] },
    { type: "manifest", files: [file("a"), file("a")] }, { type: "manifest", files: [file("a", -1)] }, { type: "manifest", files: [file("a", 1.5)] },
    { type: "manifest", files: [file("a", MAX_FILE_BYTES + 1)] }, { type: "manifest", files: [file("a", 1, "")] },
    { type: "manifest", files: Array.from({ length: MAX_FILES + 1 }, (_, index) => file(String(index))) },
    { type: "request", fileIds: [1], transfer: "t" }, { type: "request", transfer: "t" }, { type: "request", fileIds: ["a"] }]
  for (const value of bad) assert.equal(readControl(value), null, JSON.stringify(value)?.slice(0, 80))
})

test("names from the other side can't reach outside the download folder", () => {
  const manifest = readControl({ type: "manifest", files: [file("a", 1, "../../etc/passwd"), file("b", 1, "C:\\Windows\\evil.exe"), file("c", 1, "...hidden"), file("d", 1, "a\u0000b\u001f.pdf"), file("e", 1, "/")] })
  assert.ok(manifest?.type === "manifest")
  assert.deepEqual(manifest.files.map((entry) => entry.name), ["passwd", "evil.exe", "hidden", "ab.pdf", "file"])
  assert.equal(safeFileName("x".repeat(250)).length, 200)
})

test("repeated names get (2), (3) when saved together", () => {
  assert.deepEqual(uniqueNames(["a.pdf", "A.pdf", "a.pdf", "b", "b", ".env"]), ["a.pdf", "A (2).pdf", "a (3).pdf", "b", "b (2)", ".env"])
})

test("piece headers are checked", () => {
  assert.deepEqual(readPieceHeader({ transfer: "t", fileId: "a", index: 0, offset: 0, last: true }), { transfer: "t", fileId: "a", index: 0, offset: 0, last: true })
  for (const value of [null, {}, { fileId: "a", index: 0, offset: 0, last: true }, { transfer: "t", fileId: "a", index: -1, offset: 0, last: true }, { transfer: "t", fileId: "a", index: 0, offset: 0, last: "yes" }]) assert.equal(readPieceHeader(value), null)
})

test("a file is cut into pieces that cover it exactly", () => {
  assert.deepEqual(pieces(0, 4), [{ index: 0, offset: 0, end: 0 }])
  assert.deepEqual(pieces(4, 4), [{ index: 0, offset: 0, end: 4 }])
  assert.deepEqual(pieces(9, 4), [{ index: 0, offset: 0, end: 4 }, { index: 1, offset: 4, end: 8 }, { index: 2, offset: 8, end: 9 }])
})

test("the assembler rebuilds a file and refuses anything out of order, too big or too short", async () => {
  const bytes = new Uint8Array(Array.from({ length: 9 }, (_, index) => index))
  const feed = (assembler: FileAssembler, size = 9) => pieces(size, 4).map((range) => assembler.add({ transfer: "t", fileId: "a", index: range.index, offset: range.offset, last: range.end === size }, bytes.slice(range.offset, range.end)))

  const whole = feed(new FileAssembler(file("a", 9))).at(-1)
  assert.ok(whole instanceof Blob)
  assert.deepEqual(new Uint8Array(await whole.arrayBuffer()), bytes)
  assert.equal(whole.type, "application/pdf")

  const empty = new FileAssembler(file("a", 0)).add({ transfer: "t", fileId: "a", index: 0, offset: 0, last: true }, new Uint8Array())
  assert.equal(empty?.size, 0)

  const skipped = new FileAssembler(file("a", 9))
  assert.throws(() => skipped.add({ transfer: "t", fileId: "a", index: 1, offset: 4, last: false }, bytes.slice(4, 8)), /out of order/)
  assert.throws(() => new FileAssembler(file("a", 9)).add({ transfer: "t", fileId: "b", index: 0, offset: 0, last: false }, bytes), /another file/)
  assert.throws(() => feed(new FileAssembler(file("a", 8))), /bigger than the sender said/)
  assert.throws(() => new FileAssembler(file("a", 9)).add({ transfer: "t", fileId: "a", index: 0, offset: 0, last: true }, bytes.slice(0, 4)), /incomplete/)
})

test("sizes and speeds read naturally", () => {
  assert.deepEqual([formatSize(0), formatSize(1023), formatSize(1536), formatSize(5 * 1024 * 1024), formatSize(150 * 1024 * 1024), formatSize(3 * 1024 ** 3)], ["0 B", "1023 B", "2 KB", "5.0 MB", "150 MB", "3.00 GB"])
  assert.equal(formatRate(2.5 * 1024 * 1024), "2.5 MB/s")
})
