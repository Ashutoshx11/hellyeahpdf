import assert from "node:assert/strict"
import { test } from "node:test"

import { conversionTimeoutMs, withWatchdog } from "../../lib/document-runtime/convert/office-to-pdf.ts"

test("a stuck conversion is restarted once and then succeeds", async () => {
  let attempts = 0
  let restarts = 0
  const result = await withWatchdog(
    () => { attempts += 1; return attempts === 1 ? new Promise<string>(() => {}) : Promise.resolve("pdf") },
    async () => { restarts += 1 },
    20,
  )
  assert.deepEqual([result, attempts, restarts], ["pdf", 2, 1])
})

test("a second hang gives up; real errors are not retried", async () => {
  let restarts = 0
  await assert.rejects(withWatchdog(() => new Promise(() => {}), async () => { restarts += 1 }, 10), /timed out/)
  assert.equal(restarts, 1)

  let attempts = 0
  await assert.rejects(withWatchdog(() => { attempts += 1; return Promise.reject(new Error("bad file")) }, async () => {}, 1_000), /bad file/)
  assert.equal(attempts, 1)
})

test("the deadline grows with file size and is capped", () => {
  assert.equal(conversionTimeoutMs(100_000), 75_000)
  assert.equal(conversionTimeoutMs(5 * 1_048_576), 135_000)
  assert.equal(conversionTimeoutMs(500 * 1_048_576), 600_000)
})

test("a crash restarts straight away instead of waiting for the deadline", async () => {
  const { ConversionTimeout } = await import("../../lib/document-runtime/convert/office-to-pdf.ts")
  let attempts = 0
  let restarts = 0
  const started = Date.now()
  const result = await withWatchdog(
    () => { attempts += 1; return attempts === 1 ? Promise.reject(new ConversionTimeout("LibreOffice crashed")) : Promise.resolve("pdf") },
    async () => { restarts += 1 },
    60_000,
  )
  assert.deepEqual([result, attempts, restarts], ["pdf", 2, 1])
  assert.ok(Date.now() - started < 1_000)
})
