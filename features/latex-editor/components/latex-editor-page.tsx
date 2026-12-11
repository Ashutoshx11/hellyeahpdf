"use client"

import * as React from "react"
import { FileCode2, FilePlus2, FileUp, Trash2 } from "lucide-react"
import { toast } from "sonner"

import { PdfPreview } from "@/components/document-preview/pdf-preview"
import { ActionButton } from "@/components/ui/action-button"
import { InspectorHeader, InspectorPanel, ToolPage } from "@/components/workspace/page-layout"
import { FileList, FileRow, formatFileSize, InspectorNote, InspectorSection, RowAction, SelectField, SettingNote, TextField, ToolAction, ToolAlert, ToolColumns, ToolPanel, ToolProgress, ToolResult } from "@/components/workspace/tool-kit"
import { compileLatex, type EngineProgress, type LatexEngineName } from "@/lib/document-runtime/convert/latex"
import { downloadPdfArtifact } from "@/lib/document-runtime/exports/download"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { useToolMemory } from "@/lib/workspace/tool-memory"

import { ENGINE_OPTIONS, engineFor, type EngineChoice } from "../model/engine"
import { parseTexLog, type TexReport } from "../model/tex-log"
import { DEFAULT_TEMPLATE, LATEX_TEMPLATES } from "../model/templates"
import { LatexSourceEditor, type LatexEditorHandle } from "./latex-source-editor"

type ProjectFile = { name: string; bytes: Uint8Array }
type Output = { blob: Blob; fileName: string; seconds: number; compiledAt: number }

const MAX_FILE_BYTES = 10 * 1024 * 1024
const MAX_PROJECT_BYTES = 25 * 1024 * 1024
/** Files TeX can use beside main.tex: pictures, bibliographies, styles and more .tex files. */
const PROJECT_EXTENSIONS = ["png", "jpg", "jpeg", "pdf", "bib", "bst", "sty", "cls", "tex", "txt", "csv", "dat", "otf", "ttf", "def", "cfg", "clo", "fd", "bbx", "cbx", "ist"]
const SOURCE_EXTENSIONS = ["tex", "ltx", "latex"]
const MAIN = "main.tex"

const extensionOf = (name: string) => name.split(".").pop()?.toLowerCase() ?? ""
const stemOf = (name: string) => name.replace(/\.[^.]+$/, "").trim()
const safeStem = (name: string) => stemOf(name).replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "-").slice(0, 120) || "document"

