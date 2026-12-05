"use client"

import * as React from "react"
import { Check, CircleAlert, Download, FileText, LoaderCircle, LockKeyholeOpen, Plus, RotateCcw, Trash2 } from "lucide-react"

import { usePasswordPrompt } from "@/components/document-preview/password-prompt"
import { acceptSources, documentError, validatePdfSources } from "@/lib/document-runtime/contracts"
import { downloadPdfArtifact } from "@/lib/document-runtime/exports/download"
import { unlockOne } from "@/lib/document-runtime/jobs/unlock-sources"
import { PdfWorkerClient } from "@/lib/document-runtime/jobs/worker-client"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { useToolMemory } from "@/lib/workspace/tool-memory"
import { ActionButton } from "@/components/ui/action-button"
import { DropZone, FileList, FileRow, InspectorNote, RowAction, ToolAction, ToolAlert, ToolColumns, ToolPanel } from "@/components/workspace/tool-kit"
import { ToolPage, InspectorPanel, InspectorHeader } from "@/components/workspace/page-layout"

type Status = "waiting" | "working" | "unlocked" | "not-locked" | "skipped" | "failed"
type Item = { id: string; file: File; status: Status; output?: File; pageCount?: number; error?: string }

function stem(name: string) {
  return name.replace(/\.pdf$/i, "") || "document"
}

