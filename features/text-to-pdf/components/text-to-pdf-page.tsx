"use client"

import * as React from "react"
import { FileType, FileUp } from "lucide-react"

import { documentError, type StampFont } from "@/lib/document-runtime/contracts"
import { downloadPdfArtifact } from "@/lib/document-runtime/exports/download"
import { PdfWorkerClient } from "@/lib/document-runtime/jobs/worker-client"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { useToolMemory } from "@/lib/workspace/tool-memory"
import { ActionButton } from "@/components/ui/action-button"
import { InspectorHeader, InspectorPanel, ToolPage } from "@/components/workspace/page-layout"
import { InspectorNote, InspectorSection, SegmentedField, SettingNote, TextField, ToolAction, ToolAlert, ToolColumns, ToolPanel, ToolResult } from "@/components/workspace/tool-kit"

const MAX_FILE_BYTES = 5 * 1024 * 1024

export function TextToPdfPage({ route }: { route: WorkspaceRoute }) {
  const [text, setText] = useToolMemory("text-to-pdf:text", "")
  const [title, setTitle] = useToolMemory("text-to-pdf:title", "")
  const [font, setFont] = useToolMemory<StampFont>("text-to-pdf:font", "sans")
  const [fontSize, setFontSize] = useToolMemory("text-to-pdf:size", 11)
  const [pageSize, setPageSize] = useToolMemory<"a4" | "letter">("text-to-pdf:page", "a4")
  const [format, setFormat] = useToolMemory<"plain" | "markdown">("text-to-pdf:format", "plain")
  const [output, setOutput] = useToolMemory<{ blob: Blob; fileName: string; pageCount: number } | null>("text-to-pdf:output", null)
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const inputRef = React.useRef<HTMLInputElement>(null)
  const clientRef = React.useRef<PdfWorkerClient | null>(null)

  React.useEffect(() => () => clientRef.current?.dispose(), [])

  async function openFile(list: FileList | null) {
    const file = list?.[0]
    if (!file) return
    if (file.size > MAX_FILE_BYTES) return setError("Choose a text file under 5 MB.")
    // A PDF, picture or Word file would fill the box with gibberish: text files have no NUL bytes.
    const head = new Uint8Array(await file.slice(0, 8192).arrayBuffer())
    if (head.includes(0) || /^%PDF-/.test(new TextDecoder().decode(head.slice(0, 5)))) return setError(`“${file.name}” isn’t a plain text file. Open a .txt or .md file, or paste the text.`)
    setError(null)
    setOutput(null)
    setText(await file.text())
    // A Markdown file is set as Markdown; any other text file as it is.
    setFormat(/\.(md|markdown)$/i.test(file.name) || file.type === "text/markdown" ? "markdown" : "plain")
    if (!title.trim()) setTitle(file.name.replace(/\.[^.]+$/, ""))
  }

  async function create() {
    if (busy) return
    setBusy(true)
    setError(null)
    setOutput(null)
    try {
      const client = (clientRef.current ??= new PdfWorkerClient())
      const result = await client.run({ version: 1, jobId: crypto.randomUUID(), sessionId: crypto.randomUUID(), revision: 0, sources: [], operation: "pdf.from-text", text, fontSize, pageSize, font, title: title.trim() || "Text", markdown: format === "markdown" })
      if (!("artifact" in result) || !("pageCount" in result.artifact)) throw new Error("Unexpected result")
      const made = { blob: result.artifact.blob, fileName: result.artifact.fileName, pageCount: result.artifact.pageCount }
      setOutput(made)
      downloadPdfArtifact(made.blob, made.fileName)
    } catch (caught) {
      setError(documentError(caught).message)
    } finally {
      setBusy(false)
    }
  }

  const seg = <T extends string | number>(label: string, value: T, options: Array<[T, string]>, onChange: (value: T) => void) => (
    <SegmentedField label={label} value={String(value)} options={options.map(([option, text]) => ({ value: String(option), label: text }))} onChange={(picked) => { onChange(options.find(([option]) => String(option) === picked)![0]); setOutput(null) }} />
  )

  return (
    <ToolPage eyebrow={route.section} title={route.title} description={route.description}>
      <input ref={inputRef} type="file" className="sr-only" tabIndex={-1} aria-label="Open a text file" accept=".txt,.md,.csv,.log,.json,.xml,text/plain,text/markdown" onChange={(event) => { void openFile(event.target.files); event.target.value = "" }} />
      <ToolColumns inspector={
        <InspectorPanel>
          <InspectorHeader icon={<FileType aria-hidden="true" />} eyebrow="Plain text to PDF" title="Output settings" />
          <InspectorSection>
            <TextField label="Title" value={title} onChange={(event) => setTitle(event.target.value)} maxLength={200} placeholder="Text" />
            {seg("Format", format, [["plain", "Plain text"], ["markdown", "Markdown"]], setFormat)}
            {seg("Font", font, [["sans", "Sans"], ["serif", "Serif"], ["mono", "Mono"]], setFont)}
            {seg("Size", fontSize, [[10, "10 pt"], [11, "11 pt"], [12, "12 pt"], [14, "14 pt"]], setFontSize)}
            {seg("Page", pageSize, [["a4", "A4"], ["letter", "US Letter"]], setPageSize)}
            <SettingNote>Long lines wrap; blank lines are kept. ₹, Greek and Cyrillic switch to DejaVu Sans automatically, and Hindi to Noto Sans Devanagari, with its letters joined properly. Other Indian scripts aren’t supported yet.</SettingNote>
          </InspectorSection>
          <ToolAction onClick={() => void create()} disabled={!text.trim() || busy} busy={busy} busyLabel="Creating…">Create PDF</ToolAction>
          {error && <ToolAlert>{error}</ToolAlert>}
          {output && !error && (
            <ToolResult title={`${output.pageCount} page${output.pageCount === 1 ? "" : "s"} in ${output.fileName}`} size={output.blob.size} onDownload={() => downloadPdfArtifact(output.blob, output.fileName)} onStartOver={() => { setText(""); setTitle(""); setOutput(null); setError(null) }} />
          )}
          <InspectorNote>The PDF is made in this tab. Nothing is uploaded.</InspectorNote>
        </InspectorPanel>
      }>
        <ToolPanel
          id="text-source-heading"
          title="Your text"
          description="Type or paste, or open a .txt or .md file. You can also drop one here."
          actions={<ActionButton tone="secondary" size="md" onClick={() => inputRef.current?.click()}><FileUp className="size-4" aria-hidden="true" /> Open a file</ActionButton>}
          onDragOver={(event) => { if (event.dataTransfer.types.includes("Files")) event.preventDefault() }}
          onDrop={(event) => { if (event.dataTransfer.files.length) { event.preventDefault(); void openFile(event.dataTransfer.files) } }}
        >
          <textarea
            aria-label="Text to turn into a PDF"
            value={text}
            onChange={(event) => { setText(event.target.value); setOutput(null) }}
            placeholder="Type or paste text here, or open a .txt or .md file."
            className="min-h-[360px] w-full resize-y rounded-2xl border border-border bg-background/40 p-4 font-mono text-[12px] leading-5 text-foreground outline-none transition-colors focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30 @4xl:min-h-[420px]"
          />
          <p className="mt-2 text-[11px] text-muted-foreground tabular-nums">{text.length.toLocaleString()} characters · {text ? text.split("\n").length.toLocaleString() : 0} lines</p>
        </ToolPanel>
      </ToolColumns>
    </ToolPage>
  )
}
