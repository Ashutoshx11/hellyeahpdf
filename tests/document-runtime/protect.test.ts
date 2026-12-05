import assert from "node:assert/strict"
import { test } from "node:test"
import { PDFDocument } from "pdf-lib"

import { DocumentJobError, validatePdfJobRequest } from "../../lib/document-runtime/contracts.ts"
import { declaresEncryption } from "../../lib/document-runtime/engines/pdf-lib-adapter.ts"
import { protectPdf, unlockPdf, type ProtectOptions } from "../../lib/document-runtime/engines/qpdf-security.ts"
import { pageOperators, pdfFixture } from "./fixtures.ts"
import { lockedPdf, nodeQpdf } from "./qpdf-node.ts"

const open: ProtectOptions = { password: "open me", ownerPassword: "", allowPrinting: true, allowCopying: true, allowEditing: true }

/** qpdf's own report of the encryption settings, read from its stdout. */
async function showEncryption(file: Blob, password: string) {
  const qpdf = await nodeQpdf()
  qpdf.FS.writeFile("/e.pdf", new Uint8Array(await file.arrayBuffer()))
  const lines: string[] = []
  const write = process.stdout.write.bind(process.stdout)
  process.stdout.write = ((chunk: string | Uint8Array) => { lines.push(String(chunk).trim()); return true }) as typeof process.stdout.write
  try { qpdf.callMain(["--show-encryption", `--password=${password}`, "/e.pdf"]) } catch { /* exit status */ } finally { process.stdout.write = write }
  return lines.filter(Boolean)
}

test("protected PDFs need the password, open with it, and use AES-256", async () => {
  const file = await pdfFixture("report.pdf", ["PAGE-ONE", "PAGE-TWO"])
  const protectedPdf = await protectPdf({ id: "A", file }, open, nodeQpdf)
  assert.equal(protectedPdf.fileName, "report-protected.pdf")
  assert.equal(protectedPdf.pageCount, 2)
  const bytes = new Uint8Array(await protectedPdf.blob.arrayBuffer())
  assert.ok(declaresEncryption(bytes))
  await assert.rejects(PDFDocument.load(bytes))

  const report = await showEncryption(protectedPdf.blob, "open me")
  assert.ok(report.includes("R = 6") && report.includes("file encryption method: AESv3"), report.join("\n"))

  const protectedFile = new File([bytes], "report-protected.pdf")
  await assert.rejects(unlockPdf({ id: "B", file: protectedFile }, "wrong", nodeQpdf), (error: unknown) => error instanceof DocumentJobError && error.code === "PASSWORD_PROTECTED")
  const reopened = await unlockPdf({ id: "B", file: protectedFile }, "open me", nodeQpdf)
  const document = await PDFDocument.load(await reopened.blob.arrayBuffer())
  assert.ok(pageOperators(document.getPage(1)).includes(Buffer.from("PAGE-TWO").toString("hex").toUpperCase()))
})

test("limits are written with a separate owner password", async () => {
  const file = await pdfFixture("contract.pdf", ["A"])
  const limited = await protectPdf({ id: "A", file }, { ...open, ownerPassword: "boss", allowPrinting: false, allowCopying: false, allowEditing: true }, nodeQpdf)
  const report = await showEncryption(limited.blob, "open me")
  for (const line of ["print high resolution: not allowed", "extract for any purpose: not allowed", "modify anything: allowed"]) assert.ok(report.includes(line), `${line}\n${report.join("\n")}`)

  const unrestricted = await showEncryption((await protectPdf({ id: "A", file }, open, nodeQpdf)).blob, "open me")
  assert.ok(unrestricted.includes("print high resolution: allowed") && unrestricted.includes("extract for any purpose: allowed"))
})