function formatBytes(bytes: number) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / (1024 * 1024)).toFixed(bytes > 10 * 1024 * 1024 ? 0 : 1)} MB`
}

const statusText: Record<Status, string> = {
  waiting: "Waiting",
  working: "Unlocking…",
  unlocked: "Unlocked",
  "not-locked": "Wasn’t locked",
  skipped: "Skipped — no password",
  failed: "Couldn’t unlock",
}

export function UnlockPdfPage({ route }: { route: WorkspaceRoute }) {
  // A file interrupted by leaving the page is waiting again on return.
  const [items, setItems] = useToolMemory<Item[]>("unlock-pdf:items", [], { keep: (list) => list.map((item) => item.status === "working" ? { ...item, status: "waiting" } : item) })
  const [error, setError] = React.useState<string | null>(null)
  const [running, setRunning] = React.useState(false)
  const inputRef = React.useRef<HTMLInputElement>(null)
  const clientRef = React.useRef<PdfWorkerClient | null>(null)
  const { ask, dialog } = usePasswordPrompt()

  React.useEffect(() => () => clientRef.current?.dispose(), [])

  const patch = (id: string, change: Partial<Item>) => setItems((current) => current.map((item) => item.id === id ? { ...item, ...change } : item))

  async function addFiles(list: FileList | File[]) {
    if (running) return
    const chosen = Array.from(list).map((file) => ({ id: crypto.randomUUID(), file, status: "waiting" as const }))
    if (!chosen.length) return
    // A bad file is named and left out; the others are still unlocked.
    const { accepted: incoming, rejected } = acceptSources(items, chosen, validatePdfSources)
    setError(rejected)
    if (!incoming.length) return
    setItems((current) => [...current, ...incoming])
    setRunning(true)
    if (!clientRef.current) clientRef.current = new PdfWorkerClient()
    const client = clientRef.current
    // One at a time, so password prompts appear in the order the files were added.
    for (const item of incoming) {
      patch(item.id, { status: "working" })
      try {
        const opened = await unlockOne((job) => client.run(job), { id: item.id, file: item.file }, ask)
        if (!opened) patch(item.id, { status: "skipped" })
        else patch(item.id, {
          status: opened.wasLocked ? "unlocked" : "not-locked",
          output: new File([opened.file], `${stem(item.file.name)}-unlocked.pdf`, { type: "application/pdf" }),
          pageCount: opened.pageCount,
        })
      } catch (caught) {
        patch(item.id, { status: "failed", error: documentError(caught).message })
      }
    }
    setRunning(false)
  }

  const unlocked = items.filter((item) => item.status === "unlocked" && item.output)

  async function downloadAll() {
    if (unlocked.length === 1) return downloadPdfArtifact(unlocked[0].output!, unlocked[0].output!.name)
    if (!clientRef.current) clientRef.current = new PdfWorkerClient()
    try {
      const sources = unlocked.map((item) => ({ id: crypto.randomUUID(), file: item.output! }))
      const result = await clientRef.current.run({ version: 1, jobId: crypto.randomUUID(), sessionId: crypto.randomUUID(), revision: 0, operation: "pdf.zip", mode: "originals", sources })
      if ("artifact" in result) downloadPdfArtifact(result.artifact.blob, "unlocked-pdfs.zip")
    } catch (caught) {
      setError(documentError(caught).message)
    }
  }

  const choose = () => inputRef.current?.click()

  return (
    <ToolPage eyebrow={route.section} title={route.title} description={route.description} privacy="Files and passwords stay on this device">
      {dialog}
      <input ref={inputRef} className="sr-only" type="file" accept="application/pdf,.pdf" multiple tabIndex={-1} aria-label="Choose PDFs" onChange={(event) => { if (event.target.files) void addFiles(event.target.files); event.target.value = "" }} />
      <ToolColumns inspector={
        <InspectorPanel>
          <InspectorHeader icon={<LockKeyholeOpen aria-hidden="true" />} eyebrow="Remove the password" title="How it works" />
          <ul className="mt-4 space-y-2 border-t border-border pt-4 text-[12px] leading-5 text-muted-foreground">
            <li>PDFs that only block printing or editing open without a password.</li>
            <li>For password-protected PDFs, you’ll be asked for the password. It’s used once and never saved.</li>
            <li>Other tools unlock files the same way, so you only need this page to keep an unlocked copy.</li>
          </ul>
          <ToolAction onClick={() => void downloadAll()} disabled={!unlocked.length || running} busy={running} busyLabel="Unlocking…">
            {unlocked.length > 1 ? `Download ${unlocked.length} PDFs (ZIP)` : "Download unlocked PDF"}
          </ToolAction>
          {error && <ToolAlert>{error}</ToolAlert>}
          {items.length > 0 && !running && <ActionButton tone="secondary" size="md" onClick={() => { setItems([]); setError(null) }} className="mt-2 w-full"><RotateCcw className="size-4" aria-hidden="true" /> Start over</ActionButton>}
          <InspectorNote>Only unlock files you have the right to open. Processing happens in this tab with the open-source qpdf engine.</InspectorNote>
        </InspectorPanel>
      }>
        <ToolPanel
          id="unlock-files-heading"
          title="Locked PDFs"
          busy={running}
          description={items.length ? `${items.length} PDF${items.length === 1 ? "" : "s"}${unlocked.length ? ` · ${unlocked.length} unlocked` : ""}` : "Add PDFs; you’ll be asked for a password only if one is needed."}
          actions={items.length > 0 && <ActionButton tone="secondary" size="md" onClick={choose} disabled={running}><Plus className="size-4" aria-hidden="true" /> Add PDFs</ActionButton>}
        >
          {items.length === 0 ? (
            <DropZone icon={<LockKeyholeOpen aria-hidden="true" />} title="Drop locked PDFs here" hint="or choose up to 30 from this device" action="Choose PDFs" limits="Maximum 250 MB per file" onChoose={choose} onFiles={(list) => void addFiles(list)} />
          ) : (
            <FileList>
              {items.map((item) => (
                  <FileRow
                    key={item.id}
                    data-unlock-status={item.status}
                    icon={item.status === "unlocked" ? <LockKeyholeOpen aria-hidden="true" /> : <FileText aria-hidden="true" />}
                    name={item.file.name}
                    detail={
                      <span className="flex items-center gap-1">
                        {item.status === "working" ? <LoaderCircle className="size-3 shrink-0 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : item.status === "unlocked" ? <Check className="size-3 shrink-0 text-foreground" aria-hidden="true" /> : item.status === "failed" ? <CircleAlert className="size-3 shrink-0 text-foreground" aria-hidden="true" /> : null}
                        <span className={item.status === "failed" ? "text-foreground" : undefined}>{statusText[item.status]}</span>{item.pageCount ? ` · ${item.pageCount} page${item.pageCount === 1 ? "" : "s"}` : ""} · {formatBytes(item.file.size)}
                      </span>
                    }
                    error={item.error}
                    actions={<>
                      {item.status === "unlocked" && item.output && <RowAction label={`Download ${item.output.name}`} onClick={() => downloadPdfArtifact(item.output!, item.output!.name)}><Download aria-hidden="true" /></RowAction>}
                      <RowAction label={`Remove ${item.file.name}`} tone="danger" disabled={running} onClick={() => setItems((current) => current.filter((other) => other.id !== item.id))}><Trash2 aria-hidden="true" /></RowAction>
                    </>}
                  />
              ))}
            </FileList>
          )}
        </ToolPanel>
      </ToolColumns>
    </ToolPage>
  )
}
