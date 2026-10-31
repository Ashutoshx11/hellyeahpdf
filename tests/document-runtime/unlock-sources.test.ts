import assert from "node:assert/strict"
import { test } from "node:test"

import type { PdfJobRequest } from "../../lib/document-runtime/contracts.ts"
import { unlockPdf } from "../../lib/document-runtime/engines/qpdf-security.ts"
import { inspectAndUnlock, unlockOne } from "../../lib/document-runtime/jobs/unlock-sources.ts"
import { executePdfJob } from "../../lib/document-runtime/operations/execute-pdf-job.ts"
import { pdfFixture } from "./fixtures.ts"
import { lockedPdf, nodeQpdf } from "./qpdf-node.ts"

// The real worker path, with qpdf loaded from node_modules instead of /public.
async function run(request: PdfJobRequest) {
  if (request.operation === "pdf.unlock") {
    const artifact = await unlockPdf(request.sources[0], request.password, nodeQpdf)
    return { jobId: request.jobId, sessionId: request.sessionId, revision: request.revision, kind: "complete" as const, operation: "pdf.unlock" as const, artifact }
  }
  return executePdfJob(request, () => {})
}

const locked = (name: string, password: string) => lockedPdf(name, password, ["256"], ["A", "B", "C"])

test("restriction-only files open without asking; locked ones ask until right", async () => {
  const prompts: Array<[string, boolean]> = []
  const answers = ["wrong", "open sesame"]
  const ask = async (name: string, retry: boolean) => { prompts.push([name, retry]); return answers.shift() ?? null }

  const silent = await unlockOne(run, { id: "A", file: await locked("bank.pdf", "") }, ask)
  assert.equal(silent?.askedForPassword, false)
  assert.deepEqual(prompts, [])

  const asked = await unlockOne(run, { id: "B", file: await locked("salary.pdf", "open sesame") }, ask)
  assert.equal(asked?.pageCount, 3)
  assert.equal(asked?.file.name, "salary.pdf", "the original name is kept for later output names")
  assert.deepEqual(prompts, [["salary.pdf", false], ["salary.pdf", true]])
})

test("inspection keeps order, unlocks what it can and reports skipped and broken files", async () => {
  const sources = [
    { id: "plain", file: await pdfFixture("plain.pdf", ["A"]) },
    { id: "locked", file: await locked("locked.pdf", "pw") },
    { id: "skip", file: await locked("skip.pdf", "other") },
    { id: "broken", file: new File(["junk"], "broken.pdf", { type: "application/pdf" }) },
  ]
  const outcome = await inspectAndUnlock(run, sources, async (name) => name === "locked.pdf" ? "pw" : null)
  assert.deepEqual(outcome.ready.map((item) => [item.id, item.pageCount]), [["plain", 1], ["locked", 3]])
  assert.deepEqual(outcome.unlocked, ["locked.pdf"])
  assert.deepEqual(outcome.skipped, ["skip.pdf"])
  assert.deepEqual(outcome.failed.map((item) => [item.source.id, item.error.code]), [["broken", "INVALID_PDF"]])

  // The unlocked copy now works in any other tool.
  const rotated = await executePdfJob({ version: 1, jobId: "J", sessionId: "S", revision: 0, operation: "pdf.rotate", rotation: 90, sources: [outcome.ready[1]] }, () => {})
  assert.ok(rotated.operation === "pdf.rotate" && rotated.artifact.pageCount === 3)
})
