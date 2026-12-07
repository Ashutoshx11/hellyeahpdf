import assert from "node:assert/strict"
import { test } from "node:test"

import {
  addPoint, arrowPath, boardToFile, bounds, constrain, hits, LIMITS, merge, penPath, put, readBoardFile, readElement, readElements, rescale,
  tombstone, topHit, translate, visible, within, wrapNote, type Board, type Element,
} from "../../../features/whiteboard/model/board.ts"
import { emptyHistory, record, redo, stepFor, undo } from "../../../features/whiteboard/model/history.ts"
import { boardSvg } from "../../../features/whiteboard/model/render.ts"
import { batches, createRoomCode, parseRoomCode, personFor, readCursor, readOps, roomIdFor, roomLink } from "../../../features/whiteboard/model/session.ts"

const rect = (id: string, extra: Partial<Element> = {}): Element => ({ id, v: 1, by: "a", z: 1, color: "ink", type: "rect", width: 2, fill: "none", x: 0, y: 0, w: 100, h: 50, ...extra } as Element)
const pen = (id: string, points: number[], extra: Partial<Element> = {}): Element => ({ id, v: 1, by: "a", z: 1, color: "blue", type: "pen", width: 4, points, ...extra } as Element)
const text = (id: string, value: string, extra: Partial<Element> = {}): Element => ({ id, v: 1, by: "a", z: 1, color: "ink", type: "text", size: 24, x: 10, y: 10, text: value, ...extra } as Element)
const boardOf = (...elements: Element[]): Board => Object.fromEntries(elements.map((element) => [element.id, element]))

test("elements from other people and files are checked before they're trusted", () => {
  assert.deepEqual(readElement(rect("r1")), rect("r1"))
  assert.deepEqual(readElement(pen("p1", [0, 0, 5, 5])), pen("p1", [0, 0, 5, 5]))
  const bad: unknown[] = [
    null, [], "rect", { ...rect("r") , type: "script" }, { ...rect("r"), id: "<img onerror>" }, { ...rect("r"), id: "" }, { ...rect("r"), v: -1 }, { ...rect("r"), v: 1.5 },
    { ...rect("r"), color: "#f00" }, { ...rect("r"), width: 3 }, { ...rect("r"), fill: "url(evil)" }, { ...rect("r"), x: Infinity }, { ...rect("r"), x: NaN },
    { ...rect("r"), x: LIMITS.coordinate + 1 }, { ...rect("r"), w: -5 }, { ...rect("r"), x: "10" }, pen("p", [0, 0, 1]), pen("p", []),
    pen("p", Array.from({ length: LIMITS.penNumbers + 2 }, () => 0)), pen("p", [0, 0, "1", 1] as never), text("t", "x".repeat(LIMITS.text + 1)),
    { ...text("t", "hi"), size: 999 }, { ...text("t", "hi"), text: 42 }, { ...rect("r"), by: "a b" },
  ]
  for (const value of bad) assert.equal(readElement(value), null, JSON.stringify(value)?.slice(0, 80))
})

test("text loses control characters but keeps line breaks", () => {
  const element = readElement(text("t", "one\r\ntwo\u0000\u0007\tthree")) as Element & { type: "text" }
  assert.equal(element.text, "one\ntwo\tthree")
})

test("a list of elements is refused when it's too long, and bad items are dropped", () => {
  assert.equal(readElements("nope"), null)
  assert.equal(readElements([rect("a"), rect("b")], 1), null)
  assert.deepEqual(readElements([rect("a"), { junk: true }, rect("b")])?.map((element) => element.id), ["a", "b"])
})

test("two people's changes settle the same way on both sides: newer wins, ties go to the larger writer", () => {
  const mine = rect("r", { v: 3, by: "aaa", x: 1 })
  const older = rect("r", { v: 2, by: "zzz", x: 2 })
  const tieBigger = rect("r", { v: 3, by: "bbb", x: 3 })
  const start = boardOf(mine)
  assert.equal(merge(start, [older]).changed.length, 0, "an older version is ignored")
  assert.equal(merge(start, [tieBigger]).board.r, tieBigger, "a tie goes to the larger writer")
  assert.equal(merge(boardOf(tieBigger), [mine]).changed.length, 0, "and the same on the other side")
  // Applying the same updates in either order ends in the same board.
  const updates = [rect("r", { v: 4, by: "a", x: 9 }), rect("r", { v: 4, by: "b", x: 8 }), rect("s", { v: 1, by: "a" })]
  assert.deepEqual(merge({}, updates).board, merge({}, [...updates].reverse()).board)
})

