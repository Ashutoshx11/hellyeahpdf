import assert from "node:assert/strict"
import { test } from "node:test"

import { canvasSize, clampPage, MAX_PREVIEW_PIXELS, thumbnailWindow } from "../../lib/document-runtime/preview/preview-math.ts"
import { PreviewTaskQueue, withPreviewAbort } from "../../lib/document-runtime/preview/task-queue.ts"

test("page navigation clamps empty, invalid and out-of-range requests", () => {
  for (const value of [-10, 0, NaN, Infinity]) assert.equal(clampPage(value, 3000), 1)
  assert.equal(clampPage(9000, 3000), 3000)
  assert.equal(clampPage(2.9, 3000), 2)
  assert.equal(clampPage(1, 0), 1)
})

test("a 3000-page document only mounts the visible thumbnail window and buffer", () => {
  assert.deepEqual(thumbnailWindow(0, 0, 550), [])
  assert.deepEqual(thumbnailWindow(3, 0, 550), [1, 2, 3])
  assert.ok(thumbnailWindow(3000, 0, 550).length <= 9)
  const middle = thumbnailWindow(3000, 180000, 550)
  assert.ok(middle.length <= 10)
  assert.ok(middle.includes(1501))
  assert.equal(thumbnailWindow(3000, 359450, 550).at(-1), 3000)
})

test("preview canvas allocations stay bounded at high zoom and display density", () => {
  for (const [width, height, density] of [[595, 842, 2], [1800, 2500, 4], [300, 90000, 3], [12000, 12000, 2]]) {
    const size = canvasSize(width, height, density)
    assert.ok(size.width * size.height <= MAX_PREVIEW_PIXELS)
    assert.ok(size.width <= 16000 && size.height <= 16000)
    assert.ok(size.ratio > 0)
  }
  assert.deepEqual(canvasSize(60, 80, 1), { width: 60, height: 80, ratio: 1 })
  for (const value of [0, -1, NaN, Infinity]) assert.throws(() => canvasSize(value, 100, 1), /dimensions/)
})

test("render queue prioritizes the selected page and never starts an aborted thumbnail", async () => {
  const queue = new PreviewTaskQueue(1)
  const signal = new AbortController().signal
  const calls: string[] = []
  let release!: () => void
  const first = queue.run(() => new Promise<void>((resolve) => { release = resolve; calls.push("active") }), signal)
  await Promise.resolve()
  const thumb = queue.run(async () => { calls.push("thumb") }, signal, 1)
  const controller = new AbortController()
  const cancelled = queue.run(async () => { calls.push("cancelled") }, controller.signal, 1)
  const rejection = assert.rejects(cancelled, { name: "AbortError" })
  const main = queue.run(async () => { calls.push("page") }, signal, 0)
  controller.abort()
  release()
  await Promise.all([first, thumb, main, rejection])
  assert.deepEqual(calls, ["active", "page", "thumb"])
})

test("failed renders release the queue; already aborted work never starts", async () => {
  const queue = new PreviewTaskQueue()
  const signal = new AbortController().signal
  await assert.rejects(queue.run(async () => { throw new Error("broken page") }, signal), /broken page/)
  assert.equal(await queue.run(async () => "next page", signal), "next page")
  await assert.rejects(queue.run(async () => assert.fail("must not start"), AbortSignal.abort()), { name: "AbortError" })
  for (const count of [0, -1, 0.5, NaN]) assert.throws(() => new PreviewTaskQueue(count), /positive integer/)
})

test("aborting a pending page request rejects promptly and absorbs late failure", async () => {
  const controller = new AbortController()
  let reject!: (reason: Error) => void
  const pending = new Promise<never>((_, fail) => { reject = fail })
  const work = withPreviewAbort(pending, controller.signal)
  controller.abort()
  await assert.rejects(work, { name: "AbortError" })
  reject(new Error("late worker failure"))
  await Promise.resolve()
  assert.equal(await withPreviewAbort(Promise.resolve(42), new AbortController().signal), 42)
})
