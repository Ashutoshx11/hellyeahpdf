"use client"

import * as React from "react"
import { ArrowRightToLine, Download, FileCode2, FilePlus2, FileText, FileUp, ListTree, Play, Plus, Trash2, X } from "lucide-react"
import { PiSpinnerGap } from "react-icons/pi"
import { toast } from "sonner"

import { ActionButton } from "@/components/ui/action-button"
import { InspectorHeader, InspectorPanel, ToolPage } from "@/components/workspace/page-layout"
import { FileList, FileRow, formatFileSize, InspectorNote, InspectorSection, RowAction, SelectField, SettingNote, TextField, ToggleField, ToolAction, ToolAlert, ToolProgress, ToolResult } from "@/components/workspace/tool-kit"
import { compileLatex, type EngineProgress, type LatexEngineName } from "@/lib/document-runtime/convert/latex"
import { downloadPdfArtifact } from "@/lib/document-runtime/exports/download"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { useToolMemory } from "@/lib/workspace/tool-memory"

import { ENGINE_OPTIONS, engineFor, type EngineChoice } from "../model/engine"
import { bibEntriesOf, definedCommandsOf, definedEnvironmentsOf, labelsOf, outlineOf, wordCountOf } from "../model/outline"
import { addProjectFiles, bytesOf, cleanPath, extensionOf, isTextPath, looksLikeText, MAIN, MAX_FILE_BYTES, projectFromFiles, safeStem, textOf, usageOf, type ProjectFile } from "../model/project"
import { parseSyncTex, pdfAt, projectPathOf, sourceAt, unzipSyncTex, type SyncTex } from "../model/synctex"
import { parseTexLog, type TexProblem, type TexReport } from "../model/tex-log"
import { DEFAULT_TEMPLATE, LATEX_TEMPLATES } from "../model/templates"
import { LatexCodeEditor, type CompletionSources, type EditorProblem, type LatexCodeEditorHandle } from "./latex-code-editor"
import { LatexPdfView, type PdfHighlight, type PdfPoint } from "./latex-pdf-view"

type Output = { blob: Blob; fileName: string; seconds: number; compiledAt: number }
type Project = { source: string; files: ProjectFile[]; name: string }