test("a deleted element stays deleted when an older copy arrives late", () => {
  const alive = rect("r", { v: 2 })
  const gone = tombstone(alive, "me")
  assert.equal(gone.deleted, true)
  assert.equal(gone.v, 3)
  const board = boardOf(gone)
  assert.equal(merge(board, [alive]).changed.length, 0)
  assert.deepEqual(visible(board), [])
})

test("a full board takes no new elements from others", () => {
  const full: Record<string, Element> = {}
  for (let index = 0; index < LIMITS.elements; index++) full[`e${index}`] = rect(`e${index}`)
  assert.equal(merge(full, [rect("new")]).changed.length, 0)
  assert.equal(merge(full, [rect("e1", { v: 9 })]).changed.length, 1, "changes to what's there still apply")
})

test("a flood of long pen strokes from someone else stops at the board's budget", () => {
  const long = Array.from({ length: LIMITS.penNumbers }, (_, index) => index % 500)
  const flood = Array.from({ length: LIMITS.boardPenNumbers / LIMITS.penNumbers + 5 }, (_, index) => pen(`p${index}`, long))
  const { board } = merge({}, flood)
  assert.equal(Object.keys(board).length, LIMITS.boardPenNumbers / LIMITS.penNumbers)
})

test("visible elements come bottom to top, ties in id order", () => {
  const board = boardOf(rect("b", { z: 2 }), rect("a", { z: 2 }), rect("c", { z: 1 }), tombstone(rect("d", { z: 5 }), "x"))
  assert.deepEqual(visible(board).map((element) => element.id), ["c", "a", "b"])
})

test("picking: outlines, filled shapes, strokes and the top element", () => {
  const outline = rect("o")
  assert.ok(hits(outline, { x: 0, y: 25 }, 2), "on the edge")
  assert.ok(!hits(outline, { x: 50, y: 25 }, 2), "an empty middle isn't the shape")
  assert.ok(hits(rect("f", { fill: "solid" } as Partial<Element>), { x: 50, y: 25 }, 2), "a filled middle is")
  const stroke = pen("p", [0, 0, 100, 0])
  assert.ok(hits(stroke, { x: 50, y: 3 }, 2))
  assert.ok(!hits(stroke, { x: 50, y: 10 }, 2))
  const ellipse = { ...rect("e"), type: "ellipse" } as Element
  assert.ok(hits(ellipse, { x: 100, y: 25 }, 2), "on the ellipse's edge")
  assert.ok(!hits(ellipse, { x: 50, y: 25 }, 2))
  const board = boardOf(rect("low", { z: 1, fill: "solid" } as Partial<Element>), rect("high", { z: 2, fill: "solid" } as Partial<Element>))
  assert.equal(topHit(board, { x: 10, y: 10 }, 1)?.id, "high")
  assert.equal(topHit(board, { x: 500, y: 500 }, 1), undefined)
})

test("a drag-to-select box picks only what's entirely inside it", () => {
  const board = boardOf(rect("in", { x: 10, y: 10, w: 20, h: 20 }), rect("half", { x: 90, y: 10, w: 40, h: 20 }))
  assert.deepEqual(within(board, { x: 0, y: 0, w: 100, h: 100 }).map((element) => element.id), ["in"])
})

test("moving and resizing keep each kind of element in shape", () => {
  assert.deepEqual((translate(pen("p", [0, 0, 10, 10]), 5, -5) as Element & { type: "pen" }).points, [5, -5, 15, 5])
  const box = rect("r", { x: 0, y: 0, w: 100, h: 50 })
  assert.deepEqual(bounds(rescale(box, { x: 0, y: 0, w: 100, h: 50 }, { x: 10, y: 10, w: 200, h: 100 })), { x: 10, y: 10, w: 200, h: 100 })
  const word = text("t", "hello", { x: 0, y: 0 })
  const moved = rescale(word, { x: 0, y: 0, w: 100, h: 100 }, { x: 50, y: 50, w: 200, h: 200 }) as Element & { type: "text" }
  assert.deepEqual([moved.x, moved.y, moved.size], [50, 50, 24], "text moves with its corner and keeps its size")
})

test("Shift makes squares and 45° lines", () => {
  assert.deepEqual(constrain({ x: 0, y: 0 }, { x: 30, y: -10 }, "rect"), { x: 30, y: -30 })
  const end = constrain({ x: 0, y: 0 }, { x: 100, y: 10 }, "line")
  assert.ok(Math.abs(end.y) < 1e-9 && Math.abs(end.x - Math.hypot(100, 10)) < 1e-9)
})

