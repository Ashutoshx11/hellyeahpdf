"use client"

import * as React from "react"
import { Eye, EyeOff, FileText, LockKeyhole, Trash2 } from "lucide-react"

import { PdfPreview } from "@/components/document-preview/pdf-preview"
import { usePasswordPrompt } from "@/components/document-preview/password-prompt"
import { documentError, validatePdfSources } from "@/lib/document-runtime/contracts"
import { downloadPdfArtifact } from "@/lib/document-runtime/exports/download"
import { inspectAndUnlock, type InspectedSource } from "@/lib/document-runtime/jobs/unlock-sources"
import { PdfWorkerClient } from "@/lib/document-runtime/jobs/worker-client"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { useToolMemory } from "@/lib/workspace/tool-memory"
import { DropZone, FieldHint, FileRow, InspectorNote, InspectorSection, RowAction, RowButton, TextField, ToolAction, ToolAlert, ToolColumns, ToolPanel, ToolResult, formatFileSize } from "@/components/workspace/tool-kit"
import { ToolPage, InspectorPanel, InspectorHeader } from "@/components/workspace/page-layout"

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
    <TextField label={label} type={visible ? "text" : "password"} autoComplete={autoComplete} value={value} onChange={(event) => { onChange(event.target.value); setDone(null) }} />
  )
  const choose = () => inputRef.current?.click()
  function startOver() {
    setSource(null)
    setDone(null)
    setError(null)
    setPassword("")
    setConfirm("")
    setOwnerPassword("")
  }

  return (
    <ToolPage eyebrow={route.section} title={route.title} description={route.description} privacy="Files and passwords stay on this device">
      {dialog}
      <input ref={inputRef} className="sr-only" type="file" accept="application/pdf,.pdf" tabIndex={-1} aria-label="Choose a PDF" onChange={(event) => { if (event.target.files) void addFile(event.target.files); event.target.value = "" }} />
      <ToolColumns inspector={
        <InspectorPanel>
          <InspectorHeader icon={<LockKeyhole aria-hidden="true" />} eyebrow="AES-256 encryption" title="Password" />
          <InspectorSection>
            {passwordInput("Password to open", password, setPassword)}
            {passwordInput("Type it again", confirm, setConfirm)}
            <button type="button" onClick={() => setVisible((current) => !current)} className="-mt-1 flex min-h-8 items-center gap-1.5 rounded-md text-[11px] text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
              {visible ? <EyeOff className="size-3.5" aria-hidden="true" /> : <Eye className="size-3.5" aria-hidden="true" />} {visible ? "Hide passwords" : "Show passwords"}
            </button>
            {password && password.length < 8 && <FieldHint className="mt-0 text-foreground">Short passwords are easy to guess. 8+ characters is safer.</FieldHint>}
          </InspectorSection>

          <fieldset className="mt-5 space-y-1 border-t border-border pt-4">
            <legend className="sr-only">Permissions</legend>
            {permissionLabels.map(([key, label]) => (
              <label key={key} className="flex min-h-8 cursor-pointer items-center gap-2.5 text-[12px]/[16px]">
                <input type="checkbox" checked={permissions[key]} onChange={(event) => { setPermissions((current) => ({ ...current, [key]: event.target.checked })); setDone(null) }} className="size-4 accent-[var(--primary)]" />
                {label}
              </label>
            ))}
          </fieldset>
          {limited && (
            <div className="mt-3 space-y-2">
              {passwordInput("Owner password (to change limits)", ownerPassword, setOwnerPassword)}
              <FieldHint>Most PDF apps respect these limits, but they can’t force every app to. The open password is what keeps the file private.</FieldHint>
            </div>
          )}

          {source && problems.length > 0 && (password || confirm) && <ToolAlert tone="warning">{problems[0]}</ToolAlert>}
          <ToolAction onClick={() => void protect()} disabled={!canProtect} busy={busy === "protecting"} busyLabel="Protecting…" icon={<LockKeyhole className="size-4" aria-hidden="true" />} className="mt-5">Protect & download</ToolAction>
          {error && <ToolAlert>{error}</ToolAlert>}
          {done && !error && <ToolResult title="Protected with AES-256 and checked." fileName={done.fileName} size={done.blob.size} onDownload={() => downloadPdfArtifact(done.blob, done.fileName)} onStartOver={startOver} />}
          <InspectorNote>HellYeah never keeps your password. If you forget it, the protected file can’t be opened.</InspectorNote>
        </InspectorPanel>
      }>
        <ToolPanel id="protect-file-heading" title="Your PDF" description={source ? `${source.pageCount} page${source.pageCount === 1 ? "" : "s"} · ${formatFileSize(source.file.size)}` : "Locked PDFs are unlocked first, then protected with your new password."} busy={Boolean(busy)}>
          {source ? (
            <>
              <FileRow
                as="div"
                icon={<FileText aria-hidden="true" />}
                name={source.file.name}
                detail={`${source.pageCount} page${source.pageCount === 1 ? "" : "s"}`}
                actions={<>
                  <RowButton onClick={choose} disabled={Boolean(busy)}>Replace</RowButton>
                  <RowAction label={`Remove ${source.file.name}`} tone="danger" disabled={Boolean(busy)} onClick={() => { setSource(null); setDone(null) }}><Trash2 aria-hidden="true" /></RowAction>
                </>}
              />
              <div className="mt-4"><PdfPreview description="Check the pages before you go on." source={{ key: source.id, blob: source.file, title: source.file.name, expectedPageCount: source.pageCount }} paused={busy === "protecting"} /></div>
            </>
          ) : (
            <DropZone title="Drop a PDF here" hint="or choose one from this device" action="Choose PDF" limits="Maximum 250 MB" busy={busy === "reading"} busyTitle="Reading your PDF…" onChoose={choose} onFiles={(list) => void addFile(list)} />
          )}
        </ToolPanel>
      </ToolColumns>
    </ToolPage>
  )
}