test("already-locked files and bad options are refused clearly", async () => {
  const locked = await lockedPdf("locked.pdf", "x")
  await assert.rejects(protectPdf({ id: "A", file: locked }, open, nodeQpdf), /already locked\. Unlock it first/)
  await assert.rejects(protectPdf({ id: "A", file: await pdfFixture("a.pdf", ["A"]) }, open, () => Promise.reject(new Error("404"))),
    (error: unknown) => error instanceof DocumentJobError && error.code === "WORKER_UNAVAILABLE")

  const file = await pdfFixture("a.pdf", ["A"])
  const request = (options: Partial<ProtectOptions>) => ({ version: 1, jobId: "J", sessionId: "S", revision: 0, operation: "pdf.protect", sources: [{ id: "A", file }], ...open, ...options })
  assert.throws(() => validatePdfJobRequest(request({ password: "" })), /Enter a password/)
  assert.throws(() => validatePdfJobRequest(request({ allowPrinting: false })), /separate owner password/)
  assert.throws(() => validatePdfJobRequest(request({ allowCopying: false, ownerPassword: "open me" })), /different from the open password/)
  assert.doesNotThrow(() => validatePdfJobRequest(request({ allowEditing: false, ownerPassword: "owner" })))
})

test("any password works, including ones that start with a dash or use other scripts, and other readers open the file with it", async () => {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs")
  const file = await pdfFixture("notes.pdf", ["NOTE-ONE", "NOTE-TWO"])
  for (const password of ["-x", "--help", "with space", "पासवर्ड", "Пароль€", "a\"b'c\\d"]) {
    const result = await protectPdf({ id: "A", file }, { ...open, password, ownerPassword: password === "-x" ? "--owner" : "" }, nodeQpdf)
    const bytes = new Uint8Array(await result.blob.arrayBuffer())
    // pdf.js (Firefox's reader and this app's preview) needs the password and opens with it.
    const locked = getDocument({ data: bytes.slice() })
    await assert.rejects(locked.promise, /password/i, `${password}: opened without the password`)
    await locked.destroy()
    const opened = getDocument({ data: bytes.slice(), password })
    assert.equal((await opened.promise).numPages, 2, password)
    await opened.destroy()
    const unlocked = await unlockPdf({ id: "B", file: new File([bytes], "notes-protected.pdf") }, password, nodeQpdf)
    assert.equal(unlocked.pageCount, 2, password)
  }
})

test("permissions read the same in pdf.js as they were set", async () => {
  const { getDocument, PermissionFlag } = await import("pdfjs-dist/legacy/build/pdf.mjs")
  const file = await pdfFixture("contract.pdf", ["A"])
  const cases: Array<[Partial<ProtectOptions>, number[], number[]]> = [
    [{ allowPrinting: false }, [PermissionFlag.COPY, PermissionFlag.MODIFY_CONTENTS], [PermissionFlag.PRINT, PermissionFlag.PRINT_HIGH_QUALITY]],
    [{ allowCopying: false }, [PermissionFlag.PRINT, PermissionFlag.MODIFY_CONTENTS], [PermissionFlag.COPY]],
    [{ allowEditing: false }, [PermissionFlag.PRINT, PermissionFlag.COPY], [PermissionFlag.MODIFY_CONTENTS, PermissionFlag.MODIFY_ANNOTATIONS, PermissionFlag.FILL_INTERACTIVE_FORMS, PermissionFlag.ASSEMBLE]],
  ]
  for (const [limits, allowed, denied] of cases) {
    const result = await protectPdf({ id: "A", file }, { ...open, ownerPassword: "owner", ...limits }, nodeQpdf)
    const loading = getDocument({ data: new Uint8Array(await result.blob.arrayBuffer()), password: "open me" })
    const permissions = new Set(await (await loading.promise).getPermissions())
    await loading.destroy()
    for (const flag of allowed) assert.ok(permissions.has(flag), `${JSON.stringify(limits)} should allow ${flag}`)
    for (const flag of denied) assert.ok(!permissions.has(flag), `${JSON.stringify(limits)} should deny ${flag}`)
  }
})
