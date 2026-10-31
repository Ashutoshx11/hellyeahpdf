"use client"

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import {
  PiArrowDown,
  PiArrowUp,
  PiCheckCircle,
  PiClipboardText,
  PiDownloadSimple,
  PiFileArrowDown,
  PiFilePdf,
  PiFolderOpen,
  PiInfo,
  PiLockKey,
  PiPackage,
  PiPlus,
  PiSealCheck,
  PiStack,
  PiTag,
  PiTrash,
  PiUploadSimple,
  PiWarningCircle,
} from "react-icons/pi"
import { toast } from "sonner"

import { SoftPillButton } from "@/components/ui/soft-pill-button"
import { documentError, validatePdfSources, type PdfJobRequest, type PdfOperationOptions, type PdfProgress } from "@/lib/document-runtime/contracts"
import { downloadPdfArtifact } from "@/lib/document-runtime/exports/download"
import { PdfWorkerClient } from "@/lib/document-runtime/jobs/worker-client"
import { inspectAndUnlock } from "@/lib/document-runtime/jobs/unlock-sources"
import { usePasswordPrompt } from "@/components/document-preview/password-prompt"
import { useToolMemory } from "@/lib/workspace/tool-memory"
import {
  GST_PORTAL_PRESETS,
  filingOperation,
  filingOutputs,
  type AnnexureMapping,
  type GstPortalPreset,
  type GstPrepInput,
  type GstPrepMode,
  type GstPrepOptions,
  type GstPrepOutput,
} from "../model/gst-filing"

const modeOptions: Array<{ value: GstPrepMode; label: string; helper: string; icon: typeof PiFilePdf }> = [
  { value: "single", label: "Single filing", helper: "Merge, select pages and fit one filing set to portal limits.", icon: PiFilePdf },
  { value: "batch", label: "Batch", helper: "Prepare several PDFs independently with one consistent preset.", icon: PiStack },
  { value: "annexure", label: "Annexures", helper: "Apply clear page-range labels to a merged filing document.", icon: PiTag },
]

