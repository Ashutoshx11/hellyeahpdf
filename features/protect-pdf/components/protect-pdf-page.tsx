"use client"

import * as React from "react"
import { Check, Eye, EyeOff, FileText, LoaderCircle, LockKeyhole, ShieldCheck, Trash2, Upload } from "lucide-react"

import { usePasswordPrompt } from "@/components/document-preview/password-prompt"
import { documentError, validatePdfSources } from "@/lib/document-runtime/contracts"
import { downloadPdfArtifact } from "@/lib/document-runtime/exports/download"
import { inspectAndUnlock, type InspectedSource } from "@/lib/document-runtime/jobs/unlock-sources"
import { PdfWorkerClient } from "@/lib/document-runtime/jobs/worker-client"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { useToolMemory } from "@/lib/workspace/tool-memory"

type Permissions = { allowPrinting: boolean; allowCopying: boolean; allowEditing: boolean }
const permissionLabels: Array<[keyof Permissions, string]> = [["allowPrinting", "Allow printing"], ["allowCopying", "Allow copying text"], ["allowEditing", "Allow editing"]]

/** Problems with the chosen passwords, checked as the user types; the worker re-checks the same rules. */
export function passwordProblems(password: string, confirm: string, ownerPassword: string, permissions: Permissions) {
  const problems: string[] = []
  if (!password) problems.push("Enter a password.")
  else if (confirm !== password) problems.push("The two passwords don’t match.")
  const limited = !permissions.allowPrinting || !permissions.allowCopying || !permissions.allowEditing
  if (limited && !ownerPassword) problems.push("Add an owner password to apply the limits.")
  if (limited && ownerPassword && ownerPassword === password) problems.push("The owner password must differ from the open password.")
  return problems
}

