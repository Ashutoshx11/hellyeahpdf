import { EncryptedPDFError, PDFDocument } from "pdf-lib"

import { DocumentJobError, type PdfArtifact, type PdfSource } from "../contracts.ts"
import { declaresEncryption, outputBaseName } from "./pdf-lib-adapter.ts"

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
    const document = await PDFDocument.load(bytes, { updateMetadata: false })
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
    pageCount = (await PDFDocument.load(unlocked, { updateMetadata: false })).getPageCount()
    if (!pageCount) throw new Error("No pages")
  } catch {
    throw new DocumentJobError("INVALID_OUTPUT", `“${name}” was unlocked but the result couldn’t be verified. Your original is unchanged.`)
  }
  return { blob: new Blob([new Uint8Array(unlocked)], { type: "application/pdf" }), fileName, pageCount, sourceIds: [source.id], wasLocked: true }
}