const initialOptions: GstPrepOptions = {
  portal: "scn",
  pageRange: "all",
  splitOversized: true,
  addPageNumbers: false,
  labelPosition: "top-right",
  // Off by default so prepared files stay byte-identical to the sources unless the user opts in.
  compression: "lossless",
}

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / (1024 * 1024)).toFixed(bytes >= 10 * 1024 * 1024 ? 0 : 1)} MB`
}

function jobRequest(operation: PdfOperationOptions, sources: Array<{ id: string; file: File }>): PdfJobRequest {
  return { version: 1, jobId: crypto.randomUUID(), sessionId: crypto.randomUUID(), revision: 0, ...operation, sources }
}

function workerProgress(event: PdfProgress) {
  if (event.stage === "saving") return 72
  if (event.stage === "validating") return 92
  return event.total ? 6 + Math.round(((event.completed ?? 0) / event.total) * 60) : 10
}

function errorMessage(caught: unknown) {
  return caught instanceof Error && !("code" in caught) ? caught.message : documentError(caught).message
}

function Toggle({ checked, onChange, label, helper }: { checked: boolean; onChange: (checked: boolean) => void; label: string; helper: string }) {
  return (
    <button type="button" role="switch" aria-checked={checked} className="flex w-full items-start justify-between gap-4 py-3 text-left" onClick={() => onChange(!checked)}>
      <span><span className="block text-xs font-medium text-foreground">{label}</span><span className="mt-1 block text-[10px] leading-4 text-muted-foreground">{helper}</span></span>
      <span className={`mt-0.5 flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors duration-100 ${checked ? "bg-foreground" : "bg-muted-foreground/25"}`}><span className={`size-4 rounded-full bg-background shadow-sm transition-transform duration-100 ${checked ? "translate-x-4" : "translate-x-0"}`} /></span>
    </button>
  )
}

export function GstFilingPrepPage() {
  const [mode, setMode] = useToolMemory<GstPrepMode>("gst-filing-prep:mode", "single")
  const [files, setFiles] = useToolMemory<GstPrepInput[]>("gst-filing-prep:files", [])
  const [options, setOptions] = useToolMemory<GstPrepOptions>("gst-filing-prep:options", initialOptions)
  const [mappings, setMappings] = useToolMemory<AnnexureMapping[]>("gst-filing-prep:mappings", [{ id: "annexure-a", label: "Annexure A", pages: "1" }])
  const [outputs, setOutputs] = useToolMemory<GstPrepOutput[]>("gst-filing-prep:outputs", [])
  const [isReading, setIsReading] = useState(false)
  const [isProcessing, setIsProcessing] = useState(false)
  const [isDragging, setIsDragging] = useState(false)
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const clientRef = useRef<PdfWorkerClient | null>(null)
  const { ask: askPassword, dialog: passwordDialog } = usePasswordPrompt()

  useEffect(() => () => clientRef.current?.dispose(), [])

  function client() {
    if (!clientRef.current) clientRef.current = new PdfWorkerClient()
    return clientRef.current
  }

  const selectedMode = modeOptions.find((item) => item.value === mode) ?? modeOptions[0]
  const portal = GST_PORTAL_PRESETS[options.portal]
  const totalPages = files.reduce((sum, item) => sum + item.pageCount, 0)
  const totalSize = files.reduce((sum, item) => sum + item.file.size, 0)
  const oversizedSources = files.filter((item) => item.file.size > portal.maxBytes).length
  const resultReady = outputs.length > 0 && outputs.every((output) => output.withinLimit) && outputs.length <= portal.fileLimit
  const canProcess = files.length > 0 && !isReading && !isProcessing
  const outputPages = outputs.reduce((sum, output) => sum + output.pageCount, 0)
  const actionLabel = mode === "single" ? "Prepare filing set" : mode === "batch" ? (files.length ? `Prepare ${files.length} PDF${files.length === 1 ? "" : "s"}` : "Prepare batch") : "Apply annexure labels"

  const statusText = useMemo(() => {
    if (isReading) return "Reading documents…"
    if (isProcessing) return `Preparing · ${progress}%`
    if (outputs.length) return resultReady ? "Ready for portal upload" : "Review filing limits"
    if (files.length) return `${files.length} source${files.length === 1 ? "" : "s"} ready`
    return "Waiting for PDFs"
  }, [files.length, isProcessing, isReading, outputs.length, progress, resultReady])

  function updateOptions(patch: Partial<GstPrepOptions>) {
    setOptions((current) => ({ ...current, ...patch }))
    setOutputs([])
    setError(null)
  }

  function changeMode(nextMode: GstPrepMode) {
    setMode(nextMode)
    setOutputs([])
    setError(null)
    setProgress(0)
  }

  async function addFiles(fileList: FileList | File[]) {
    const incoming = Array.from(fileList)
    if (!incoming.length) return
    setIsReading(true)
    setOutputs([])
    setError(null)
    try {
      const pdfFiles = incoming.filter((file) => file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf"))
      if (pdfFiles.length !== incoming.length) throw new Error("Only PDF documents can be added here.")
      const request = jobRequest({ operation: "pdf.inspect" }, pdfFiles.map((file) => ({ id: crypto.randomUUID(), file })))
      // Check count and size limits before the worker reads any bytes.
      validatePdfSources([...files, ...request.sources])
      const worker = client()
      // Locked statements and notices are unlocked here, asking for a password only when one is needed.
      const outcome = await inspectAndUnlock((job) => worker.run(job), request.sources, askPassword)
      const inspected: GstPrepInput[] = outcome.ready
      const next = [...files, ...inspected]
      setFiles(next)
      if (outcome.unlocked.length) toast.success(`Unlocked ${outcome.unlocked.map((name) => `“${name}”`).join(", ")}`)
      if (outcome.skipped.length) toast.info(`Left out ${outcome.skipped.map((name) => `“${name}”`).join(", ")} (no password)`)
      if (outcome.failed.length) throw new Error(outcome.failed[0].error.message)
    } catch (caught) {
      setError(errorMessage(caught))
    } finally {
      setIsReading(false)
    }
  }

  function removeFile(id: string) {
    setFiles((current) => current.filter((item) => item.id !== id))
    setOutputs([])
    setError(null)
  }

  function moveFile(index: number, direction: -1 | 1) {
    setFiles((current) => {
      const target = index + direction
      if (target < 0 || target >= current.length) return current
      const reordered = [...current]
      ;[reordered[index], reordered[target]] = [reordered[target], reordered[index]]
      return reordered
    })
    setOutputs([])
  }

  async function prepare() {
    if (!canProcess) return
    setIsProcessing(true)
    setProgress(2)
    setOutputs([])
    setError(null)
    try {
      const request = jobRequest(filingOperation(mode, options, mappings), files.map(({ id, file }) => ({ id, file })))
      const result = await client().run(request, (event) => setProgress(workerProgress(event)))
      if (result.operation !== "pdf.prepare-filing") throw new Error("The PDF worker returned an unexpected result. Please retry.")
      const prepared = filingOutputs(mode, result.artifacts, result.labelledPages)
      setProgress(100)
      setOutputs(prepared)
      const allReady = prepared.every((output) => output.withinLimit) && prepared.length <= portal.fileLimit
      if (allReady) toast.success(`${prepared.length} portal-ready file${prepared.length === 1 ? "" : "s"} created`)
      else toast.warning("Prepared files need a quick limit review")
    } catch (caught) {
      setError(errorMessage(caught))
      setProgress(0)
    } finally {
      setIsProcessing(false)
    }
  }

  function downloadOne(output: GstPrepOutput) {
    try { downloadPdfArtifact(output.blob, output.fileName) } catch {
      setError("The download could not start. Please try again.")
    }
  }

  async function downloadAll() {
    if (outputs.length === 1) return downloadOne(outputs[0])
    try {
      // Packaging reuses the shared ZIP operation, which also keeps same-named parts apart.
      const sources = outputs.map((output) => ({ id: output.id, file: new File([output.blob], output.fileName, { type: "application/pdf" }) }))
      const result = await client().run(jobRequest({ operation: "pdf.zip", mode: "originals" }, sources))
      if (!("artifact" in result)) throw new Error("The PDF worker returned an unexpected result. Please retry.")
      downloadPdfArtifact(result.artifact.blob, "gst-filing-ready.zip")
    } catch (caught) {
      setError(errorMessage(caught))
    }
  }

  return (
    <div className="gst-filing-workspace min-h-full px-2 pb-2 pt-10 font-sans md:pr-3 md:pb-3 md:pl-0 md:pt-10">
      {passwordDialog}
      <div className="mx-auto isolate overflow-hidden">
        <header className="relative z-20 flex min-h-12 flex-wrap items-center gap-2 border-b border-black/10 px-3 py-2 dark:border-white/[0.07] md:px-4">
          <div className="flex min-w-0 items-center gap-2 pr-1"><PiClipboardText className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" /><h1 className="truncate text-xs font-semibold text-foreground">GST Filing Prep</h1></div>
          <span className="mx-1 hidden h-4 w-px bg-border/80 sm:block" aria-hidden="true" />
          <nav className="flex min-w-0 items-center gap-0.5" aria-label="GST preparation mode">
            {modeOptions.map((item) => { const Icon = item.icon; const active = item.value === mode; return <button type="button" key={item.value} className={`inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-[10px] font-medium transition-[background-color,color,transform] duration-75 active:scale-[0.98] ${active ? "bg-foreground text-background" : "text-muted-foreground hover:bg-muted/60 hover:text-foreground dark:hover:bg-white/[0.06]"}`} onClick={() => changeMode(item.value)}><Icon className="size-3.5" aria-hidden="true" />{item.label}</button> })}
          </nav>
          <div className="ml-auto flex items-center gap-1.5">
            <div className="hidden items-center gap-1.5 lg:flex"><PiSealCheck className="size-3.5 text-muted-foreground" aria-hidden="true" /><span className="text-[9px] font-medium text-muted-foreground">Filing limit</span></div>
            <div className="flex rounded-lg border border-border/80 p-0.5 dark:border-white/10">{(["scn", "apl"] as GstPortalPreset[]).map((preset) => <button type="button" key={preset} className={`h-7 rounded-md px-2.5 text-[9px] font-medium transition-[background-color,color] duration-75 ${options.portal === preset ? "bg-foreground text-background" : "text-muted-foreground hover:bg-muted/60 hover:text-foreground dark:hover:bg-white/[0.06]"}`} onClick={() => updateOptions({ portal: preset })}>{preset.toUpperCase()} · {GST_PORTAL_PRESETS[preset].fileLimit}×5 MB</button>)}</div>
            <span className="mx-1 hidden h-4 w-px bg-border/80 sm:block" aria-hidden="true" />
            <span className="flex items-center gap-1.5 px-1 text-[9px] text-muted-foreground" title="Files stay in this browser"><PiLockKey className="size-3.5" aria-hidden="true" /><span className="hidden xl:inline">Local only</span></span>
          </div>
        </header>

        <div className="grid lg:h-[calc(100svh-8.25rem)] lg:grid-cols-[minmax(520px,1fr)_370px]">
          <main className="min-h-0 min-w-0 overflow-y-auto border-r border-black/10 px-4 py-5 dark:border-white/[0.07] md:px-6">
            <div className="mx-auto max-w-5xl">
              <div className="mb-4 flex flex-wrap items-end justify-between gap-3 border-b border-border/70 pb-4">
                <div><div className="flex items-center gap-2"><span className="text-[10px] font-medium tabular-nums text-muted-foreground">01</span><h2 className="text-base font-semibold tracking-tight text-foreground">Documents</h2></div><p className="mt-1.5 text-xs text-muted-foreground">{selectedMode.helper}</p></div>
                {files.length ? <button type="button" className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[11px] font-medium text-muted-foreground transition-colors duration-75 hover:bg-muted hover:text-foreground" onClick={() => inputRef.current?.click()}><PiPlus className="size-3.5" aria-hidden="true" />Add PDFs</button> : null}
              </div>

              <input ref={inputRef} className="sr-only" type="file" accept="application/pdf,.pdf" multiple onChange={(event) => { if (event.target.files) void addFiles(event.target.files); event.target.value = "" }} />

              {!files.length ? (
                <button type="button" className={`flex min-h-[300px] w-full flex-col items-center justify-center border border-dashed px-6 text-center outline-none transition-[border-color,background-color] duration-100 focus-visible:ring-2 focus-visible:ring-foreground/15 ${isDragging ? "border-foreground bg-muted/45" : "border-border/90 hover:border-foreground/30 hover:bg-muted/20 dark:border-white/12"}`} onClick={() => inputRef.current?.click()} onDragEnter={(event) => { event.preventDefault(); setIsDragging(true) }} onDragOver={(event) => event.preventDefault()} onDragLeave={() => setIsDragging(false)} onDrop={(event) => { event.preventDefault(); setIsDragging(false); void addFiles(event.dataTransfer.files) }}>
                  <PiUploadSimple className="size-5 text-muted-foreground" aria-hidden="true" /><span className="mt-3 text-sm font-semibold text-foreground">{isReading ? "Reading PDFs…" : "Drop PDFs here"}</span><span className="mt-1 text-[11px] text-muted-foreground">or choose files from this device</span><span className="mt-4 inline-flex items-center gap-1.5 text-[11px] font-medium text-foreground"><PiFolderOpen className="size-3.5" aria-hidden="true" />Browse files</span><span className="mt-3 text-[9px] text-muted-foreground/65">PDF only · 250 MB each · never uploaded</span>
                </button>
              ) : (
                <div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pb-3 text-[10px] text-muted-foreground"><span><strong className="font-semibold text-foreground">{files.length}</strong> source{files.length === 1 ? "" : "s"}</span><span><strong className="font-semibold text-foreground">{totalPages}</strong> pages</span><span><strong className="font-semibold text-foreground">{formatBytes(totalSize)}</strong> total</span></div>
                  <ol className="divide-y divide-border/70 border-y border-border/70">
                    {files.map((item, index) => (
                      <li key={item.id} className="group flex items-center gap-3 py-3">
                        <PiFilePdf className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
                        <span className="min-w-0 flex-1"><span className="block truncate text-xs font-medium text-foreground">{item.file.name}</span><span className="mt-0.5 block text-[10px] text-muted-foreground">{item.pageCount} page{item.pageCount === 1 ? "" : "s"} · {formatBytes(item.file.size)}</span></span>
                        {item.file.size > portal.maxBytes ? <span className="hidden items-center gap-1 text-[9px] font-medium text-amber-700 dark:text-amber-300 sm:flex"><PiWarningCircle className="size-3" />Will split</span> : <span className="hidden items-center gap-1 text-[9px] text-muted-foreground sm:flex"><PiCheckCircle className="size-3" />Within limit</span>}
                        {mode !== "batch" && files.length > 1 ? <span className="flex items-center"><IconButton label="Move up" onClick={() => moveFile(index, -1)} disabled={index === 0}><PiArrowUp /></IconButton><IconButton label="Move down" onClick={() => moveFile(index, 1)} disabled={index === files.length - 1}><PiArrowDown /></IconButton></span> : null}
                        <IconButton label={`Remove ${item.file.name}`} onClick={() => removeFile(item.id)}><PiTrash /></IconButton>
                      </li>
                    ))}
                  </ol>
                </div>
              )}

              {outputs.length ? (
                <section className="mt-7" aria-labelledby="filing-results-heading">
                  <div className="flex items-end justify-between gap-4 border-b border-border/70 pb-3"><div className="flex items-center gap-2"><span className="text-[10px] font-medium tabular-nums text-muted-foreground">03</span><h2 id="filing-results-heading" className="text-sm font-semibold text-foreground">Output</h2><span className="text-[10px] text-muted-foreground">{outputs.length} file{outputs.length === 1 ? "" : "s"}</span></div><button type="button" className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-foreground px-3 text-[11px] font-semibold text-background" onClick={() => void downloadAll()}><PiPackage className="size-3.5" />{outputs.length > 1 ? "Download ZIP" : "Download PDF"}</button></div>
                  <div className="divide-y divide-border/70">
                    {outputs.map((output, index) => <div key={output.id} className="flex items-center gap-3 py-3"><span className={`flex size-6 items-center justify-center rounded-full ${output.withinLimit ? "text-emerald-700 dark:text-emerald-300" : "text-amber-700 dark:text-amber-300"}`}>{output.withinLimit ? <PiSealCheck className="size-4" /> : <PiWarningCircle className="size-4" />}</span><span className="min-w-0 flex-1"><span className="block truncate text-xs font-medium text-foreground">{output.fileName}</span><span className="mt-0.5 block text-[10px] text-muted-foreground">{outputs.length > 1 ? `Part ${index + 1} · ` : ""}{output.pageCount} pages · {formatBytes(output.size)} · {output.detail}</span></span><IconButton label={`Download ${output.fileName}`} onClick={() => downloadOne(output)}><PiDownloadSimple /></IconButton></div>)}
                  </div>
                  {outputs.some((output) => !output.withinLimit) && options.compression !== "strong" ? (
                    <p className="mt-3 flex gap-2 text-[10px] leading-4 text-amber-700 dark:text-amber-300"><PiWarningCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />Still over the limit? Set image compression to {options.compression === "lossless" ? "Balanced" : "Strong"} and prepare again; scanned pages usually shrink a lot.</p>
                  ) : null}
                </section>
              ) : null}
            </div>
          </main>

          <aside className="flex min-h-0 min-w-0 flex-col bg-neutral-100/35 dark:bg-white/[0.018]">
            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 [scrollbar-width:thin]">
              <div className="flex items-center gap-2"><span className="text-[10px] font-medium tabular-nums text-muted-foreground">02</span><h2 className="text-sm font-semibold text-foreground">Options</h2></div>
              <p className="mt-1.5 text-[10px] leading-4 text-muted-foreground">Preparing for {portal.label.toLowerCase()} · {portal.helper.toLowerCase()}</p>

              {mode === "single" ? <SingleOptions options={options} onChange={updateOptions} totalPages={totalPages} /> : null}
              {mode === "batch" ? <BatchOptions options={options} onChange={updateOptions} /> : null}
              {mode === "annexure" ? <AnnexureOptions options={options} onChange={updateOptions} mappings={mappings} onMappings={(next) => { setMappings(next); setOutputs([]); setError(null) }} totalPages={totalPages} /> : null}

              <CompressionOption value={options.compression} onChange={(compression) => updateOptions({ compression })} />

              <div className="mt-6 border-t border-border/70 pt-5">
                <p className="text-[10px] font-medium text-foreground">Portal check</p>
                <div className="mt-3 space-y-2.5"><ReadinessRow good={files.length > 0} label={files.length ? `${files.length} readable source${files.length === 1 ? "" : "s"}` : "Add source PDFs"} /><ReadinessRow good={oversizedSources === 0 || options.splitOversized} label={oversizedSources ? `${oversizedSources} oversized source${oversizedSources === 1 ? "" : "s"} will be split` : "Sources fit the 5 MB limit"} /><ReadinessRow good={outputs.length ? resultReady : true} label={outputs.length ? (resultReady ? `${outputs.length}/${portal.fileLimit} portal slots used` : "Result needs limit review") : `Up to ${portal.fileLimit} output files`} /><ReadinessRow good label="100% local browser processing" /></div>
              </div>

              {error ? <div className="mt-5 flex gap-2 border-l-2 border-red-500 bg-red-500/[0.06] px-3 py-2.5 text-[10px] leading-4 text-red-700 dark:text-red-300"><PiWarningCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />{error}</div> : null}
            </div>

            <div className="shrink-0 border-t border-border/70 bg-background/75 px-5 py-4 backdrop-blur-xl dark:bg-background/70">
              <div className="mb-3 flex items-center justify-between text-[10px] text-muted-foreground"><span>{statusText}</span><span>{outputs.length ? `${outputPages} output pages` : files.length ? `${totalPages} pages` : "Local only"}</span></div>
              {isProcessing ? <div className="mb-3 h-1 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-foreground transition-[width] duration-150" style={{ width: `${progress}%` }} /></div> : null}
              <SoftPillButton type="button" variant="primary" className="w-full text-sm font-semibold disabled:pointer-events-none disabled:opacity-45" contentClassName="flex h-11 items-center justify-center gap-2 px-4" roundedClassName="rounded-xl" disabled={!canProcess} onClick={() => void prepare()}><PiFileArrowDown className="size-4" aria-hidden="true" />{isProcessing ? `Preparing ${progress}%` : actionLabel}</SoftPillButton>
            </div>
          </aside>
        </div>
      </div>
    </div>
  )
}

function IconButton({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: ReactNode }) {
  return <button type="button" className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition-[background-color,color,transform] duration-75 hover:bg-muted hover:text-foreground active:scale-95 disabled:pointer-events-none disabled:opacity-25 dark:hover:bg-white/[0.06] [&_svg]:size-3.5" onClick={onClick} disabled={disabled} aria-label={label}>{children}</button>
}

function ReadinessRow({ good, label }: { good: boolean; label: string }) {
  return <div className="flex items-center gap-2 text-[10px] text-muted-foreground">{good ? <PiCheckCircle className="size-3.5 shrink-0 text-emerald-700 dark:text-emerald-300" /> : <PiInfo className="size-3.5 shrink-0 text-amber-700 dark:text-amber-300" />}<span>{label}</span></div>
}

function CompressionOption({ value, onChange }: { value: GstPrepOptions["compression"]; onChange: (value: GstPrepOptions["compression"]) => void }) {
  const notes = {
    lossless: "Pages stay exactly as they are.",
    balanced: "Scans and photos become JPEG (quality 75, ≤ 2500 px). Text stays sharp.",
    strong: "Smallest files (quality 50, ≤ 1500 px). Check that small print is still readable.",
  }
  return (
    <div className="py-3">
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs font-medium text-foreground">Image compression</p>
        <div className="flex rounded-lg border border-border/80 p-0.5 dark:border-white/10" role="group" aria-label="Image compression">
          {(["lossless", "balanced", "strong"] as const).map((level) => (
            <button type="button" key={level} aria-pressed={value === level} onClick={() => onChange(level)} className={`h-7 rounded-md px-2.5 text-[9px] font-medium transition-[background-color,color] duration-75 ${value === level ? "bg-foreground text-background" : "text-muted-foreground hover:bg-muted/60 hover:text-foreground dark:hover:bg-white/[0.06]"}`}>{level === "lossless" ? "Off" : level === "balanced" ? "Balanced" : "Strong"}</button>
          ))}
        </div>
      </div>
      <p className="mt-1.5 text-[10px] leading-4 text-muted-foreground">{notes[value]}</p>
    </div>
  )
}

function SingleOptions({ options, onChange, totalPages }: { options: GstPrepOptions; onChange: (patch: Partial<GstPrepOptions>) => void; totalPages: number }) {
  return <div className="mt-5 divide-y divide-border/70 border-y border-border/70"><label className="block py-3"><span className="text-xs font-medium text-foreground">Pages to include</span><input className="mt-2 h-9 w-full rounded-lg border border-border/80 bg-background px-2.5 text-xs text-foreground outline-none placeholder:text-muted-foreground/50 focus:border-foreground/35 focus:ring-2 focus:ring-foreground/10 dark:border-white/12 dark:bg-black/15" value={options.pageRange} placeholder={totalPages ? `all or 1-${totalPages}` : "all or 1-8, 12"} onChange={(event) => onChange({ pageRange: event.target.value })} /><span className="mt-1.5 block text-[9px] text-muted-foreground">Use “all”, individual pages, or ranges such as 1-8, 12.</span></label><Toggle checked={options.splitOversized} onChange={(splitOversized) => onChange({ splitOversized })} label="Split oversized result" helper="Create portal-sized parts only when the prepared PDF exceeds 5 MB." /><Toggle checked={options.addPageNumbers} onChange={(addPageNumbers) => onChange({ addPageNumbers })} label="Add page numbers" helper="Place a quiet page count in the lower-right corner." /></div>
}

function BatchOptions({ options, onChange }: { options: GstPrepOptions; onChange: (patch: Partial<GstPrepOptions>) => void }) {
  return <div className="mt-5 divide-y divide-border/70 border-y border-border/70"><div className="py-3"><p className="text-xs font-medium text-foreground">Independent output</p><p className="mt-1 text-[10px] leading-4 text-muted-foreground">Every source keeps its filename and is processed separately. Results download together as a ZIP.</p></div><Toggle checked={options.splitOversized} onChange={(splitOversized) => onChange({ splitOversized })} label="Split oversized PDFs" helper="Break only files above the selected 5 MB portal cap." /><Toggle checked={options.addPageNumbers} onChange={(addPageNumbers) => onChange({ addPageNumbers })} label="Add page numbers" helper="Apply consistent footer numbering to every PDF." /></div>
}

function AnnexureOptions({ options, onChange, mappings, onMappings, totalPages }: { options: GstPrepOptions; onChange: (patch: Partial<GstPrepOptions>) => void; mappings: AnnexureMapping[]; onMappings: (mappings: AnnexureMapping[]) => void; totalPages: number }) {
  const update = (id: string, patch: Partial<AnnexureMapping>) => onMappings(mappings.map((mapping) => mapping.id === id ? { ...mapping, ...patch } : mapping))
  return <div className="mt-5"><div className="border-y border-border/70 py-3"><div className="flex items-center justify-between gap-3"><div><p className="text-xs font-medium text-foreground">Label position</p><p className="mt-1 text-[10px] text-muted-foreground">Applied directly to each selected page.</p></div><div className="flex rounded-lg border border-border/80 p-0.5 dark:border-white/12">{(["top-left", "top-right"] as const).map((position) => <button type="button" key={position} className={`h-7 rounded-md px-2 text-[9px] font-medium ${options.labelPosition === position ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground"}`} onClick={() => onChange({ labelPosition: position })}>{position === "top-left" ? "Left" : "Right"}</button>)}</div></div></div><div className="mt-5 flex items-center justify-between"><p className="text-[10px] font-medium tracking-[0.12em] text-muted-foreground uppercase">Page labels</p><button type="button" className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-[10px] font-medium text-muted-foreground hover:bg-muted hover:text-foreground" onClick={() => onMappings([...mappings, { id: crypto.randomUUID(), label: `Annexure ${String.fromCharCode(65 + mappings.length)}`, pages: "" }])}><PiPlus className="size-3" />Add</button></div><div className="mt-2 space-y-2">{mappings.map((mapping) => <div key={mapping.id} className="grid grid-cols-[minmax(0,1fr)_82px_28px] gap-1.5"><input aria-label="Annexure label" className="h-8 min-w-0 rounded-lg border border-border/80 bg-background px-2 text-[10px] text-foreground outline-none focus:border-foreground/35 dark:border-white/12 dark:bg-black/15" value={mapping.label} placeholder="Annexure A" onChange={(event) => update(mapping.id, { label: event.target.value })} /><input aria-label={`Pages for ${mapping.label || "annexure"}`} className="h-8 min-w-0 rounded-lg border border-border/80 bg-background px-2 text-[10px] text-foreground outline-none focus:border-foreground/35 dark:border-white/12 dark:bg-black/15" value={mapping.pages} placeholder={totalPages ? `1-${totalPages}` : "1-3"} onChange={(event) => update(mapping.id, { pages: event.target.value })} /><IconButton label={`Remove ${mapping.label || "annexure"}`} onClick={() => onMappings(mappings.filter((item) => item.id !== mapping.id))}><PiTrash /></IconButton></div>)}</div><div className="mt-5 divide-y divide-border/70 border-y border-border/70"><Toggle checked={options.splitOversized} onChange={(splitOversized) => onChange({ splitOversized })} label="Split oversized result" helper="Preserve labels while fitting the selected portal limit." /><Toggle checked={options.addPageNumbers} onChange={(addPageNumbers) => onChange({ addPageNumbers })} label="Add page numbers" helper="Add footer numbering after labels are applied." /></div></div>
}