export function ProtectPdfPage({ route }: { route: WorkspaceRoute }) {
  const [source, setSource] = useToolMemory<InspectedSource | null>("protect-pdf:source", null)
  const [password, setPassword] = React.useState("")
  const [confirm, setConfirm] = React.useState("")
  const [ownerPassword, setOwnerPassword] = React.useState("")
  const [visible, setVisible] = React.useState(false)
  const [permissions, setPermissions] = useToolMemory<Permissions>("protect-pdf:permissions", { allowPrinting: true, allowCopying: true, allowEditing: true })
  const [busy, setBusy] = React.useState<"reading" | "protecting" | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [done, setDone] = useToolMemory<{ blob: Blob; fileName: string } | null>("protect-pdf:done", null)
  const [isDragging, setIsDragging] = React.useState(false)
  const inputRef = React.useRef<HTMLInputElement>(null)
  const clientRef = React.useRef<PdfWorkerClient | null>(null)
  const { ask, dialog } = usePasswordPrompt()

  React.useEffect(() => () => clientRef.current?.dispose(), [])

  const client = () => (clientRef.current ??= new PdfWorkerClient())
  const limited = !permissions.allowPrinting || !permissions.allowCopying || !permissions.allowEditing
  const problems = passwordProblems(password, confirm, ownerPassword, permissions)
  const canProtect = Boolean(source) && !busy && problems.length === 0

  async function addFile(list: FileList | File[]) {
    const file = Array.from(list).at(-1)
    if (!file || busy) return
    setError(null)
    setDone(null)
    const incoming = [{ id: crypto.randomUUID(), file }]
    try {
      validatePdfSources(incoming)
    } catch (caught) {
      return setError(documentError(caught).message)
    }
    setBusy("reading")
    try {
      const worker = client()
      // A locked PDF is unlocked first, so it can be re-protected with a new password.
      const outcome = await inspectAndUnlock((job) => worker.run(job), incoming, ask)
      if (outcome.failed.length) setError(outcome.failed[0].error.message)
      else if (outcome.ready[0]) setSource(outcome.ready[0])
    } catch (caught) {
      setError(documentError(caught).message)
    } finally {
      setBusy(null)
    }
  }

  async function protect() {
    if (!canProtect || !source) return
    setBusy("protecting")
    setError(null)
    setDone(null)
    try {
      const result = await client().run({
        version: 1, jobId: crypto.randomUUID(), sessionId: crypto.randomUUID(), revision: 0,
        operation: "pdf.protect", password, ownerPassword: limited ? ownerPassword : "", ...permissions, sources: [{ id: source.id, file: source.file }],
      })
      if (result.operation !== "pdf.protect") throw new Error("The PDF worker returned an unexpected result. Please retry.")
      setDone({ blob: result.artifact.blob, fileName: result.artifact.fileName })
      downloadPdfArtifact(result.artifact.blob, result.artifact.fileName)
    } catch (caught) {
      setError(caught instanceof Error && !("code" in caught) ? caught.message : documentError(caught).message)
    } finally {
      setBusy(null)
    }
  }

  const passwordInput = (label: string, value: string, onChange: (value: string) => void, autoComplete = "new-password") => (
    <label className="block">
      <span className="text-[10px] font-medium tracking-[0.08em] text-muted-foreground uppercase">{label}</span>
      <input type={visible ? "text" : "password"} autoComplete={autoComplete} value={value} onChange={(event) => { onChange(event.target.value); setDone(null) }} className="mt-1.5 h-10 w-full rounded-xl border border-border bg-background/30 px-3 text-sm outline-none focus:border-primary" />
    </label>
  )

  return (
    <div className="mx-auto min-h-full w-full max-w-[1180px] px-5 py-10 sm:px-7 md:py-16">
      {dialog}
      <header className="flex flex-col gap-5 border-b border-border pb-8 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[11px] font-medium tracking-[0.1em] text-primary uppercase">{route.section}</p>
          <h1 className="mt-3 text-4xl font-semibold tracking-[-0.055em] text-foreground sm:text-5xl">{route.title}</h1>
          <p className="mt-3 max-w-xl text-sm leading-6 text-muted-foreground">{route.description}</p>
        </div>
        <span className="flex w-fit items-center gap-2 rounded-full border border-border bg-card/60 px-3 py-1.5 text-[11px] text-muted-foreground">
          <LockKeyhole className="size-3.5 text-primary" aria-hidden="true" /> Files and passwords stay on this device
        </span>
      </header>

      <div className="mt-8 grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <section className="placeholder-panel overflow-hidden rounded-3xl p-5" aria-labelledby="protect-file-heading">
          <h2 id="protect-file-heading" className="text-sm font-medium">Your PDF</h2>
          <input ref={inputRef} className="sr-only" type="file" accept="application/pdf,.pdf" onChange={(event) => { if (event.target.files) void addFile(event.target.files); event.target.value = "" }} />
          {source ? (
            <div className="mt-4 flex items-center gap-3 rounded-2xl border border-border bg-card p-3.5 shadow-sm">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"><FileText className="size-[18px]" aria-hidden="true" /></span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{source.file.name}</span>
                <span className="mt-0.5 block text-[11px] text-muted-foreground">{source.pageCount} page{source.pageCount === 1 ? "" : "s"}</span>
              </span>
              <button type="button" onClick={() => inputRef.current?.click()} disabled={Boolean(busy)} className="h-8 rounded-lg border border-border px-2.5 text-[11px] font-medium hover:bg-accent disabled:opacity-40">Replace</button>
              <button type="button" aria-label={`Remove ${source.file.name}`} disabled={Boolean(busy)} onClick={() => { setSource(null); setDone(null) }} className="flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-destructive/10 hover:text-destructive disabled:opacity-25"><Trash2 className="size-3.5" aria-hidden="true" /></button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              onDragEnter={(event) => { event.preventDefault(); setIsDragging(true) }}
              onDragOver={(event) => event.preventDefault()}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(event) => { event.preventDefault(); setIsDragging(false); void addFile(event.dataTransfer.files) }}
              className={`group mt-4 flex min-h-[320px] w-full flex-col items-center justify-center rounded-2xl border border-dashed px-6 text-center transition-colors ${isDragging ? "border-primary bg-primary/[0.07]" : "border-border bg-background/20 hover:border-primary/50 hover:bg-primary/[0.025]"}`}
            >
              <span className="flex size-16 items-center justify-center rounded-2xl border border-border bg-card text-muted-foreground shadow-sm group-hover:text-primary">
                {busy === "reading" ? <LoaderCircle className="size-6 animate-spin" aria-hidden="true" /> : <Upload className="size-6" aria-hidden="true" />}
              </span>
              <span className="mt-5 text-base font-medium text-foreground">{busy === "reading" ? "Reading your PDF…" : "Drop a PDF here"}</span>
              <span className="mt-2 text-sm text-muted-foreground">or choose one from this device</span>
            </button>
          )}
        </section>

        <aside className="h-fit rounded-3xl border border-border bg-card/70 p-5 shadow-sm">
          <h2 className="text-base font-semibold">Password</h2>
          <div className="mt-4 space-y-3">
            {passwordInput("Password to open", password, setPassword)}
            {passwordInput("Type it again", confirm, setConfirm)}
            <button type="button" onClick={() => setVisible((current) => !current)} className="flex items-center gap-1.5 text-[11px] text-muted-foreground hover:text-foreground">
              {visible ? <EyeOff className="size-3.5" aria-hidden="true" /> : <Eye className="size-3.5" aria-hidden="true" />} {visible ? "Hide passwords" : "Show passwords"}
            </button>
            {password && password.length < 8 && <p className="text-[11px] leading-4 text-amber-700 dark:text-amber-300">Short passwords are easy to guess. 8+ characters is safer.</p>}
          </div>

          <fieldset className="mt-5 space-y-2 border-t border-border pt-4">
            <legend className="sr-only">Permissions</legend>
            {permissionLabels.map(([key, label]) => (
              <label key={key} className="flex items-center gap-2.5 text-xs">
                <input type="checkbox" checked={permissions[key]} onChange={(event) => { setPermissions((current) => ({ ...current, [key]: event.target.checked })); setDone(null) }} className="size-4 accent-[var(--primary)]" />
                {label}
              </label>
            ))}
          </fieldset>
          {limited && (
            <div className="mt-3 space-y-2">
              {passwordInput("Owner password (to change limits)", ownerPassword, setOwnerPassword)}
              <p className="text-[10px] leading-4 text-muted-foreground">Most PDF apps respect these limits, but they can’t force every app to. The open password is what keeps the file private.</p>
            </div>
          )}

          {source && problems.length > 0 && (password || confirm) && <p className="mt-4 text-[11px] leading-4 text-amber-700 dark:text-amber-300">{problems[0]}</p>}
          <button type="button" onClick={() => void protect()} disabled={!canProtect} className="mt-5 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-35">
            {busy === "protecting" ? <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> : <LockKeyhole className="size-4" aria-hidden="true" />}
            {busy === "protecting" ? "Protecting…" : "Protect & download"}
          </button>
          {error && <p className="mt-3 rounded-xl border border-destructive/20 bg-destructive/10 px-3 py-2.5 text-[11px] leading-4 text-destructive" role="alert">{error}</p>}
          {done && !error && (
            <div className="mt-3 rounded-xl border border-primary/20 bg-primary/[0.06] px-3 py-2.5" role="status">
              <p className="flex items-center gap-2 text-[11px] text-muted-foreground"><Check className="size-3.5 shrink-0 text-primary" /> Protected with AES-256 and checked.</p>
              <button type="button" onClick={() => downloadPdfArtifact(done.blob, done.fileName)} className="mt-2 text-[11px] font-semibold text-primary hover:underline">Download again</button>
            </div>
          )}
          <div className="mt-5 flex items-start gap-2 border-t border-border pt-4 text-[10px] leading-4 text-muted-foreground">
            <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden="true" />
            Hell Yeah PDF never keeps your password. If you forget it, the protected file can’t be opened.
          </div>
        </aside>
      </div>
    </div>
  )
}
