import { notify } from "../../workspace/notify.ts"
import { DocumentJobError, type DocumentError, type PdfJobRequest, type PdfJobResult, type PdfSource } from "../contracts.ts"

export type RunJob = (request: PdfJobRequest) => Promise<PdfJobResult>
/** Asks the user for a password; `retry` is true after a wrong one. Resolve null to leave the file out. */
export type AskPassword = (fileName: string, retry: boolean) => Promise<string | null>

const identity = () => ({ version: 1 as const, jobId: crypto.randomUUID(), sessionId: crypto.randomUUID(), revision: 0 })

/**
 * Opens one locked PDF. An empty password is tried first, so files that only restrict printing or
 * editing open without a prompt. Returns null if the user skips it.
 */
export async function unlockOne(run: RunJob, source: PdfSource, ask: AskPassword) {
  let password = ""
  for (let attempt = 0; ; attempt += 1) {
    try {
      const result = await run({ ...identity(), operation: "pdf.unlock", password, sources: [source] })
      if (result.operation !== "pdf.unlock") throw new DocumentJobError("INVALID_OUTPUT", "The unlock step returned an unexpected result. Please retry.")
      // Keep the original name so every tool names its output as if the file had never been locked.
      return { file: new File([result.artifact.blob], source.file.name, { type: "application/pdf" }), pageCount: result.artifact.pageCount, askedForPassword: attempt > 0, wasLocked: result.artifact.wasLocked !== false }
    } catch (error) {
      if (!(error instanceof DocumentJobError) || error.code !== "PASSWORD_PROTECTED") throw error
      // Attempt 0 was the silent empty-password try, so only later failures are wrong passwords.
      const next = await ask(source.file.name, attempt > 0)
      if (next === null) return null
      password = next
    }
  }
}

export type InspectedSource = PdfSource & { pageCount: number }
export type InspectOutcome = {
  ready: InspectedSource[]
  failed: Array<{ source: PdfSource; error: DocumentError }>
  skipped: string[]
  unlocked: string[]
}

/** How long reading may take before a toast says it's still going. Shorter reads would only flash one. */
const SLOW_READ_MS = 600

/** Reads page counts and unlocks locked files, keeping the input order in `ready`. */
export async function inspectAndUnlock(run: RunJob, sources: PdfSource[], ask: AskPassword): Promise<InspectOutcome> {
  const outcome: InspectOutcome = { ready: [], failed: [], skipped: [], unlocked: [] }
  if (!sources.length) return outcome
  // A big file can take a moment: say so, then say when it's ready. Quick reads show nothing.
  const label = sources.length === 1 ? `“${sources[0].file.name}”` : `${sources.length} PDFs`
  let toastId: string | number | undefined
  const slow = setTimeout(() => { toastId = notify.loading(`Opening ${label}…`) }, SLOW_READ_MS)
  const quiet = () => { clearTimeout(slow); if (toastId !== undefined) notify.dismiss(toastId); toastId = undefined }
  try {
    await inspectInto(outcome, run, sources, (name, retry) => { quiet(); return ask(name, retry) })
  } catch (error) {
    quiet()
    throw error
  }
  clearTimeout(slow)
  if (toastId !== undefined) {
    const pages = outcome.ready.reduce((sum, item) => sum + item.pageCount, 0)
    if (outcome.ready.length) notify.success(outcome.ready.length === 1 ? "PDF ready" : `${outcome.ready.length} PDFs ready`, { id: toastId, description: `${pages} page${pages === 1 ? "" : "s"}` })
    else notify.dismiss(toastId)
  }
  return outcome
}

async function inspectInto(outcome: InspectOutcome, run: RunJob, sources: PdfSource[], ask: AskPassword) {
  const result = await run({ ...identity(), operation: "pdf.inspect", sources })
  if (result.operation !== "pdf.inspect") throw new DocumentJobError("INVALID_OUTPUT", "The PDF worker returned an unexpected result. Please retry.")
  for (const [index, item] of result.inspections.entries()) {
    const source = sources[index]
    if (item.status === "ready") { outcome.ready.push({ ...source, pageCount: item.pageCount }); continue }
    if (item.error.code !== "PASSWORD_PROTECTED") { outcome.failed.push({ source, error: item.error }); continue }
    const opened = await unlockOne(run, source, ask)
    if (!opened) { outcome.skipped.push(source.file.name); continue }
    outcome.ready.push({ id: source.id, file: opened.file, pageCount: opened.pageCount })
    outcome.unlocked.push(source.file.name)
  }
}
