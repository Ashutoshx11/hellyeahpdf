import assert from "node:assert/strict"
import { createRequire } from "node:module"
import { readFile } from "node:fs/promises"
import { test } from "node:test"
import { PDFDocument } from "pdf-lib"

import { DocumentJobError, isPdfJobEvent, validatePdfJobRequest } from "../../lib/document-runtime/contracts.ts"
import { QPDF_WASM_VERSION, unlockPdf, type QpdfFactory, type QpdfInstance } from "../../lib/document-runtime/engines/qpdf-unlock.ts"
import { executePdfJob } from "../../lib/document-runtime/operations/execute-pdf-job.ts"
import { pageOperators, pdfFixture } from "./fixtures.ts"

const require = createRequire(import.meta.url)
const wasm = require.resolve("@neslinesli93/qpdf-wasm/dist/qpdf.wasm")
const nodeQpdf: QpdfFactory = () => require("@neslinesli93/qpdf-wasm")({ locateFile: () => wasm, noInitialRun: true }) as Promise<QpdfInstance>

/** Encrypts a fixture with qpdf itself, so every case is a real encrypted PDF. */
async function locked(name: string, userPassword: string, args: string[] = ["256"]) {
  const qpdf = await nodeQpdf()
  const plain = await pdfFixture("plain.pdf", ["SECRET-1", "SECRET-2"])
  qpdf.FS.writeFile("/plain.pdf", new Uint8Array(await plain.arrayBuffer()))
  const weak = args[0] !== "256" ? ["--allow-weak-crypto"] : []
  try { qpdf.callMain([...weak, "--encrypt", userPassword, "owner-pass", ...args, "--", "/plain.pdf", "/locked.pdf"]) } catch { /* exit status */ }
  return new File([new Uint8Array(qpdf.FS.readFile("/locked.pdf"))], name, { type: "application/pdf" })
}

const hex = (text: string) => Buffer.from(text).toString("hex").toUpperCase()

test("the pinned asset version matches the installed qpdf-wasm", async () => {
  const installed = JSON.parse(await readFile(require.resolve("@neslinesli93/qpdf-wasm/package.json"), "utf8")).version
  assert.equal(QPDF_WASM_VERSION, installed)
})

test("AES-256, AES-128 and RC4 PDFs unlock with the right password and keep their content", async () => {
  for (const args of [["256"], ["128", "--use-aes=y"], ["128", "--use-aes=n"]]) {
    const file = await locked("statement.pdf", "s3cret pass!", args)
    // pdf-lib can't read it, and may not even say why; that's what unlocking fixes.
    await assert.rejects(PDFDocument.load(new Uint8Array(await file.arrayBuffer())))
    const result = await unlockPdf({ id: "A", file }, "s3cret pass!", nodeQpdf)
    assert.equal(result.wasLocked, true)
    assert.equal(result.fileName, "statement-unlocked.pdf")
    assert.equal(result.pageCount, 2)
    const document = await PDFDocument.load(await result.blob.arrayBuffer())
    assert.ok(pageOperators(document.getPage(1)).includes(hex("SECRET-2")), `content readable after ${args.join(" ")}`)
  }
})

test("restriction-only PDFs open without asking for a password", async () => {
  const file = await locked("bank.pdf", "")
  const result = await unlockPdf({ id: "A", file }, "", nodeQpdf)
  assert.deepEqual([result.wasLocked, result.pageCount], [true, 2])
})

test("a wrong or missing password is reported as such, naming the file", async () => {
  const file = await locked("payslip.pdf", "right")
  await assert.rejects(unlockPdf({ id: "A", file }, "wrong", nodeQpdf),
    (error: unknown) => error instanceof DocumentJobError && error.code === "PASSWORD_PROTECTED" && /didn’t open “payslip.pdf”/.test(error.message))
  await assert.rejects(unlockPdf({ id: "A", file }, "", nodeQpdf),
    (error: unknown) => error instanceof DocumentJobError && error.code === "PASSWORD_PROTECTED" && /“payslip.pdf” needs a password/.test(error.message))
})

test("unlocked or broken files never load the engine", async () => {
  const loads: string[] = []
  const counting: QpdfFactory = () => { loads.push("load"); return nodeQpdf() }
  const plain = await pdfFixture("plain.pdf", ["A"])
  const result = await unlockPdf({ id: "A", file: plain }, "", counting)
  assert.equal(result.wasLocked, false)
  assert.deepEqual(new Uint8Array(await result.blob.arrayBuffer()), new Uint8Array(await plain.arrayBuffer()))
  await assert.rejects(unlockPdf({ id: "B", file: new File(["junk"], "junk.pdf") }, "", counting), (error: unknown) => error instanceof DocumentJobError && error.code === "INVALID_PDF")
  assert.deepEqual(loads, [])
})

test("an engine that fails to load is reported, not crashed on", async () => {
  const file = await locked("a.pdf", "")
  await assert.rejects(unlockPdf({ id: "A", file }, "", () => Promise.reject(new Error("404"))),
    (error: unknown) => error instanceof DocumentJobError && error.code === "WORKER_UNAVAILABLE")
})

test("unlock requests are validated and results satisfy the worker contract", async () => {
  const file = await pdfFixture("plain.pdf", ["A"])
  const request = (extra: Record<string, unknown>) => ({ version: 1, jobId: "J", sessionId: "S", revision: 0, operation: "pdf.unlock", sources: [{ id: "A", file }], ...extra })
  assert.throws(() => validatePdfJobRequest(request({})), /password/)
  assert.throws(() => validatePdfJobRequest(request({ password: "x".repeat(1025) })), /password/)
  assert.throws(() => validatePdfJobRequest({ ...request({ password: "" }), sources: [{ id: "A", file }, { id: "B", file }] }), /one PDF/)
  const result = await executePdfJob(request({ password: "" }), () => {})
  assert.ok(isPdfJobEvent(result) && result.operation === "pdf.unlock" && result.artifact.wasLocked === false)
})

test("other tools explain how to unlock instead of saying passwords are unsupported", async () => {
  const file = await locked("locked.pdf", "pw")
  await assert.rejects(executePdfJob({ version: 1, jobId: "J", sessionId: "S", revision: 0, operation: "pdf.rotate", rotation: 90, sources: [{ id: "A", file }] }, () => {}),
    (error: unknown) => error instanceof DocumentJobError && error.code === "PASSWORD_PROTECTED" && /Unlock it first/.test(error.message))
})