/** Wait this long after the last keystroke before compiling on its own. */
const AUTO_COMPILE_DELAY = 1200
const SOURCE_EXTENSIONS = ["tex", "ltx", "latex"]
const OPEN_ACCEPT = ".tex,.ltx,.latex,.zip,.bib,.bst,.sty,.cls,.def,.cfg,.clo,.fd,.bbx,.cbx,.lbx,.ist,.txt,.csv,.dat,.md,.tikz,.png,.jpg,.jpeg,.pdf,.otf,.ttf"

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`

async function readZip(file: File): Promise<ProjectFile[]> {
  const { default: JSZip } = await import("jszip")
  const zip = await JSZip.loadAsync(file)
  const entries = Object.values(zip.files).filter((entry) => !entry.dir)
  if (entries.length > 2000) throw new Error("This ZIP holds over 2,000 files. Zip only the project’s folder.")
  return Promise.all(entries.map(async (entry) => ({ name: entry.name, bytes: await entry.async("uint8array") })))
}

export function LatexEditorPage({ route }: { route: WorkspaceRoute }) {
  const [source, setSource] = useToolMemory("latex-editor:source", DEFAULT_TEMPLATE.source)
  const [templateId, setTemplateId] = useToolMemory("latex-editor:template", DEFAULT_TEMPLATE.id)
  const [name, setName] = useToolMemory("latex-editor:name", "resume")
  const [files, setFiles] = useToolMemory<ProjectFile[]>("latex-editor:files", [])
  const [output, setOutput] = useToolMemory<Output | null>("latex-editor:output", null)
  const [engineChoice, setEngineChoice] = useToolMemory<EngineChoice>("latex-editor:engine", "auto")
  const [autoCompile, setAutoCompile] = useToolMemory("latex-editor:auto-compile", true)
  const [active, setActive] = useToolMemory("latex-editor:active", MAIN)
  const [report, setReport] = React.useState<TexReport | null>(null)
  const [sync, setSync] = React.useState<SyncTex | null>(null)
  const [highlight, setHighlight] = React.useState<PdfHighlight | null>(null)
  const [jump, setJump] = React.useState<{ line: number; key: number } | null>(null)
  // Every edit bumps the revision; the PDF is current when it was compiled from the latest one.
  const [revision, setRevision] = React.useState(0)
  const [compiledRevision, setCompiledRevision] = React.useState<number | null>(null)
  const [phase, setPhase] = React.useState<"idle" | "loading" | "compiling" | "word" | "reading">("idle")
  const [progress, setProgress] = React.useState<EngineProgress | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [newFileName, setNewFileName] = React.useState<string | null>(null)
  const editorRef = React.useRef<LatexCodeEditorHandle>(null)
  const openInputRef = React.useRef<HTMLInputElement>(null)
  const addInputRef = React.useRef<HTMLInputElement>(null)
  const [readyEngines, setReadyEngines] = React.useState<LatexEngineName[]>([])
  const queued = React.useRef(false)
  const [loadingEngine, setLoadingEngine] = React.useState<LatexEngineName>("pdflatex")
  const compiling = phase === "loading" || phase === "compiling"
  const busy = phase !== "idle"
  const helpId = React.useId()

  // The project's text files, decoded once per change; main.tex is the editor's source.
  const texts = React.useMemo(() => {
    const result: Record<string, string> = { [MAIN]: source }
    for (const file of files) if (isTextPath(file.name) && looksLikeText(file.bytes)) result[file.name] = textOf(file)
    return result
  }, [files, source])
  const textPaths = React.useMemo(() => [MAIN, ...Object.keys(texts).filter((path) => path !== MAIN)], [texts])
  const activePath = texts[active] !== undefined ? active : MAIN
  const texSources = React.useMemo(() => Object.entries(texts).filter(([path]) => /\.(tex|ltx|latex|sty|cls)$/i.test(path)).map(([, text]) => text), [texts])
  const engine = engineFor(texSources.join("\n"), engineChoice)

  const edited = () => setRevision((value) => value + 1)
  const changeText = React.useCallback((path: string, text: string) => {
    if (path === MAIN) setSource(text)
    else setFiles((current) => current.map((file) => (file.name === path ? { name: file.name, bytes: bytesOf(text) } : file)))
    setRevision((value) => value + 1)
  }, [setFiles, setSource])

  const compileRef = React.useRef<() => Promise<void>>(async () => {})
  const compile = React.useCallback(async () => {
    if (compiling) { queued.current = true; return }
    if (!source.trim()) return
    queued.current = false
    setLoadingEngine(engine)
    setPhase(readyEngines.includes(engine) ? "compiling" : "loading")
    setError(null)
    const started = performance.now()
    const compiledAt = revision
    try {
      const result = await compileLatex([{ path: MAIN, contents: source }, ...files.map((file) => ({ path: file.name, contents: file.bytes }))], MAIN, { engine, onProgress: setProgress })
      setReadyEngines((list) => (list.includes(engine) ? list : [...list, engine]))
      const parsed = parseTexLog(result.log, texts, MAIN)
      setReport(parsed)
      setCompiledRevision(compiledAt)
      if (result.pdf) {
        setOutput({ blob: new Blob([result.pdf as Uint8Array<ArrayBuffer>], { type: "application/pdf" }), fileName: `${safeStem(name)}.pdf`, seconds: (performance.now() - started) / 1000, compiledAt: Date.now() })
        setSync(result.synctex ? parseSyncTex(await unzipSyncTex(result.synctex), projectPathOf) : null)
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
  }, [compiling, engine, files, name, readyEngines, revision, setOutput, source, texts])
  React.useEffect(() => { compileRef.current = compile }, [compile])
  const requestCompile = React.useCallback(() => void compileRef.current(), [])

  // An edit made while compiling compiles again once that finishes.
  React.useEffect(() => {
    if (phase === "idle" && queued.current) { queued.current = false; void compileRef.current() }
  }, [phase])

  // Compile on its own a moment after edits, once the engine has loaded (so it never starts the big download unasked).
  React.useEffect(() => {
    if (!autoCompile || busy || compiledRevision === null || compiledRevision === revision || !readyEngines.includes(engine)) return
    const timer = setTimeout(() => void compileRef.current(), AUTO_COMPILE_DELAY)
    return () => clearTimeout(timer)
  }, [autoCompile, busy, compiledRevision, engine, readyEngines, revision])

  // Jump to a line once the right file is open in the editor.
  React.useEffect(() => {
    if (jump) editorRef.current?.goToLine(jump.line)
  }, [jump, activePath])

  function openAt(file: string, line?: number) {
    if (texts[file] === undefined) return
    setActive(file)
    if (line) setJump((previous) => ({ line, key: (previous?.key ?? 0) + 1 }))
  }

  function replaceProject(next: Project, message: string) {
    const previous: Project = { source, files, name }
    setSource(next.source)
    setFiles(next.files)
    setName(next.name)
    setActive(MAIN)
    setReport(null)
    setSync(null)
    edited()
    const changed = previous.source.trim() && previous.source !== next.source && !LATEX_TEMPLATES.some((item) => item.source === previous.source)
    if (changed || previous.files.length) {
      toast(message, { action: { label: "Undo", onClick: () => { setSource(previous.source); setFiles(previous.files); setName(previous.name); setActive(MAIN); edited() } } })
    }
  }

  function loadTemplate(id: string) {
    const template = LATEX_TEMPLATES.find((item) => item.id === id)
    if (!template) return
    setTemplateId(id)
    replaceProject({ source: template.source, files: [], name: id === "blank" ? "document" : id }, `Loaded the ${template.name} template`)
  }

  function reportRejected(rejected: Array<{ name: string; reason: string }>) {
    if (!rejected.length) return setError(null)
    const shown = rejected.slice(0, 4).map((item) => `${item.name} (${item.reason})`).join(", ")
    setError(`Not added: ${shown}${rejected.length > 4 ? ` and ${rejected.length - 4} more` : ""}.`)
  }

  /** Opens a project: a ZIP (such as an Overleaf download) or a .tex file replaces it; other files join it. */
  async function openFiles(list: FileList | File[], mode: "open" | "add") {
    const incoming = [...list]
    if (!incoming.length) return
    setPhase("reading")
    try {
      const zips = incoming.filter((file) => extensionOf(file.name) === "zip")
      if (zips.length) {
        if (zips[0].size > 100 * 1024 * 1024) return setError(`“${zips[0].name}” is over 100 MB.`)
        const project = projectFromFiles(await readZip(zips[0]))
        if (!project) return setError(`“${zips[0].name}” has no .tex file with \\documentclass, so there’s nothing to compile.`)
        replaceProject({ source: project.source, files: project.files, name: project.name }, `Opened ${zips[0].name}`)
        return reportRejected(project.rejected)
      }
      const read = await Promise.all(incoming.filter((file) => file.size <= MAX_FILE_BYTES).map(async (file) => ({ name: file.webkitRelativePath || file.name, bytes: new Uint8Array(await file.arrayBuffer()) })))
      const tooBig = incoming.filter((file) => file.size > MAX_FILE_BYTES).map((file) => ({ name: file.name, reason: "over 10 MB" }))
      // A document (a .tex with \documentclass) opened on its own replaces main.tex; anything else joins the project.
      const documents = read.filter((file) => SOURCE_EXTENSIONS.includes(extensionOf(file.name)) && looksLikeText(file.bytes) && /^[^%\n]*\\documentclass/m.test(textOf(file)))
      if (mode === "open" && documents.length === 1) {
        const others = read.filter((file) => file !== documents[0])
        const { files: added, rejected } = addProjectFiles(read.length > 1 ? [] : files, others)
        replaceProject({ source: textOf(documents[0]), files: read.length > 1 ? added : files, name: safeStem(documents[0].name) }, `Opened ${documents[0].name}`)
        return reportRejected([...tooBig, ...rejected])
      }
      const { files: next, rejected } = addProjectFiles(files, read)
      setFiles(next)
      edited()
      const firstText = read.map((file) => cleanPath(file.name)).find((path) => next.some((file) => file.name === path) && isTextPath(path))
      if (firstText) setActive(firstText)
      reportRejected([...tooBig, ...rejected])
    } catch (caught) {
      setError(caught instanceof Error ? `That couldn’t be opened: ${caught.message}` : "That couldn’t be opened.")
    } finally {
      setPhase("idle")
    }
  }

  function createFile(raw: string) {
    let path = cleanPath(raw.trim())
    if (path && !path.includes(".")) path = `${path}.tex`
    if (!path) return setNewFileName(null)
    if (!isTextPath(path)) return setError(`“${path}” isn’t a text file TeX uses. Name it .tex, .bib, .sty or .cls, for example.`)
    if (texts[path] !== undefined || files.some((file) => file.name === path)) return setError(`There’s already a file called ${path}.`)
    const starter = extensionOf(path) === "tex" ? `% ${path}: include it from main.tex with \\input{${path.replace(/\.tex$/, "")}}\n\n` : ""
    setFiles([...files, { name: path, bytes: bytesOf(starter) }].sort((a, b) => a.name.localeCompare(b.name)))
    setActive(path)
    setNewFileName(null)
    setError(null)
    edited()
  }

  function removeFile(path: string) {
    const removed = files.find((file) => file.name === path)
    if (!removed) return
    setFiles(files.filter((file) => file.name !== path))
    if (activePath === path) setActive(MAIN)
    edited()
    toast(`Removed ${path}`, { action: { label: "Undo", onClick: () => { setFiles((current) => [...current.filter((file) => file.name !== path), removed].sort((a, b) => a.name.localeCompare(b.name))); edited() } } })
  }

  async function downloadProject() {
    const { default: JSZip } = await import("jszip")
    const zip = new JSZip()
    zip.file(MAIN, source)
    for (const file of files) zip.file(file.name, file.bytes)
    downloadPdfArtifact(await zip.generateAsync({ type: "blob", compression: "DEFLATE" }), `${safeStem(name)}.zip`)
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

  // SyncTeX: the PDF place for the cursor's line, and the source line for a double-clicked place in the PDF.
  function findInPdf() {
    if (!sync) return
    const boxes = pdfAt(sync, activePath, editorRef.current?.cursorLine() ?? 1)
    if (boxes?.length) setHighlight((previous) => ({ boxes, key: (previous?.key ?? 0) + 1 }))
    else toast("That line isn’t in the PDF. Compile first, or move to a line with text.")
  }
  const onPagePoint = React.useCallback((point: PdfPoint) => {
    if (!sync) return
    const place = sourceAt(sync, point.page, point.x, point.y)
    if (place && texts[place.file] !== undefined) { setActive(place.file); setJump((previous) => ({ line: place.line, key: (previous?.key ?? 0) + 1 })) }
  }, [setActive, sync, texts])

  const stale = output !== null && compiledRevision !== null && compiledRevision !== revision
  const problemsByFile = React.useMemo(() => {
    const map = new Map<string, EditorProblem[]>()
    const add = (item: TexProblem, severity: EditorProblem["severity"]) => {
      if (!item.file || !item.line) return
      map.set(item.file, [...(map.get(item.file) ?? []), { line: item.line, message: [item.message, item.hint].filter(Boolean).join("\n"), severity }])
    }
    report?.errors.forEach((item) => add(item, "error"))
    report?.warnings.forEach((item) => add(item, "warning"))
    return map
  }, [report])
  const noProblems = React.useMemo<EditorProblem[]>(() => [], [])
  const problems = problemsByFile.get(activePath) ?? noProblems

  const completions = React.useMemo<CompletionSources>(() => {
    const bibs = Object.entries(texts).filter(([path]) => path.endsWith(".bib")).map(([, text]) => text)
    return {
      labels: labelsOf(texSources),
      bibEntries: bibEntriesOf(bibs),
      files: files.map((file) => file.name),
      commands: definedCommandsOf(texSources),
      environments: definedEnvironmentsOf(texSources),
    }
  }, [files, texSources, texts])

  const outline = React.useMemo(() => textPaths.filter((path) => /\.(tex|ltx|latex)$/i.test(path)).flatMap((path) => outlineOf(texts[path]).map((item) => ({ ...item, file: path }))), [textPaths, texts])
  const words = React.useMemo(() => Object.entries(texts).filter(([path]) => /\.(tex|ltx|latex)$/i.test(path)).reduce((sum, [path, text]) => sum + (path === MAIN ? wordCountOf(text) : wordCountOf(`\\begin{document}${text}`)), 0), [texts])
  const percent = progress && progress.total ? (progress.loaded / progress.total) * 100 : null

  const problemLink = (item: TexProblem) => item.line && item.file
    ? <button type="button" className="font-semibold underline underline-offset-2" onClick={() => openAt(item.file!, item.line)}>{item.file === MAIN ? "Line" : `${item.file}, line`} {item.line}</button>
    : null

  return (
    <ToolPage eyebrow={route.section} title={route.title} description={route.description} wide>
      <input ref={openInputRef} type="file" multiple className="sr-only" tabIndex={-1} aria-label="Open a .tex file or a project ZIP" accept={OPEN_ACCEPT} onChange={(event) => { if (event.target.files) void openFiles(event.target.files, "open"); event.target.value = "" }} />
      <input ref={addInputRef} type="file" multiple className="sr-only" tabIndex={-1} aria-label="Add pictures, .bib, .sty or more .tex files" accept={OPEN_ACCEPT} onChange={(event) => { if (event.target.files) void openFiles(event.target.files, "add"); event.target.value = "" }} />
      <section className="placeholder-panel mt-8 flex min-w-0 flex-col overflow-hidden rounded-3xl" aria-label="LaTeX project" aria-busy={compiling || undefined}
        onDragOver={(event) => { if (event.dataTransfer.types.includes("Files")) event.preventDefault() }}
        onDrop={(event) => { if (event.dataTransfer.files.length) { event.preventDefault(); void openFiles(event.dataTransfer.files, "open") } }}>
        <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2">
          <div role="tablist" aria-label="Open file" className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto [scrollbar-width:thin]">
            {textPaths.map((path) => {
              const count = problemsByFile.get(path)?.filter((item) => item.severity === "error").length ?? 0
              return (
                <button key={path} type="button" role="tab" aria-selected={path === activePath} onClick={() => setActive(path)}
                  className={`flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[12px]/[16px] outline-none focus-visible:ring-2 focus-visible:ring-ring ${path === activePath ? "bg-muted font-medium text-foreground" : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"}`}>
                  <FileText className="size-3.5" aria-hidden="true" />{path}
                  {count > 0 && <span className="rounded-full bg-destructive px-1.5 text-[10px]/[14px] font-semibold text-white" aria-label={plural(count, "error")}>{count}</span>}
                </button>
              )
            })}
            {newFileName !== null ? (
              <form className="flex shrink-0 items-center gap-1" onSubmit={(event) => { event.preventDefault(); createFile(newFileName) }}>
                <input autoFocus value={newFileName} onChange={(event) => setNewFileName(event.target.value)} onKeyDown={(event) => { if (event.key === "Escape") setNewFileName(null) }} onBlur={() => { if (!newFileName.trim()) setNewFileName(null) }}
                  aria-label="New file name" placeholder="chapters/intro.tex" className="h-7 w-44 rounded-md border border-border bg-background px-2 font-mono text-[12px] outline-none focus-visible:ring-2 focus-visible:ring-ring" />
                <button type="submit" className="rounded-md px-2 py-1 text-[12px] font-medium hover:bg-muted">Create</button>
                <button type="button" className="rounded-md p-1 text-muted-foreground hover:bg-muted" aria-label="Cancel" onClick={() => setNewFileName(null)}><X className="size-3.5" aria-hidden="true" /></button>
              </form>
            ) : (
              <button type="button" className="shrink-0 rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground" aria-label="New file" title="New file" onClick={() => setNewFileName("")}><Plus className="size-4" aria-hidden="true" /></button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <ActionButton tone="secondary" size="sm" onClick={() => openInputRef.current?.click()} disabled={busy}><FileUp className="size-4" aria-hidden="true" /> Open</ActionButton>
            <ActionButton tone="secondary" size="sm" onClick={() => addInputRef.current?.click()} disabled={busy}><FilePlus2 className="size-4" aria-hidden="true" /> Add files</ActionButton>
            <ActionButton tone="secondary" size="sm" onClick={() => void downloadProject()} aria-label="Download the project as a ZIP"><Download className="size-4" aria-hidden="true" /> ZIP</ActionButton>
            <ActionButton size="sm" onClick={requestCompile} disabled={!source.trim() || phase === "reading" || phase === "word"} aria-label="Compile (Ctrl+Enter)">
              {compiling ? <PiSpinnerGap className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <Play className="size-4" aria-hidden="true" />} {compiling ? "Compiling" : "Compile"}
            </ActionButton>
          </div>
        </div>
        <div className="grid min-h-0 @4xl:h-[min(84dvh,960px)] @4xl:min-h-[560px] @4xl:grid-cols-2">
          <div className="flex h-[70dvh] min-h-[440px] min-w-0 flex-col @4xl:h-auto @4xl:min-h-0 @4xl:border-r @4xl:border-border" role="tabpanel" aria-label={activePath}>
            <div className="min-h-0 flex-1">
              <LatexCodeEditor ref={editorRef} path={activePath} value={texts[activePath] ?? ""} onChange={changeText} onCompile={requestCompile}
                problems={problems} completions={completions} label={`LaTeX source, ${activePath}`} describedBy={helpId} />
            </div>
            {report && report.errors.length > 0 && (
              <ToolAlert className="mt-0 max-h-48 shrink-0 overflow-y-auto rounded-none border-x-0 border-b-0" title={`${plural(report.errors.length, "error")}${output ? " · the PDF is from the last compile that worked" : ""}`}>
                <ul className="mt-1 space-y-2.5">
                  {report.errors.slice(0, 12).map((item, index) => (
                    <li key={index} className="text-[11px]/[16px]">
                      {problemLink(item) ?? <span className="font-semibold">In a package</span>}
                      {": "}<span className="[overflow-wrap:anywhere]">{item.message}</span>
                      {item.excerpt && <code className="mt-1 block truncate rounded bg-background/60 px-1.5 py-0.5 font-mono text-[10.5px]">{item.excerpt}</code>}
                      {item.hint && <span className="mt-1 block text-muted-foreground">{item.hint}</span>}
                    </li>
                  ))}
                </ul>
              </ToolAlert>
            )}
            <div className="flex h-9 shrink-0 items-center justify-between gap-2 border-t border-border px-3 text-[11px]/[16px] text-muted-foreground">
              <span id={helpId} className="truncate">Ctrl+Enter compiles · Ctrl+Space suggests · Ctrl+F finds · Ctrl+/ comments · Esc then Tab leaves the editor</span>
              <span className="flex shrink-0 items-center gap-3">
                <span className="tabular-nums">{plural(words, "word")}</span>
                <button type="button" className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-medium text-foreground hover:bg-muted disabled:opacity-40" disabled={!sync || stale} onClick={findInPdf} title={sync ? "Show the cursor’s line in the PDF" : "Compile first"}>
                  Find in PDF <ArrowRightToLine className="size-3.5" aria-hidden="true" />
                </button>
              </span>
            </div>
          </div>
          <div className="flex h-[80dvh] min-h-[440px] min-w-0 flex-col border-t border-border @4xl:h-auto @4xl:min-h-0 @4xl:border-t-0">
            {phase === "loading" && <ToolProgress className="m-0 border-b border-border px-3 py-2.5" label={loadingEngine === "xelatex" ? "Downloading XeLaTeX and its fonts (about 27 MB more than pdfLaTeX, only the first time)" : "Downloading the LaTeX engine (about 41 MB, only the first time)"} percent={percent} note={progress?.total ? `${formatFileSize(progress.loaded)} of ${formatFileSize(progress.total)}` : undefined} />}
            {error && <ToolAlert className="m-3 mb-0">{error}</ToolAlert>}
            <div className="min-h-0 flex-1">
              <LatexPdfView pdf={output?.blob ?? null} highlight={highlight} onPagePoint={sync && !stale ? onPagePoint : undefined}
                status={stale ? "Out of date" : undefined}
                actions={output && <button type="button" className="rounded-md p-1 hover:bg-muted hover:text-foreground" aria-label="Download the PDF" title="Download the PDF" onClick={() => downloadPdfArtifact(output.blob, output.fileName)}><Download className="size-4" aria-hidden="true" /></button>} />
            </div>
          </div>
        </div>
      </section>
      <div className="mt-5 grid items-start gap-5 @4xl:grid-cols-3">
        <InspectorPanel>
          <InspectorHeader icon={<FileCode2 aria-hidden="true" />} eyebrow="TeX Live 2026" title="Compile" />
          <InspectorSection>
            <SelectField label="Start from a template" value={templateId} onChange={(event) => loadTemplate(event.target.value)} options={LATEX_TEMPLATES.map((template) => ({ value: template.id, label: template.name }))} hint={LATEX_TEMPLATES.find((template) => template.id === templateId)?.description} />
            <SelectField label="Engine" value={engineChoice} onChange={(event) => setEngineChoice(event.target.value as EngineChoice)} options={ENGINE_OPTIONS}
              hint={engineChoice === "auto" ? `Using ${engine === "xelatex" ? "XeLaTeX, for fontspec" : "pdfLaTeX"}. XeLaTeX is picked when the document loads fontspec, polyglossia or unicode-math.` : engineChoice === "xelatex" ? "For system fonts and any script, such as Hindi. Its first compile downloads about 27 MB more." : "The standard engine. Fastest, and what most templates expect."} />
            <TextField label="File name" value={name} onChange={(event) => setName(event.target.value)} maxLength={120} placeholder="document" />
            <ToggleField label="Compile as I type" description="Updates the PDF a moment after you stop typing, once the engine has loaded." checked={autoCompile} onChange={setAutoCompile} />
          </InspectorSection>
          <ToolAction onClick={requestCompile} disabled={!source.trim() || phase === "reading" || phase === "word"} busy={compiling} busyLabel={phase === "loading" ? "Loading LaTeX…" : "Compiling…"} icon={<FileCode2 className="size-4" aria-hidden="true" />}>Compile PDF</ToolAction>
          <p className="mt-2 text-center text-[11px] text-muted-foreground">or press Ctrl+Enter or Ctrl+S in the editor</p>
        </InspectorPanel>
        <InspectorPanel>
          <InspectorHeader icon={<Download aria-hidden="true" />} eyebrow="Result" title={output ? output.fileName : "No PDF yet"} />
          {output && (!report || !report.errors.length) ? (
            <ToolResult
              title={stale ? "Your edits aren’t compiled yet" : "Compiled"}
              detail={stale ? (autoCompile && readyEngines.includes(engine) ? "Updating when you pause typing." : "Press Compile PDF to update the preview.") : `${output.seconds.toFixed(1)} s${report?.warnings.length ? ` · ${plural(report.warnings.length, "warning")}` : ""}`}
              fileName={output.fileName}
              size={output.blob.size}
              onDownload={() => downloadPdfArtifact(output.blob, output.fileName)}
              downloadLabel="Download PDF"
            >
              <div className="mt-2 flex flex-wrap gap-2">
                <ActionButton tone="secondary" size="sm" className="flex-1" onClick={() => void downloadProject()}>Project (.zip)</ActionButton>
                <ActionButton tone="secondary" size="sm" className="flex-1" disabled={busy} onClick={() => void downloadWord()}>{phase === "word" ? "Making Word…" : "Word (.docx)"}</ActionButton>
              </div>
              <p className="mt-2 text-[11px] leading-4 text-muted-foreground">The Word copy keeps the text and headings, not maths, tables or layout.</p>
            </ToolResult>
          ) : (
            <p className="mt-4 text-[12px] leading-5 text-muted-foreground">{report?.errors.length ? "Fix the errors under the editor, then compile again." : "Press Compile. The first compile downloads the LaTeX engine (about 41 MB); your browser keeps it for next time."}</p>
          )}
          {report && report.warnings.length > 0 && (
            <details className="mt-4 text-[11px]/[16px] text-muted-foreground">
              <summary className="cursor-pointer font-medium text-foreground">{plural(report.warnings.length, "warning")}</summary>
              <ul className="mt-2 max-h-60 space-y-1.5 overflow-y-auto">{report.warnings.slice(0, 50).map((item, index) => (
                <li key={index} className="[overflow-wrap:anywhere]">{problemLink(item)}{item.line && item.file ? ": " : ""}{item.message}</li>
              ))}</ul>
            </details>
          )}
          <SettingNote>pdfLaTeX or XeLaTeX with TeX Live’s packages (fetched the first time a document uses them), BibTeX, Biber and makeindex. Open an Overleaf project as a ZIP. For a font that isn’t in TeX Live, add its .otf or .ttf file and use XeLaTeX. LuaLaTeX and shell escape (minted) aren’t supported.</SettingNote>
          <InspectorNote>Your project is compiled in this tab. Nothing is uploaded.</InspectorNote>
        </InspectorPanel>
        <InspectorPanel>
          <InspectorHeader icon={<ListTree aria-hidden="true" />} eyebrow={plural(files.length + 1, "file")} title="Project" />
          {outline.length > 0 && (
            <InspectorSection title="Outline">
              <nav aria-label="Document outline">
                <ol className="max-h-72 space-y-0.5 overflow-y-auto text-[12px]/[18px]">
                  {outline.map((item, index) => (
                    <li key={index} style={{ paddingLeft: `${Math.max(0, item.level) * 12}px` }}>
                      <button type="button" className="w-full truncate rounded px-1.5 py-0.5 text-left text-muted-foreground hover:bg-muted hover:text-foreground" onClick={() => openAt(item.file, item.line)} title={`${item.file}, line ${item.line}`}>{item.title}</button>
                    </li>
                  ))}
                </ol>
              </nav>
            </InspectorSection>
          )}
          <InspectorSection title="Files">
            {files.length > 0 ? (
              <FileList aria-label="Project files">
                {files.map((file) => (
                  <FileRow key={file.name} name={file.name} detail={`${formatFileSize(file.bytes.length)} · ${usageOf(file.name)}`}
                    actions={<RowAction label={`Remove ${file.name}`} tone="danger" onClick={() => removeFile(file.name)}><Trash2 aria-hidden="true" /></RowAction>} />
                ))}
              </FileList>
            ) : (
              <p className="text-[12px] leading-5 text-muted-foreground">Only main.tex so far. Add pictures, a .bib file or chapters with Add files, or drop them on the editor.</p>
            )}
          </InspectorSection>
        </InspectorPanel>
      </div>
    </ToolPage>
  )
}
