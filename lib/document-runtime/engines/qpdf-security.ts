import { EncryptedPDFError, PDFDocument } from "pdf-lib"

import { DocumentJobError, type PdfArtifact, type PdfSource } from "../contracts.ts"
import { declaresEncryption, noPauses, outputBaseName, readOptions } from "./pdf-lib-adapter.ts"

// Must match the pinned @neslinesli93/qpdf-wasm version that scripts/sync-qpdf-assets.mjs copies to /public.
export const QPDF_WASM_VERSION = "0.3.0"

export type QpdfInstance = {
  callMain: (args: string[]) => number
  FS: { writeFile: (path: string, data: Uint8Array) => void; readFile: (path: string) => Uint8Array; unlink: (path: string) => void }
}
export type QpdfFactory = () => Promise<QpdfInstance>

/** Loads qpdf inside the worker, only when a locked PDF needs it. */
export const browserQpdf: QpdfFactory = async () => {
  const { default: create } = await import("@neslinesli93/qpdf-wasm")
  return create({ locateFile: () => `/qpdf/${QPDF_WASM_VERSION}/qpdf.wasm` }) as unknown as Promise<QpdfInstance>
}

export type UnlockResult = PdfArtifact & { wasLocked: boolean }

/** Classifies with pdf-lib first: qpdf's exit codes can't tell a wrong password from a damaged file. */
async function lockState(bytes: Uint8Array, name: string) {
  try {
    const document = await PDFDocument.load(bytes, readOptions)
    return { locked: false as const, pageCount: document.getPageCount() }
  } catch (error) {
    if (error instanceof EncryptedPDFError || declaresEncryption(bytes)) return { locked: true as const }
    throw new DocumentJobError("INVALID_PDF", `“${name}” could not be opened as a PDF. Choose a valid copy.`)
  }
}

function run(qpdf: QpdfInstance, args: string[]) {
  try {
    return qpdf.callMain(args)
  } catch (error) {
    // Emscripten reports exit() as a thrown ExitStatus carrying the code.
    const status = (error as { status?: unknown })?.status
    return typeof status === "number" ? status : 2
  }
}

/**
 * Removes encryption with qpdf. An empty password opens PDFs that only restrict printing/editing.
 * The password is passed to qpdf once and never stored or returned.
 */
export async function unlockPdf(source: PdfSource, password: string, createQpdf: QpdfFactory = browserQpdf): Promise<UnlockResult> {
  const name = source.file.name
  const bytes = new Uint8Array(await source.file.arrayBuffer())
  const state = await lockState(bytes, name)
  const fileName = `${outputBaseName(name)}-unlocked.pdf`
  if (!state.locked) {
    return { blob: new Blob([bytes], { type: "application/pdf" }), fileName, pageCount: state.pageCount, sourceIds: [source.id], wasLocked: false }
  }

  let qpdf: QpdfInstance
  try {
    qpdf = await createQpdf()
  } catch {
    throw new DocumentJobError("WORKER_UNAVAILABLE", "The unlock engine could not load. Check your connection to this site and try again.")
  }
  const input = "/input.pdf"
  const output = "/output.pdf"
  let unlocked: Uint8Array
  try {
    qpdf.FS.writeFile(input, bytes)
    // 0 = success, 3 = success with warnings; anything else means the password didn't open it.
    const code = run(qpdf, [...(password ? [`--password=${password}`] : []), "--decrypt", input, output])
    if (code !== 0 && code !== 3) {
      throw new DocumentJobError("PASSWORD_PROTECTED", password
        ? `That password didn’t open “${name}”. Check it and try again.`
        : `“${name}” needs a password to open.`)
    }
    unlocked = qpdf.FS.readFile(output)
  } finally {
    for (const path of [input, output]) { try { qpdf.FS.unlink(path) } catch { /* not created */ } }
  }

  let pageCount: number
  try {
    pageCount = (await PDFDocument.load(unlocked, readOptions)).getPageCount()
    if (!pageCount) throw new Error("No pages")
  } catch {
    throw new DocumentJobError("INVALID_OUTPUT", `“${name}” was unlocked but the result couldn’t be verified. Your original is unchanged.`)
  }
  return { blob: new Blob([new Uint8Array(unlocked)], { type: "application/pdf" }), fileName, pageCount, sourceIds: [source.id], wasLocked: true }
}

export type ProtectOptions = { password: string; ownerPassword: string; allowPrinting: boolean; allowCopying: boolean; allowEditing: boolean }

/**
 * Encrypts with AES-256 via qpdf (the engine BentoPDF also uses for this). Permission limits only bind
 * with a separate owner password; the output is verified to need the password and to open with it.
 */
