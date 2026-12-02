import assert from "node:assert/strict"
import { test } from "node:test"

import { DocumentJobError, type PdfJobRequest, type PdfJobResult } from "../../lib/document-runtime/contracts.ts"
import { PdfWorkerClient } from "../../lib/document-runtime/jobs/worker-client.ts"

class FakeWorker extends EventTarget {
  terminated = 0
  requests: PdfJobRequest[] = []
  postMessage(request: PdfJobRequest) { this.requests.push(request) }
  terminate() { this.terminated += 1 }
  emit(data: unknown) { this.dispatchEvent(new MessageEvent("message", { data })) }
}

function setup(timeoutMs = 1000) {
  const workers: FakeWorker[] = []
  const client = new PdfWorkerClient({ timeoutMs, factory: () => {
    const worker = new FakeWorker()
    workers.push(worker)
    return worker as unknown as Worker
  } })
  return { client, workers }
}

function request(jobId = "job-1"): PdfJobRequest {
  return { version: 1, jobId, sessionId: "session-1", revision: 1, operation: "pdf.inspect", sources: [{ id: "A", file: new File(["pdf"], "a.pdf") }] }
}

function complete(job: PdfJobRequest): PdfJobResult {
  return { ...job, kind: "complete", operation: "pdf.inspect", inspections: [{ id: "A", status: "ready", pageCount: 1, signatures: 0 }] }
}

const hasCode = (code: string) => (error: unknown) => error instanceof DocumentJobError && error.code === code

test("capture request identity and source order independently of the caller", async () => {
  const { client, workers } = setup()
  const job = request()
  const pending = client.run(job)
  job.jobId = "changed-after-dispatch"
  job.sources[0].id = "changed-source"
  const captured = workers[0].requests[0]
  assert.equal(captured.jobId, "job-1")
  assert.equal(captured.sources[0].id, "A")
  workers[0].emit(complete(captured))
  assert.equal((await pending).jobId, "job-1")
})

test("a throwing progress consumer fails safely rather than leaving a job pending", async () => {
  const { client, workers } = setup()
  const job = request()
  const pending = client.run(job, () => { throw new Error("consumer failed") })
  workers[0].emit({ ...job, kind: "progress", stage: "reading", completed: 1, total: 1 })
  await assert.rejects(pending, hasCode("WORKER_FAILED"))
  assert.equal(workers[0].terminated, 1)
})

test("matching completion settles once and terminates its worker", async () => {
  const { client, workers } = setup()
  const job = request()
  const result = client.run(job)
  workers[0].emit(complete(job))
  workers[0].emit({ ...job, kind: "error", error: { code: "WORKER_FAILED", message: "late" } })
  assert.deepEqual(await result, complete(job))
  assert.equal(workers[0].terminated, 1)
})

test("ignore wrong job, revision and session progress/completions", async () => {
  const { client, workers } = setup()
  let progressEvents = 0
  const job = request()
  const result = client.run(job, () => { progressEvents += 1 })
  workers[0].emit(complete({ ...job, jobId: "old" }))
  workers[0].emit(complete({ ...job, revision: 0 }))
  workers[0].emit(complete({ ...job, sessionId: "other" }))
  workers[0].emit({ ...job, revision: 0, kind: "progress", stage: "reading", completed: 1, total: 1 })
  assert.equal(workers[0].terminated, 0)
  workers[0].emit({ ...job, kind: "progress", stage: "reading", completed: 1, total: 1 })
  workers[0].emit(complete(job))
  await result
  assert.equal(progressEvents, 1)
})

test("hard cancellation rejects once, ignores the old worker and permits retry", async () => {
  const { client, workers } = setup()
  const cancelled = client.run(request())
  client.cancel()
  client.cancel()
  await assert.rejects(cancelled, hasCode("CANCELLED"))
  assert.equal(workers[0].terminated, 1)
  const next = request("job-2")
  const retried = client.run(next)
  workers[0].emit(complete(request()))
  assert.equal(workers[1].terminated, 0)
  workers[1].emit(complete(next))
  assert.equal((await retried).jobId, "job-2")
})

test("worker crash and message decoding failure reject and allow fresh work", async () => {
  const { client, workers } = setup()
  for (const [index, event] of ["error", "messageerror"].entries()) {
    const pending = client.run(request(`job-${index}`))
    workers[index].dispatchEvent(new Event(event))
    await assert.rejects(pending, hasCode("WORKER_FAILED"))
    assert.equal(workers[index].terminated, 1)
  }
})

test("timeout settles the promise and terminates the worker", async () => {
  const { client, workers } = setup(5)
  await assert.rejects(client.run(request()), hasCode("TIMEOUT"))
  assert.equal(workers[0].terminated, 1)
})

test("a second concurrent job is refused without disrupting the active job", async () => {
  const { client, workers } = setup()
  const active = client.run(request())
  await assert.rejects(client.run(request("second")), hasCode("BUSY"))
  workers[0].emit(complete(request()))
  await active
  assert.equal(workers.length, 1)
})

test("unexpected messages and mismatched source results fail safely", async () => {
  const { client, workers } = setup()
  const malformed = client.run(request())
  workers[0].emit({ kind: "bad-data" })
  await assert.rejects(malformed, hasCode("WORKER_FAILED"))
  const mismatch = client.run(request())
  workers[1].emit({ ...complete(request()), inspections: [{ id: "another-source", status: "ready", pageCount: 1, signatures: 0 }] })
  await assert.rejects(mismatch, hasCode("INVALID_OUTPUT"))
})

test("factory failure, postMessage failure and dispose never leave a job busy", async () => {
  const unavailable = new PdfWorkerClient({ factory: () => { throw new Error("cannot launch") } })
  await assert.rejects(unavailable.run(request()), hasCode("WORKER_UNAVAILABLE"))
  const badPort = new FakeWorker()
  badPort.postMessage = () => { throw new Error("clone error") }
  const cloneFailure = new PdfWorkerClient({ factory: () => badPort as unknown as Worker })
  await assert.rejects(cloneFailure.run(request()), hasCode("WORKER_FAILED"))
  assert.equal(badPort.terminated, 1)
  const { client, workers } = setup()
  const pending = client.run(request())
  client.dispose()
  await assert.rejects(pending, hasCode("CANCELLED"))
  assert.equal(workers[0].terminated, 1)
})

test("a rotate request reaches the worker with its angle and resolves with the artifact", async () => {
  const { client, workers } = setup()
  const job: PdfJobRequest = { ...request(), operation: "pdf.rotate", rotation: 270 }
  const pending = client.run(job)
  assert.equal((workers[0].requests[0] as PdfJobRequest & { rotation: number }).rotation, 270)
  const artifact = { blob: new Blob(["pdf"], { type: "application/pdf" }), fileName: "a-rotated.pdf", pageCount: 1, sourceIds: ["A"] }
  workers[0].emit({ ...job, kind: "complete", operation: "pdf.rotate", artifact })
  const result = await pending
  assert.equal(result.operation === "pdf.rotate" && result.artifact.fileName, "a-rotated.pdf")
})