export function LatexEditorPage({ route }: { route: WorkspaceRoute }) {
  const [source, setSource] = useToolMemory("latex-editor:source", DEFAULT_TEMPLATE.source)
  const [templateId, setTemplateId] = useToolMemory("latex-editor:template", DEFAULT_TEMPLATE.id)
  const [name, setName] = useToolMemory("latex-editor:name", "resume")
  const [files, setFiles] = useToolMemory<ProjectFile[]>("latex-editor:files", [])
  const [output, setOutput] = useToolMemory<Output | null>("latex-editor:output", null)
  const [engineChoice, setEngineChoice] = useToolMemory<EngineChoice>("latex-editor:engine", "auto")
  const [report, setReport] = React.useState<TexReport | null>(null)
  const [compiledSource, setCompiledSource] = React.useState<string | null>(null)
  const [phase, setPhase] = React.useState<"idle" | "loading" | "compiling" | "word">("idle")
  const [progress, setProgress] = React.useState<EngineProgress | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const editorRef = React.useRef<LatexEditorHandle>(null)
  const sourceInputRef = React.useRef<HTMLInputElement>(null)
  const filesInputRef = React.useRef<HTMLInputElement>(null)
  const enginesReady = React.useRef(new Set<LatexEngineName>())
  const [loadingEngine, setLoadingEngine] = React.useState<LatexEngineName>("pdflatex")
  const busy = phase !== "idle"
  const helpId = React.useId()

  const compile = React.useCallback(async () => {
    if (busy || !source.trim()) return
    const engine = engineFor(source, engineChoice)
    setLoadingEngine(engine)
    setPhase(enginesReady.current.has(engine) ? "compiling" : "loading")
    setError(null)
    const started = performance.now()
    try {
      const result = await compileLatex([{ path: MAIN, contents: source }, ...files.map((file) => ({ path: file.name, contents: file.bytes }))], MAIN, { engine, onProgress: setProgress })
      enginesReady.current.add(engine)
      const parsed = parseTexLog(result.log, source)
      setReport(parsed)
      setCompiledSource(source)
      if (result.pdf) {
        setOutput({ blob: new Blob([result.pdf as Uint8Array<ArrayBuffer>], { type: "application/pdf" }), fileName: `${safeStem(name)}.pdf`, seconds: (performance.now() - started) / 1000, compiledAt: Date.now() })
      } else if (!parsed.errors.length) {
        // No PDF and no "! " error: show the end of what TeX said.
        setError(`No PDF was made. TeX said: ${result.log.trim().split("\n").slice(-6).join(" ").slice(0, 400) || "nothing"}`)
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The document couldn’t be compiled.")
    } finally {
      setPhase("idle")
      setProgress(null)
    }
  }, [busy, engineChoice, files, name, source, setOutput])

  function loadTemplate(id: string) {
    const template = LATEX_TEMPLATES.find((item) => item.id === id)
    if (!template) return
    const previous = { source, name }
    setTemplateId(id)
    setSource(template.source)
    setName(id === "blank" ? "document" : id)
    setReport(null)
    if (previous.source.trim() && previous.source !== template.source && !LATEX_TEMPLATES.some((item) => item.source === previous.source)) {
      toast(`Loaded the ${template.name} template`, { action: { label: "Undo", onClick: () => { setSource(previous.source); setName(previous.name) } } })
    }
  }

  async function openSource(file: File) {
    if (file.size > MAX_FILE_BYTES) return setError(`“${file.name}” is over 10 MB. Open a .tex file.`)
    const head = new Uint8Array(await file.slice(0, 8192).arrayBuffer())
    if (head.includes(0)) return setError(`“${file.name}” isn’t a text file. Open a .tex file.`)
    setError(null)
    setReport(null)
    setSource(await file.text())
    setName(safeStem(file.name))
  }

  async function addFiles(list: FileList | File[]) {
    const incoming = [...list]
    const sources = incoming.filter((file) => SOURCE_EXTENSIONS.includes(extensionOf(file.name)))
    // One .tex file dropped on its own replaces the source; with other files it joins the project.
    if (sources.length === 1 && incoming.length === 1) return openSource(sources[0])
    const rejected = incoming.filter((file) => !PROJECT_EXTENSIONS.includes(extensionOf(file.name)))
    const accepted = incoming.filter((file) => PROJECT_EXTENSIONS.includes(extensionOf(file.name)) && file.size <= MAX_FILE_BYTES && file.name !== MAIN)
    const next = [...files.filter((file) => !accepted.some((added) => added.name === file.name))]
    for (const file of accepted) next.push({ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) })
    if (next.reduce((sum, file) => sum + file.bytes.length, 0) > MAX_PROJECT_BYTES) return setError("Added files can be 25 MB in all. Remove some, or make pictures smaller.")
    setFiles(next)
    setError(rejected.length ? `Not added: ${rejected.map((file) => file.name).join(", ")}. Add PNG, JPG or PDF pictures, .bib, .sty, .cls, .tex or font files.` : incoming.some((file) => file.size > MAX_FILE_BYTES) ? "Files over 10 MB weren’t added." : null)
  }

  async function downloadWord() {
    if (!output || busy) return
    setPhase("word")
    setError(null)
    try {
      const [{ readPdfPageTexts }, { blocksOf, bodyFontSize }, { writeDocx }] = await Promise.all([
        import("@/lib/document-runtime/convert/pdf-pages"),
        import("@/lib/document-runtime/text/layout"),
        import("@/lib/document-runtime/writers/docx"),
      ])
      const pages = await readPdfPageTexts(output.blob)
      const body = bodyFontSize(pages)
      downloadPdfArtifact(await writeDocx(pages.map((page) => blocksOf(page, body)), safeStem(name)), `${safeStem(name)}.docx`)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The Word file couldn’t be made.")
    } finally {
      setPhase("idle")
    }
  }

  const stale = output && compiledSource !== null && compiledSource !== source
  const errorLines = React.useMemo(() => (compiledSource === source ? report?.errors.flatMap((item) => (item.line ? [item.line] : [])) ?? [] : []), [compiledSource, report, source])
  const percent = progress && progress.total ? (progress.loaded / progress.total) * 100 : null
  const preview = React.useMemo(() => (output ? { key: String(output.compiledAt), blob: output.blob, title: output.fileName, expectedPageCount: 1 } : null), [output])

  return (
    <ToolPage eyebrow={route.section} title={route.title} description={route.description} wide>
      <input ref={sourceInputRef} type="file" className="sr-only" tabIndex={-1} aria-label="Open a .tex file" accept=".tex,.ltx,.latex,text/x-tex" onChange={(event) => { const file = event.target.files?.[0]; if (file) void openSource(file); event.target.value = "" }} />
      <input ref={filesInputRef} type="file" multiple className="sr-only" tabIndex={-1} aria-label="Add pictures, .bib or .sty files" accept={PROJECT_EXTENSIONS.map((extension) => `.${extension}`).join(",")} onChange={(event) => { if (event.target.files) void addFiles(event.target.files); event.target.value = "" }} />
      <ToolColumns inspector={
        <InspectorPanel>
          <InspectorHeader icon={<FileCode2 aria-hidden="true" />} eyebrow="TeX Live 2026" title="Compile" />
          <InspectorSection>
            <SelectField label="Start from a template" value={templateId} onChange={(event) => loadTemplate(event.target.value)} options={LATEX_TEMPLATES.map((template) => ({ value: template.id, label: template.name }))} hint={LATEX_TEMPLATES.find((template) => template.id === templateId)?.description} />
            <SelectField className="mt-4" label="Engine" value={engineChoice} onChange={(event) => setEngineChoice(event.target.value as EngineChoice)} options={ENGINE_OPTIONS}
              hint={engineChoice === "auto" ? `Using ${engineFor(source, "auto") === "xelatex" ? "XeLaTeX, for fontspec" : "pdfLaTeX"}. XeLaTeX is picked when the document loads fontspec, polyglossia or unicode-math.` : engineChoice === "xelatex" ? "For system fonts and any script, such as Hindi. Its first compile downloads about 27 MB more." : "The standard engine. Fastest, and what most templates expect."} />
            <TextField className="mt-4" label="File name" value={name} onChange={(event) => setName(event.target.value)} maxLength={120} placeholder="document" />
          </InspectorSection>
          <ToolAction onClick={() => void compile()} disabled={busy || !source.trim()} busy={phase === "loading" || phase === "compiling"} busyLabel={phase === "loading" ? "Loading LaTeX…" : "Compiling…"} icon={<FileCode2 className="size-4" aria-hidden="true" />}>Compile PDF</ToolAction>
          <p className="mt-2 text-center text-[11px] text-muted-foreground">or press Ctrl+Enter in the editor</p>
          {phase === "loading" && <ToolProgress label={loadingEngine === "xelatex" ? "Downloading XeLaTeX and its fonts (about 27 MB more than pdfLaTeX, only the first time)" : "Downloading the LaTeX engine (about 41 MB, only the first time)"} percent={percent} note={progress?.total ? `${formatFileSize(progress.loaded)} of ${formatFileSize(progress.total)}` : undefined} />}
          {error && <ToolAlert>{error}</ToolAlert>}
          {report && report.errors.length > 0 && compiledSource === source && (
            <ToolAlert title={`${report.errors.length} error${report.errors.length === 1 ? "" : "s"}${output ? " · showing the last PDF that compiled" : ""}`}>
              <ul className="mt-1 space-y-2.5">
                {report.errors.slice(0, 8).map((item, index) => (
                  <li key={index} className="text-[11px]/[16px]">
                    {item.line ? <button type="button" className="font-semibold underline underline-offset-2" onClick={() => editorRef.current?.goToLine(item.line!)}>Line {item.line}</button> : <span className="font-semibold">In a package</span>}
                    {": "}<span className="[overflow-wrap:anywhere]">{item.message}</span>
                    {item.excerpt && <code className="mt-1 block truncate rounded bg-background/60 px-1.5 py-0.5 font-mono text-[10.5px]">{item.excerpt}</code>}
                    {item.hint && <span className="mt-1 block text-muted-foreground">{item.hint}</span>}
                  </li>
                ))}
              </ul>
            </ToolAlert>
          )}
          {output && (!report || !report.errors.length || compiledSource !== source) && (
            <ToolResult
              title={stale ? "Your edits aren’t compiled yet" : "Compiled"}
              detail={stale ? "Press Compile PDF to update the preview." : `${output.seconds.toFixed(1)} s${report?.warnings.length ? ` · ${report.warnings.length} warning${report.warnings.length === 1 ? "" : "s"}` : ""}`}
              fileName={output.fileName}
              size={output.blob.size}
              onDownload={() => downloadPdfArtifact(output.blob, output.fileName)}
              downloadLabel="Download PDF"
            >
              <div className="mt-2 flex flex-wrap gap-2">
                <ActionButton tone="secondary" size="sm" className="flex-1" onClick={() => downloadPdfArtifact(new Blob([source], { type: "application/x-tex" }), `${safeStem(name)}.tex`)}>Save .tex</ActionButton>
                <ActionButton tone="secondary" size="sm" className="flex-1" disabled={busy} onClick={() => void downloadWord()}>{phase === "word" ? "Making Word…" : "Word (.docx)"}</ActionButton>
              </div>
              <p className="mt-2 text-[11px] leading-4 text-muted-foreground">The Word copy keeps the text and headings, not maths, tables or layout.</p>
            </ToolResult>
          )}
          {report && report.warnings.length > 0 && compiledSource === source && (
            <details className="mt-4 text-[11px]/[16px] text-muted-foreground">
              <summary className="cursor-pointer font-medium text-foreground">{report.warnings.length} warning{report.warnings.length === 1 ? "" : "s"}</summary>
              <ul className="mt-2 space-y-1.5">{report.warnings.slice(0, 20).map((item, index) => <li key={index} className="[overflow-wrap:anywhere]">{item.line ? `Line ${item.line}: ` : ""}{item.message}</li>)}</ul>
            </details>
          )}
          <SettingNote>pdfLaTeX or XeLaTeX with TeX Live’s packages (fetched the first time a document uses them), BibTeX, Biber and makeindex. For a font that isn’t in TeX Live, add its .otf or .ttf file and use XeLaTeX. LuaLaTeX and shell escape (minted) aren’t supported.</SettingNote>
          <InspectorNote>Your document is compiled in this tab. Nothing is uploaded.</InspectorNote>
        </InspectorPanel>
      }>
        <div className="grid min-w-0 gap-5 @6xl:grid-cols-2">
          <ToolPanel
            id="latex-source-heading"
            title="LaTeX source"
            description={<span id={helpId}>Ctrl+Enter compiles. Tab indents; press Esc first to move on with Tab.</span>}
            actions={<>
              <ActionButton tone="secondary" size="md" onClick={() => sourceInputRef.current?.click()}><FileUp className="size-4" aria-hidden="true" /> Open .tex</ActionButton>
              <ActionButton tone="secondary" size="md" onClick={() => filesInputRef.current?.click()}><FilePlus2 className="size-4" aria-hidden="true" /> Add files</ActionButton>
            </>}
            onDragOver={(event) => { if (event.dataTransfer.types.includes("Files")) event.preventDefault() }}
            onDrop={(event) => { if (event.dataTransfer.files.length) { event.preventDefault(); void addFiles(event.dataTransfer.files) } }}
          >
            <LatexSourceEditor ref={editorRef} value={source} onChange={(next) => setSource(next)} onCompile={() => void compile()} errorLines={errorLines} label="LaTeX source" describedBy={helpId} />
            {files.length > 0 && (
              <FileList className="mt-4" aria-label="Files beside main.tex">
                {files.map((file) => (
                  <FileRow key={file.name} name={file.name} detail={`${formatFileSize(file.bytes.length)} · use it as ${/\.(png|jpe?g|pdf)$/i.test(file.name) ? `\\includegraphics{${file.name}}` : /\.bib$/i.test(file.name) ? `\\bibliography{${stemOf(file.name)}}` : /\.(sty|cls)$/i.test(file.name) ? `\\usepackage{${stemOf(file.name)}}` : `\\input{${file.name}}`}`}
                    actions={<RowAction label={`Remove ${file.name}`} tone="danger" onClick={() => setFiles(files.filter((item) => item.name !== file.name))}><Trash2 aria-hidden="true" /></RowAction>} />
                ))}
              </FileList>
            )}
          </ToolPanel>
          {preview ? <PdfPreview source={preview} description={`${preview.title}${stale ? " · out of date" : ""}`} /> : (
            <ToolPanel title="PDF preview" description="Your compiled document appears here.">
              <div className="flex h-[560px] flex-col items-center justify-center gap-2 px-6 text-center text-muted-foreground">
                <FileCode2 className="size-8" aria-hidden="true" />
                <p className="text-[13px]/[18px] font-medium text-foreground">Press Compile PDF</p>
                <p className="max-w-xs text-[12px] leading-5">The first compile downloads the LaTeX engine (about 41 MB). Your browser keeps it for next time.</p>
              </div>
            </ToolPanel>
          )}
        </div>
      </ToolColumns>
    </ToolPage>
  )
}
