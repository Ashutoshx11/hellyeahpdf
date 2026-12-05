import { EncryptedPDFError, PDFArray, PDFDict, PDFDocument, PDFName, PDFParser, PDFRawStream, PDFRef, PDFStream, PDFWriter, ParseSpeeds, decodePDFRawStream, pdfDocEncodingDecode } from "pdf-lib"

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
  // qpdf writes routine warnings to stderr ("invalid password" while trying the empty password, "can't find
  // startxref" while repairing). This build binds stdout and stderr to console.log/error as the module is
  // created (synchronously) and takes no print options, so both are pointed at the debug console for that
  // call only. Failures are still read from qpdf's exit codes and shown on the page.
  const { log, error } = console
  console.log = console.error = console.debug.bind(console)
  let created: Promise<QpdfInstance>
  try {
    created = create({ locateFile: () => `/qpdf/${QPDF_WASM_VERSION}/qpdf.wasm` }) as unknown as Promise<QpdfInstance>
  } finally {
    console.log = log
    console.error = error
  }
  return created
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

let pdfDocTable: Map<string, number> | undefined

/** The password in PDFDocEncoding, when it has non-ASCII characters that all exist there; otherwise null. */
export function pdfDocBytes(password: string) {
  if (!/[^\x20-\x7e]/.test(password) || /[\r\n]/.test(password)) return null
  if (!pdfDocTable) {
    pdfDocTable = new Map()
    for (let byte = 1; byte < 256; byte += 1) {
      const char = pdfDocEncodingDecode(Uint8Array.of(byte))
      if (char !== "\ufffd" && !pdfDocTable.has(char)) pdfDocTable.set(char, byte)
    }
  }
  const bytes: number[] = []
  for (const char of password) {
    const byte = pdfDocTable.get(char)
    if (byte === undefined) return null
    bytes.push(byte)
  }
  return Uint8Array.from(bytes)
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
  const passwordFile = "/password"
  let unlocked: Uint8Array
  try {
    qpdf.FS.writeFile(input, bytes)
    // 0 = success, 3 = success with warnings; anything else means the password didn't open it.
    const opened = (code: number) => code === 0 || code === 3
    let code = run(qpdf, [...(password ? [`--password=${password}`] : []), "--decrypt", input, output])
    // Older (40/128-bit) PDFs store accented passwords in PDFDocEncoding. This qpdf build passes them on as
    // UTF-8, so "café" fails; retry with the PDFDocEncoding bytes, read from a file so they arrive unchanged.
    const legacy = opened(code) ? null : pdfDocBytes(password)
    if (legacy) {
      qpdf.FS.writeFile(passwordFile, legacy)
      code = run(qpdf, ["--password-mode=bytes", `--password-file=${passwordFile}`, "--decrypt", input, output])
    }
    if (!opened(code)) {
      throw new DocumentJobError("PASSWORD_PROTECTED", password
        ? `That password didn’t open “${name}”. Check it and try again.`
        : `“${name}” needs a password to open.`)
    }
    unlocked = qpdf.FS.readFile(output)
  } finally {
    for (const path of [input, output, passwordFile]) { try { qpdf.FS.unlink(path) } catch { /* not created */ } }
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

const endobjKeyword = new TextEncoder().encode("endobj")

function lastIndexOf(bytes: Uint8Array, needle: Uint8Array) {
  for (let index = bytes.length - needle.length; index >= 0; index -= 1) {
    let found = true
    for (let offset = 0; offset < needle.length && found; offset += 1) found = bytes[index + offset] === needle[offset]
    if (found) return index
  }
  return -1
}

/** Everything up to the end of the last whole object, closed off so it parses as a file. */
function upToLastObject(bytes: Uint8Array) {
  const end = lastIndexOf(bytes, endobjKeyword)
  if (end < 0) return null
  const cut = new Uint8Array(end + endobjKeyword.length + 7)
  cut.set(bytes.subarray(0, end + endobjKeyword.length))
  cut.set(new TextEncoder().encode("\n%%EOF\n"), end + endobjKeyword.length)
  return cut
}

async function parse(bytes: Uint8Array | null) {
  if (!bytes) return null
  try {
    return await PDFParser.forBytesWithOptions(bytes, ParseSpeeds.Fastest).parseDocument()
  } catch {
    return null
  }
}

/**
 * Reads every object pdf-lib can find by scanning the file. A file that doesn't end the way a PDF ends was
 * cut off (an interrupted download): it's read up to its last whole object, since the object it stops in
 * would otherwise be read with whatever bytes follow it.
 */
async function parseObjects(bytes: Uint8Array) {
  const tail = new TextDecoder("latin1").decode(bytes.subarray(Math.max(0, bytes.length - 1024)))
  if (!tail.includes("%%EOF")) return await parse(upToLastObject(bytes)) ?? await parse(bytes)
  return await parse(bytes) ?? await parse(upToLastObject(bytes))
}

const inheritable = ["Resources", "MediaBox", "CropBox", "Rotate"]

/**
 * Rebuilds a document around the pages that survive. pdf-lib finds objects by scanning the file rather than
 * trusting its index, so it reads files whose cross-reference table is broken or missing. The page tree is
 * then rebuilt: pages keep the order the old tree gave them, pages it no longer reaches (or all of them, when
 * the tree itself was lost) follow in the order they were written, and references to parts of the file that
 * are gone are dropped so every page opens.
 */
async function salvageWithPdfLib(bytes: Uint8Array) {
  const context = await parseObjects(bytes)
  if (!context) return null
  const name = (value: string) => PDFName.of(value)
  const objects = new Map(context.enumerateIndirectObjects().map(([ref, object]) => [ref.tag, { ref, object }]))
  const isPage = (value: unknown): value is PDFDict => value instanceof PDFDict && value.lookup(name("Type")) === name("Page")

  const ordered: PDFRef[] = []
  const placed = new Set<string>()
  const oldRoot = context.lookup(context.trailerInfo.Root)
  const catalog = oldRoot instanceof PDFDict && oldRoot.lookup(name("Type")) === name("Catalog") ? oldRoot : undefined
  const walk = (ref: unknown, depth: number) => {
    if (!(ref instanceof PDFRef) || placed.has(ref.tag) || depth > 64) return
    const node = objects.get(ref.tag)?.object
    if (isPage(node)) { ordered.push(ref); placed.add(ref.tag); return }
    placed.add(ref.tag)
    const kids = node instanceof PDFDict ? node.lookup(name("Kids")) : undefined
    if (kids instanceof PDFArray) for (const kid of kids.asArray()) walk(kid, depth + 1)
  }
  if (catalog) walk(catalog.get(name("Pages")), 0)
  const loose = [...objects.values()].filter(({ ref, object }) => isPage(object) && !placed.has(ref.tag)).map(({ ref }) => ref)
  ordered.push(...loose.sort((first, second) => first.objectNumber - second.objectNumber))
  if (!ordered.length) return null

  const exists = (value: unknown) => !(value instanceof PDFRef) || context.lookup(value) !== undefined
  // A stream that was cut short decodes to nothing (or fails to); its drawing is gone.
  const readable = (stream: unknown) => {
    if (!(stream instanceof PDFRawStream)) return stream instanceof PDFStream
    try {
      return !stream.contents.length || decodePDFRawStream(stream).decode().length > 0
    } catch {
      return false
    }
  }
  // Pages whose drawing was in the part of the file that's gone would come back blank; leave them out.
  const lost = new Set<string>()
  const tree = context.nextRef()
  let commonBox: PDFArray | undefined
  for (const ref of ordered) {
    const page = objects.get(ref.tag)!.object as PDFDict
    // Inherited settings move onto the page, since its old parents may be gone.
    for (const key of inheritable) {
      if (page.has(name(key))) continue
      let parent = page.lookup(name("Parent"))
      for (let depth = 0; parent instanceof PDFDict && depth < 64; depth += 1) {
        const value = parent.get(name(key))
        if (value !== undefined && exists(value)) { page.set(name(key), value); break }
        parent = parent.lookup(name("Parent"))
      }
    }
    const contents = page.get(name("Contents"))
    if (!exists(contents)) { page.delete(name("Contents")); lost.add(ref.tag) }
    const list = page.lookup(name("Contents"))
    if (list instanceof PDFArray) {
      for (let index = list.size() - 1; index >= 0; index -= 1) if (!exists(list.get(index)) || !readable(list.lookup(index))) list.remove(index)
      if (!list.size()) lost.add(ref.tag)
    } else if (list !== undefined && !readable(list)) {
      page.delete(name("Contents"))
      lost.add(ref.tag)
    }
    if (!exists(page.get(name("Resources"))) || !page.has(name("Resources"))) page.set(name("Resources"), context.obj({}))
    const box = page.lookup(name("MediaBox"))
    if (box instanceof PDFArray && box.size() === 4) commonBox ??= box
    page.set(name("Parent"), tree)
  }
  const kept = ordered.filter((ref) => !lost.has(ref.tag))
  if (!kept.length) return null
  ordered.splice(0, ordered.length, ...kept)
  for (const ref of ordered) {
    const page = objects.get(ref.tag)!.object as PDFDict
    const box = page.lookup(name("MediaBox"))
    if (!(box instanceof PDFArray) || box.size() !== 4) page.set(name("MediaBox"), commonBox ?? context.obj([0, 0, 612, 792]))
  }
  context.assign(tree, context.obj({ Type: "Pages", Kids: ordered, Count: ordered.length }))
  const root = catalog ?? context.obj({ Type: "Catalog" }) as PDFDict
  root.set(name("Pages"), tree)
  // The old catalog's other entries (bookmarks, form) are kept only when what they point to survived.
  for (const [key, value] of root.entries()) if (!exists(value)) root.delete(key)
  context.trailerInfo.Root = catalog ? context.trailerInfo.Root : context.register(root)
  if (!exists(context.trailerInfo.Info)) context.trailerInfo.Info = undefined
  context.trailerInfo.Encrypt = undefined
  context.trailerInfo.ID = undefined

  try {
    const rebuilt = await PDFWriter.forContext(context, Infinity).serializeToBuffer()
    const document = await PDFDocument.load(rebuilt, readOptions)
    return { bytes: new Uint8Array(await document.save({ useObjectStreams: false, ...noPauses })), pages: document.getPageCount() }
  } catch {
    return null
  }
}

/**
 * Rewrites a damaged PDF. qpdf goes first: it keeps encryption and fixes many structural problems. Its
 * WebAssembly build can't rebuild a broken cross-reference table or read a cut-off file, so for unencrypted
 * files pdf-lib, which scans for objects, salvages every page it can find instead. A PDF that needs a
 * password has to be unlocked first.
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
    repaired = (await salvageWithPdfLib(bytes))?.bytes ?? null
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