test("pen strokes skip points too close together, and paths are drawn from them", () => {
  let points: number[] = []
  points = addPoint(points, { x: 0, y: 0 }, 2)
  points = addPoint(points, { x: 1, y: 0 }, 2)
  points = addPoint(points, { x: 5, y: 0 }, 2)
  assert.deepEqual(points, [0, 0, 5, 0])
  assert.match(penPath([0, 0]), /^M0 0l/)
  assert.equal(penPath([0, 0, 10, 0]), "M0 0L10 0")
  assert.match(penPath([0, 0, 10, 0, 20, 5, 30, 5]), /^M0 0Q10 0 15 2.5Q20 5 25 5L30 5$/)
  assert.match(arrowPath({ x1: 0, y1: 0, x2: 100, y2: 0, width: 2 }), /^M0 0L100 0M[\d.]+ -?[\d.]+L100 0L[\d.]+ -?[\d.]+$/)
})

test("sticky-note text wraps at spaces and breaks very long words", () => {
  const lines = wrapNote({ w: 200, size: 16, text: "the quick brown fox jumps over the lazy dog\nsupercalifragilisticexpialidocious!" })
  for (const line of lines) assert.ok(line.length <= 19, line)
  assert.ok(lines.join(" ").includes("lazy dog"))
  assert.ok(lines.length >= 5)
})

test("a board file round-trips, leaves out deleted elements, and refuses what isn't one", () => {
  const board = boardOf(rect("a"), tombstone(rect("gone"), "x"), text("t", "hi"))
  const opened = readBoardFile(JSON.parse(boardToFile(board)))
  assert.deepEqual(Object.keys(opened).sort(), ["a", "t"])
  assert.throws(() => readBoardFile({ type: "something-else", version: 1, elements: [] }), /isn’t a whiteboard file/)
  assert.throws(() => readBoardFile({ type: "hellyeah-whiteboard", version: 1, elements: "nope" }), /damaged/)
})

test("undo and redo take back only this person's own change, as new versions", () => {
  const before = boardOf(rect("a", { v: 1 }))
  const moved = rect("a", { v: 2, by: "me", x: 50 })
  const added = rect("b", { v: 1, by: "me" })
  let board = put(before, [moved, added])
  let history = record(emptyHistory, stepFor(before, [moved, added]))
  // Someone else changes another element meanwhile; undo must not touch it.
  board = put(board, [rect("c", { v: 1, by: "them" })])
  const undone = undo(history, board, "me")!
  board = put(board, undone.changes)
  history = undone.history
  assert.equal((board.a as Element & { x: number }).x, 0)
  assert.ok(board.a.v > moved.v, "the undo is a newer version, so others take it too")
  assert.equal(board.b.deleted, true)
  assert.ok(board.c && !board.c.deleted)
  const redone = redo(history, board, "me")!
  board = put(board, redone.changes)
  assert.equal((board.a as Element & { x: number }).x, 50)
  assert.ok(!board.b.deleted)
  assert.equal(undo(emptyHistory, board, "me"), null)
})

test("the SVG export draws each element and escapes text", () => {
  const result = boardSvg([rect("a"), text("t", `<script>alert("x")</script> & co`), pen("p", [0, 0, 10, 10])], "light")!
  assert.ok(result.svg.startsWith("<svg xmlns=\"http://www.w3.org/2000/svg\""))
  assert.ok(!result.svg.includes("<script>"))
  assert.ok(result.svg.includes("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; co"))
  assert.ok(result.svg.includes("<rect") && result.svg.includes("<path") && result.svg.includes("<tspan"))
  assert.equal(boardSvg([], "dark"), null)
})

test("room codes, links and the room name relays see", async () => {
  const code = createRoomCode()
  assert.match(code, /^[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){3}$/)
  assert.equal(parseRoomCode(code.toLowerCase().replaceAll("-", " ")), code)
  assert.equal(parseRoomCode(roomLink("https://example.com", code)), code)
  assert.equal(parseRoomCode("nope"), null)
  const room = await roomIdFor(code)
  assert.match(room, /^[0-9a-f]{32}$/)
  assert.ok(!room.includes(code.replaceAll("-", "").toLowerCase()))
})

test("live messages are checked, and big boards go out in pieces", () => {
  assert.deepEqual(readOps({ elements: [rect("a")] }), { elements: [rect("a")] })
  assert.equal(readOps({ elements: Array.from({ length: 401 }, (_, index) => rect(`e${index}`)) }), null)
  assert.equal(readOps("x"), null)
  assert.deepEqual(readCursor({ x: 1, y: 2 }), { x: 1, y: 2 })
  assert.equal(readCursor(null), null)
  assert.equal(readCursor({ x: "1", y: 2 }), undefined)
  assert.equal(readCursor({ x: 1e9, y: 2 }), undefined)
  assert.deepEqual(batches(Array.from({ length: 900 }, (_, index) => rect(`e${index}`))).map((batch) => batch.length), [400, 400, 100])
  assert.deepEqual(personFor("peer-1"), personFor("peer-1"), "the same name and colour on every screen")
})