export async function protectPdf(source: PdfSource, options: ProtectOptions, createQpdf: QpdfFactory = browserQpdf): Promise<PdfArtifact> {
  const name = source.file.name
  const bytes = new Uint8Array(await source.file.arrayBuffer())
  const state = await lockState(bytes, name)
  if (state.locked) throw new DocumentJobError("PASSWORD_PROTECTED", `“${name}” is already locked. Unlock it first, then protect it with a new password.`)

  let qpdf: QpdfInstance
  try {
    qpdf = await createQpdf()
  } catch {
    throw new DocumentJobError("WORKER_UNAVAILABLE", "The protection engine could not load. Check your connection to this site and try again.")
  }
  const input = "/input.pdf"
  const output = "/output.pdf"
  const check = "/check.pdf"
  const limited = !options.allowPrinting || !options.allowCopying || !options.allowEditing
  const owner = options.ownerPassword || options.password
  const permissions = limited ? [
    `--print=${options.allowPrinting ? "full" : "none"}`,
    `--extract=${options.allowCopying ? "y" : "n"}`,
    `--modify=${options.allowEditing ? "all" : "none"}`,
  ] : []
  let encrypted: Uint8Array
  try {
    qpdf.FS.writeFile(input, bytes)
    // Named arguments, so a password that starts with "-" isn't read as an option.
    const code = run(qpdf, ["--encrypt", `--user-password=${options.password}`, `--owner-password=${owner}`, "--bits=256", ...permissions, "--", input, output])
    if (code !== 0 && code !== 3) throw new DocumentJobError("WORKER_FAILED", `“${name}” could not be protected. Your original is unchanged; please try again.`)
    encrypted = qpdf.FS.readFile(output)
    // Prove the result: it must open with the password and must not open without it.
    const opens = run(qpdf, [`--password=${options.password}`, "--decrypt", output, check])
    const reopened = opens === 0 || opens === 3 ? qpdf.FS.readFile(check) : null
    const pages = reopened ? (await PDFDocument.load(reopened, readOptions)).getPageCount() : 0
    if (pages !== state.pageCount || !declaresEncryption(encrypted)) throw new Error("Verification failed")
  } catch (error) {
    if (error instanceof DocumentJobError) throw error
    throw new DocumentJobError("INVALID_OUTPUT", `The protected copy of “${name}” couldn’t be verified, so it wasn’t saved. Your original is unchanged.`)
  } finally {
    for (const path of [input, output, check]) { try { qpdf.FS.unlink(path) } catch { /* not created */ } }
  }
  return { blob: new Blob([new Uint8Array(encrypted)], { type: "application/pdf" }), fileName: `${outputBaseName(name)}-protected.pdf`, pageCount: state.pageCount, sourceIds: [source.id] }
}

/** Saves a fresh copy with pdf-lib, which finds objects by scanning the file rather than trusting its index. */
async function rebuildWithPdfLib(bytes: Uint8Array) {
  try {
    const document = await PDFDocument.load(bytes, readOptions)
    return new Uint8Array(await document.save({ useObjectStreams: false, ...noPauses }))
  } catch {
    return null
  }
}

/**
 * Rewrites a damaged PDF. qpdf goes first: it keeps encryption and fixes many structural problems. Its
 * WebAssembly build can't rebuild a broken cross-reference table, so for unencrypted files pdf-lib, which
 * scans for objects, rebuilds the file instead. A PDF that needs a password has to be unlocked first.
 */
export async function repairPdf(source: PdfSource, createQpdf: QpdfFactory = browserQpdf): Promise<PdfArtifact> {
  const name = source.file.name
  const bytes = new Uint8Array(await source.file.arrayBuffer())
  const encrypted = declaresEncryption(bytes)

  let qpdf: QpdfInstance
  try {
    qpdf = await createQpdf()
  } catch {
    throw new DocumentJobError("WORKER_UNAVAILABLE", "The repair engine could not load. Check your connection to this site and try again.")
  }
  const input = "/input.pdf"
  const output = "/output.pdf"
  let repaired: Uint8Array | null = null
  let problemsFound = false
  try {
    qpdf.FS.writeFile(input, bytes)
    // 0 = clean, 3 = rewritten after fixing problems, anything else = qpdf couldn't read it.
    const code = run(qpdf, [input, output])
    if (code === 0 || code === 3) {
      repaired = qpdf.FS.readFile(output)
      problemsFound = code === 3
    }
  } finally {
    for (const path of [input, output]) { try { qpdf.FS.unlink(path) } catch { /* not created */ } }
  }
  if (!repaired) {
    if (encrypted) throw new DocumentJobError("PASSWORD_PROTECTED", `“${name}” is encrypted and damaged. Unlock it first, then repair it.`)
    repaired = await rebuildWithPdfLib(bytes)
    problemsFound = true
    if (!repaired) throw new DocumentJobError("INVALID_PDF", `“${name}” is too damaged to recover. Nothing usable was found in it.`)
  }

  let pageCount: number
  try {
    pageCount = (await PDFDocument.load(repaired, { ...readOptions, ignoreEncryption: true })).getPageCount()
    if (!pageCount) throw new Error("No pages")
  } catch {
    throw new DocumentJobError("INVALID_OUTPUT", `“${name}” couldn’t be repaired into a readable PDF. Your original is unchanged.`)
  }
  return {
    blob: new Blob([new Uint8Array(repaired)], { type: "application/pdf" }), fileName: `${outputBaseName(name)}-repaired.pdf`,
    pageCount, sourceIds: [source.id], problemsFound,
  }
}
