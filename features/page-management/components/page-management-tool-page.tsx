"use client"

import * as React from "react"
import {
  Archive,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  BookOpenText,
  BookCopy,
  Contrast,
  Grid3X3,
  Layers,
  ListOrdered,
  PaintBucket,
  RotateCw,
  Rows3,
  Scaling,
  SunMoon,
  Columns2,
  FilePlus2,
  Droplets,
  Eraser,
  FileMinus2,
  FileOutput,
  Hash,
  Layers2,
  PanelTop,
  Stamp,
  Wrench,
  Crop,
  ImageDown,
  FileText,
  FlipHorizontal2,
  Grid2X2,
  Layers3,
  LayoutGrid,
  Minimize2,
  Plus,
  Scissors,
  Trash2,
} from "lucide-react"

import { DEFAULT_PAGE_TOOL_OPTIONS as defaultOptions, EDGE_POSITIONS, batesPreview, formatBytes, outputDetail, toolOperation, type EdgePosition, type PageToolOptions, type PageToolOutput, type PageToolSlug, type SelectedPdf } from "../model/page-tool-request"
import { PAGES_PER_SHEET, PAGE_LABEL_STYLES, acceptSources, documentError, validatePdfSources, type PageLabelRule, type PageLabelStyle, type PagesPerSheet, type PaperSize, type PdfJobRequest, type PdfOperationOptions, type PdfProgress } from "@/lib/document-runtime/contracts"
import { downloadPdfArtifact } from "@/lib/document-runtime/exports/download"
import { PdfWorkerClient } from "@/lib/document-runtime/jobs/worker-client"
import { inspectAndUnlock } from "@/lib/document-runtime/jobs/unlock-sources"
import { PdfPreview } from "@/components/document-preview/pdf-preview"
import { usePasswordPrompt } from "@/components/document-preview/password-prompt"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { useToolMemory } from "@/lib/workspace/tool-memory"
import { ActionButton } from "@/components/ui/action-button"
import { AddMoreButton, ColorField, DropZone, FileList, FileRow, InspectorNote, InspectorSection, RowAction, SegmentedField, SelectField, SettingNote, TextField, ToggleField, ToolAction, ToolAlert, ToolColumns, ToolPanel, ToolProgress, ToolResult, fieldControlClassName } from "@/components/workspace/tool-kit"
import { cn } from "@/lib/utils"
import { ToolPage, InspectorPanel, InspectorHeader } from "@/components/workspace/page-layout"
import { plural } from "@/lib/text/count"

const toolConfigs: Record<PageToolSlug, {
  icon: typeof FileText
  eyebrow: string
  helper: string
  action: string
  minimumFiles: number
  maximumFiles: number
}> = {
  "compress-pdf": { icon: Minimize2, eyebrow: "Shrink file size", helper: "Re-encode photos and scans as smaller JPEGs; text and drawings stay sharp.", action: "Compress & download", minimumFiles: 1, maximumFiles: 1 },
  "split-pdf": { icon: Scissors, eyebrow: "Extract precisely", helper: "Separate every page or turn custom page ranges into individual PDFs.", action: "Split & download", minimumFiles: 1, maximumFiles: 1 },
  "alternate-mix": { icon: Layers3, eyebrow: "Interleave documents", helper: "Combine two PDFs by alternating one page from each document.", action: "Mix & download", minimumFiles: 2, maximumFiles: 2 },
  "pages-per-sheet": { icon: Grid2X2, eyebrow: "Create compact sheets", helper: "Print 2 to 16 pages on each sheet, turned whichever way shows them largest.", action: "Create sheets", minimumFiles: 1, maximumFiles: 1 },
  "booklet": { icon: BookOpenText, eyebrow: "Print, fold and staple", helper: "Put the pages in booklet order, two to each side of a landscape sheet. Print double-sided, flipping on the short edge, then fold the stack in half.", action: "Make booklet", minimumFiles: 1, maximumFiles: 1 },
  "add-blank-pages": { icon: FilePlus2, eyebrow: "Make room", helper: "Insert blank pages for notes, or to start each section on a right-hand page. Each blank matches the size of the page before it.", action: "Add blank pages", minimumFiles: 1, maximumFiles: 1 },
  "split-pages-in-half": { icon: Columns2, eyebrow: "Separate two-page spreads", helper: "Cut every page down the middle into two pages, such as a book scanned two pages at a time. Text and drawings stay sharp.", action: "Split & download", minimumFiles: 1, maximumFiles: 1 },
  "grayscale-pdf": { icon: Contrast, eyebrow: "Print in black and white", helper: "Turn every colour into its shade of grey. Text stays sharp and selectable, and nothing becomes a picture.", action: "Convert to greyscale", minimumFiles: 1, maximumFiles: 1 },
  "invert-colors": { icon: SunMoon, eyebrow: "Easier on the eyes", helper: "Swap light and dark: black text on white paper becomes white text on black. Text stays selectable.", action: "Invert & download", minimumFiles: 1, maximumFiles: 1 },
  "flip-mirror": { icon: FlipHorizontal2, eyebrow: "Mirror every page", helper: "Flip the complete PDF horizontally or vertically while preserving vectors.", action: "Flip & download", minimumFiles: 1, maximumFiles: 1 },
  "organize-pages": { icon: LayoutGrid, eyebrow: "Rebuild the page order", helper: "Reorder, remove, or duplicate pages with one precise page sequence.", action: "Organize & download", minimumFiles: 1, maximumFiles: 1 },
  "crop-resize": { icon: Crop, eyebrow: "Refine page bounds", helper: "Trim equal margins and optionally fit pages to A4 or US Letter.", action: "Crop & download", minimumFiles: 1, maximumFiles: 1 },
  "pdf-to-zip": { icon: Archive, eyebrow: "Package for delivery", helper: "Bundle original PDFs or extract every page as its own PDF inside a ZIP.", action: "Create ZIP", minimumFiles: 1, maximumFiles: 30 },
  "extract-images": { icon: ImageDown, eyebrow: "Save embedded pictures", helper: "Save the photos and graphics inside a PDF as image files, without re-compressing them.", action: "Save pictures", minimumFiles: 1, maximumFiles: 1 },
  "add-watermark": { icon: Droplets, eyebrow: "Mark every page", helper: "Write text such as DRAFT or CONFIDENTIAL across your pages, once or tiled.", action: "Add watermark", minimumFiles: 1, maximumFiles: 1 },
  "page-numbers": { icon: Hash, eyebrow: "Number the pages", helper: "Add page numbers in the corner or edge you choose, starting from any number.", action: "Add page numbers", minimumFiles: 1, maximumFiles: 1 },
  "header-footer": { icon: PanelTop, eyebrow: "Add running text", helper: "Put text in any of six header and footer slots, with page numbers, dates and the file name.", action: "Add header & footer", minimumFiles: 1, maximumFiles: 1 },
  "bates-numbering": { icon: Stamp, eyebrow: "Number for legal review", helper: "Stamp each page with a unique, zero-padded Bates number and an optional prefix.", action: "Add Bates numbers", minimumFiles: 1, maximumFiles: 1 },
  "delete-pages": { icon: FileMinus2, eyebrow: "Remove what you don’t need", helper: "Delete the pages you list; links and form fields on the other pages stay.", action: "Delete pages", minimumFiles: 1, maximumFiles: 1 },
  "extract-pages": { icon: FileOutput, eyebrow: "Keep only some pages", helper: "Save the pages you list as a new PDF, in the order you list them.", action: "Extract pages", minimumFiles: 1, maximumFiles: 1 },
  "reverse-pages": { icon: ArrowUpDown, eyebrow: "Flip the page order", helper: "Put the last page first, for example after scanning a stack face up.", action: "Reverse & download", minimumFiles: 1, maximumFiles: 1 },
  "flatten-pdf": { icon: Layers2, eyebrow: "Lock in what’s shown", helper: "Turn filled form fields, comments and stamps into ordinary page content that can’t be changed.", action: "Flatten & download", minimumFiles: 1, maximumFiles: 1 },
  "remove-annotations": { icon: Eraser, eyebrow: "Clean up markup", helper: "Remove comments, highlights, drawings and stamps. Form fields are kept.", action: "Remove annotations", minimumFiles: 1, maximumFiles: 1 },
  "repair-pdf": { icon: Wrench, eyebrow: "Recover a damaged file", helper: "Rebuild a PDF that won’t open properly or shows errors, and save a clean copy.", action: "Repair & download", minimumFiles: 1, maximumFiles: 1 },
  "background-color": { icon: PaintBucket, eyebrow: "Colour the paper", helper: "Paint a colour behind everything on the page. Text, pictures and links stay as they are.", action: "Add background", minimumFiles: 1, maximumFiles: 1 },
  "duplex-collate": { icon: BookCopy, eyebrow: "Fix a two-pass scan", helper: "Scanned all the fronts, then all the backs? Put the pages back in front, back, front, back order.", action: "Collate & download", minimumFiles: 1, maximumFiles: 1 },
  "combine-one-page": { icon: Rows3, eyebrow: "One long page", helper: "Join every page into a single tall or wide page, such as for a long receipt or a web-style read.", action: "Combine & download", minimumFiles: 1, maximumFiles: 1 },
  "fix-page-size": { icon: Scaling, eyebrow: "Same size everywhere", helper: "Put every page on one paper size, scaled to fit without stretching. Text stays sharp.", action: "Resize & download", minimumFiles: 1, maximumFiles: 1 },
  "rotate-custom": { icon: RotateCw, eyebrow: "Straighten or tilt", helper: "Turn pages by any angle. Right angles turn the page; other angles tilt it on a page big enough to show it all.", action: "Rotate & download", minimumFiles: 1, maximumFiles: 1 },
  "overlay-pdf": { icon: Layers, eyebrow: "Letterheads and stamps", helper: "Lay the second PDF over or under the first, page by page, such as a letterhead under a letter.", action: "Combine layers", minimumFiles: 2, maximumFiles: 2 },
  "posterize-pdf": { icon: Grid3X3, eyebrow: "Print bigger than the paper", helper: "Cut each page into tiles, each printed on its own sheet, then tape them together as a poster.", action: "Make poster tiles", minimumFiles: 1, maximumFiles: 1 },
  "page-labels": { icon: ListOrdered, eyebrow: "Number like a book", helper: "Set the page numbers a PDF viewer shows, such as i, ii, iii for the preface, then 1, 2, 3. The pages look the same.", action: "Save labels", minimumFiles: 1, maximumFiles: 1 },
}


const paperLabels: Record<PaperSize, string> = { a3: "A3", a4: "A4", a5: "A5", letter: "US Letter", legal: "US Legal" }
const labelStyleNames: Record<PageLabelStyle, string> = {
  decimal: "1, 2, 3", "roman-lower": "i, ii, iii", "roman-upper": "I, II, III", "letters-lower": "a, b, c", "letters-upper": "A, B, C", none: "Prefix only",
}

const positionLabels: Record<EdgePosition, string> = {
  "top-left": "Top left", "top-center": "Top centre", "top-right": "Top right",
  "bottom-left": "Bottom left", "bottom-center": "Bottom centre", "bottom-right": "Bottom right",
}
const positionOptions = EDGE_POSITIONS.map((value) => ({ value, label: positionLabels[value] }))

function workerProgress(event: PdfProgress) {
  if (event.stage === "saving") return 80
  if (event.stage === "validating") return 86
  if (event.stage === "packaging") return 86 + Math.round(((event.completed ?? 0) / (event.total ?? 100)) * 12)
  return event.total ? 8 + Math.round(((event.completed ?? 0) / event.total) * 70) : 8
}

function jobRequest(operation: PdfOperationOptions, sources: SelectedPdf[] | File[]): PdfJobRequest {
  return {
    version: 1, jobId: crypto.randomUUID(), sessionId: crypto.randomUUID(), revision: 0, ...operation,
    sources: sources.map((item) => item instanceof File ? { id: crypto.randomUUID(), file: item } : { id: item.id, file: item.file }),
  }
}

function downloadOutput(output: PageToolOutput) {
  downloadPdfArtifact(output.blob, output.fileName)
}

export function PageManagementToolPage({ route }: { route: WorkspaceRoute }) {
  const tool = route.path.split("/").at(-1) as PageToolSlug
  const config = toolConfigs[tool]
  const [files, setFiles] = useToolMemory<SelectedPdf[]>(`${route.path}:files`, [])
  const [options, setOptions] = useToolMemory<PageToolOptions>(`${route.path}:options`, defaultOptions, { revive: (kept) => ({ ...defaultOptions, ...kept }) })
  const [isReading, setIsReading] = React.useState(false)
  const [isProcessing, setIsProcessing] = React.useState(false)
  const [progress, setProgress] = React.useState(0)
  const [message, setMessage] = React.useState<string | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [lastOutput, setLastOutput] = useToolMemory<PageToolOutput | null>(`${route.path}:output`, null)
  const inputRef = React.useRef<HTMLInputElement>(null)
  const clientRef = React.useRef<PdfWorkerClient | null>(null)
  const { ask: askPassword, dialog: passwordDialog } = usePasswordPrompt()

  React.useEffect(() => () => clientRef.current?.dispose(), [])

  if (!config) return null

  const totalPages = files.reduce((sum, item) => sum + item.pageCount, 0)
  const totalSize = files.reduce((sum, item) => sum + item.file.size, 0)
  const targetMissing = tool === "compress-pdf" && options.compression === "target" && !(options.compressionTargetMb > 0)
  // Duplex collate pairs fronts with backs, so it needs an even number of pages.
  const oddDuplex = tool === "duplex-collate" && files.length > 0 && files[0].pageCount % 2 === 1
  const canProcess = files.length >= config.minimumFiles && files.length <= config.maximumFiles && !isReading && !isProcessing && !targetMissing && !oddDuplex
  const acceptsMultiple = config.maximumFiles > 1
  const Icon = config.icon

  function updateOptions(patch: Partial<PageToolOptions>) {
    setOptions((current) => ({ ...current, ...patch }))
    setMessage(null)
    setError(null)
  }

  async function addFiles(fileList: FileList | File[]) {
    const incoming = Array.from(fileList)
    if (!incoming.length) return
    setIsReading(true)
    setError(null)
    setMessage(null)
    setLastOutput(null)

    try {
      // Each file is checked on its own before the worker reads any bytes: a bad one is named and left out.
      const candidates = jobRequest({ operation: "pdf.inspect" }, acceptsMultiple ? incoming : incoming.slice(-1)).sources
      const { accepted, rejected } = acceptSources(acceptsMultiple ? files : [], candidates, validatePdfSources)
      const problems = rejected ? [rejected] : []

      if (!clientRef.current) clientRef.current = new PdfWorkerClient()
      const client = clientRef.current
      // Locked PDFs are unlocked here (asking for a password only if needed), so every tool accepts them.
      const outcome = await inspectAndUnlock((job) => client.run(job), accepted, askPassword)
      // A file that won't open is what Repair is for: take it as it is (page count unknown) instead of refusing it.
      const damaged = tool === "repair-pdf" ? outcome.failed.filter((item) => item.error.code === "INVALID_PDF") : []
      problems.push(...outcome.failed.filter((item) => !damaged.includes(item)).map((item) => item.error.message))
      const inspected: SelectedPdf[] = [...outcome.ready, ...damaged.map((item) => ({ ...item.source, pageCount: 0 }))]
      const notes = [
        outcome.unlocked.length ? `Unlocked ${outcome.unlocked.map((name) => `“${name}”`).join(", ")}.` : "",
        outcome.skipped.length ? `Left out ${outcome.skipped.map((name) => `“${name}”`).join(", ")} (no password).` : "",
        damaged.length ? `“${damaged[0].source.file.name}” can’t be opened as it is. Repair will look for the pages that are still in it.` : "",
      ].filter(Boolean)
      if (notes.length) setMessage(notes.join(" "))
      if (problems.length) setError(problems.join(" "))

      if (inspected.length) {
        const next = acceptsMultiple ? [...files, ...inspected].slice(0, config.maximumFiles) : inspected.slice(-1)
        setFiles(next)
        if (tool === "organize-pages" && next[0]) setOptions((current) => ({ ...current, pageOrder: `1-${next[0].pageCount}` }))
        if (acceptsMultiple && files.length + inspected.length > config.maximumFiles) {
          setMessage(`This tool accepts up to ${config.maximumFiles} PDFs.`)
        }
      }
    } catch (caught) {
      setError(caught instanceof Error && !("code" in caught) ? caught.message : documentError(caught).message)
    } finally {
      setIsReading(false)
    }
  }

  function removeFile(index: number) {
    setFiles((current) => current.filter((_, fileIndex) => fileIndex !== index))
    setLastOutput(null)
    setMessage(null)
  }

  function moveFile(index: number, direction: -1 | 1) {
    setFiles((current) => {
      const target = index + direction
      if (target < 0 || target >= current.length) return current
      const reordered = [...current]
      ;[reordered[index], reordered[target]] = [reordered[target], reordered[index]]
      return reordered
    })
  }

  async function processFiles() {
    if (!canProcess) return
    setIsProcessing(true)
    setProgress(2)
    setError(null)
    setMessage(null)
    setLastOutput(null)

    try {
      if (!clientRef.current) clientRef.current = new PdfWorkerClient()
      const result = await clientRef.current.run(jobRequest(toolOperation(tool, options), files), (event) => setProgress(workerProgress(event)))
      if (!("artifact" in result)) throw new Error("The PDF worker returned an unexpected result. Please retry.")
      const output: PageToolOutput = { blob: result.artifact.blob, fileName: result.artifact.fileName, detail: outputDetail(tool, options, result.artifact, files) }
      setProgress(100)
      setLastOutput(output)
      setMessage(output.detail)
      downloadOutput(output)
    } catch (caught) {
      setError(caught instanceof Error && !("code" in caught) ? caught.message : documentError(caught).message)
      setProgress(0)
    } finally {
      setIsProcessing(false)
    }
  }

  const choose = () => inputRef.current?.click()
  function startOver() {
    setFiles([])
    setLastOutput(null)
    setMessage(null)
    setError(null)
    setProgress(0)
  }

  return (
    <ToolPage eyebrow={route.section} title={route.title} description={route.description}>
      {passwordDialog}
      <input
        ref={inputRef}
        className="sr-only"
        type="file"
        accept="application/pdf,.pdf"
        multiple={acceptsMultiple}
        tabIndex={-1}
        aria-label={acceptsMultiple ? "Choose PDFs" : "Choose a PDF"}
        onChange={(event) => { if (event.target.files) void addFiles(event.target.files); event.target.value = "" }}
      />
      <ToolColumns inspector={
        <InspectorPanel>
          <InspectorHeader icon={<Icon aria-hidden="true" />} eyebrow={config.eyebrow} title="Output settings" description={config.helper} />

          <InspectorSection>
            <ToolOptions tool={tool} options={options} pageCount={files[0]?.pageCount ?? 0} onChange={updateOptions} />
          </InspectorSection>

          {isProcessing && <ToolProgress label="Processing locally" percent={progress} />}

          <ToolAction onClick={processFiles} disabled={!canProcess} busy={isProcessing} busyLabel="Working…">{config.action}</ToolAction>

          {error && <ToolAlert>{error}</ToolAlert>}
          {message && !error && !lastOutput && <ToolAlert tone="info">{message}</ToolAlert>}
          {lastOutput && !error && (
            <ToolResult title={message ?? "Done"} fileName={lastOutput.fileName} size={lastOutput.blob.size} onDownload={() => downloadOutput(lastOutput)} onStartOver={startOver} />
          )}

          <InspectorNote>Processing happens in this tab. Files are never uploaded or retained.</InspectorNote>
        </InspectorPanel>
      }>
        <ToolPanel
          id="selected-files-heading"
          title="Your PDFs"
          busy={isReading || isProcessing}
          description={files.length ? `${plural(files.length, "file")} · ${totalPages || files.every((item) => item.pageCount) ? plural(totalPages, "page") : "damaged"} · ${formatBytes(totalSize)}` : config.minimumFiles === 2 ? "Add the two PDFs to combine." : acceptsMultiple ? `Add up to ${config.maximumFiles} PDFs.` : "Add the PDF to work on."}
          actions={files.length > 0 && (
            <ActionButton tone="secondary" size="md" onClick={choose} disabled={isReading || isProcessing}>
              <Plus className="size-4" aria-hidden="true" /> {acceptsMultiple ? "Add PDFs" : "Replace PDF"}
            </ActionButton>
          )}
        >
          {files.length === 0 ? (
            <DropZone
              title={`Drop ${acceptsMultiple ? "PDFs" : "a PDF"} here`}
              hint={`or choose ${acceptsMultiple ? `up to ${config.maximumFiles} files` : "one file"} from this device`}
              action={`Choose ${acceptsMultiple ? "PDFs" : "PDF"}`}
              limits="Maximum 250 MB per file"
              busy={isReading}
              busyTitle="Reading your PDF…"
              onChoose={choose}
              onFiles={(list) => void addFiles(list)}
            />
          ) : (
            <>
              <FileList>
                {files.map((item, index) => (
                  <FileRow
                    key={`${item.file.name}-${item.file.lastModified}-${index}`}
                    icon={<FileText aria-hidden="true" />}
                    name={item.file.name}
                    detail={`${item.pageCount ? `${item.pageCount} page${item.pageCount === 1 ? "" : "s"}` : "Damaged"} · ${formatBytes(item.file.size)}`}
                    actions={<>
                      {acceptsMultiple && (
                        <span className="hidden items-center gap-0.5 sm:flex">
                          <RowAction label="Move up" disabled={index === 0 || isProcessing} onClick={() => moveFile(index, -1)}><ArrowUp aria-hidden="true" /></RowAction>
                          <RowAction label="Move down" disabled={index === files.length - 1 || isProcessing} onClick={() => moveFile(index, 1)}><ArrowDown aria-hidden="true" /></RowAction>
                        </span>
                      )}
                      <RowAction label={`Remove ${item.file.name}`} tone="danger" disabled={isProcessing} onClick={() => removeFile(index)}><Trash2 aria-hidden="true" /></RowAction>
                    </>}
                  />
                ))}
              </FileList>
              {files.length === 1 && !acceptsMultiple && files[0].pageCount > 0 && (
                <div className="mt-4"><PdfPreview description="Check the pages before you go on." source={{ key: files[0].id, blob: files[0].file, title: files[0].file.name, expectedPageCount: files[0].pageCount }} paused={isProcessing} /></div>
              )}
              {files.length < config.minimumFiles && (
                <AddMoreButton onClick={choose} disabled={isReading}>
                  <Plus aria-hidden="true" /> Add {config.minimumFiles - files.length} more PDF{config.minimumFiles - files.length === 1 ? "" : "s"}
                </AddMoreButton>
              )}
            </>
          )}
        </ToolPanel>
      </ToolColumns>
    </ToolPage>
  )
}

function ToolOptions({ tool, options, pageCount, onChange }: {
  tool: PageToolSlug
  options: PageToolOptions
  pageCount: number
  onChange: (patch: Partial<PageToolOptions>) => void
}) {
  if (tool === "compress-pdf") return (
    <div className="space-y-4">
      <SegmentedControl label="Compression" value={options.compression} options={[{ value: "lossless", label: "Lossless" }, { value: "balanced", label: "Balanced" }, { value: "strong", label: "Strong" }, { value: "target", label: "Target size" }]} columns={2} onChange={(value) => onChange({ compression: value as PageToolOptions["compression"] })} />
      {options.compression === "target" && (
        <TextField label="Target size (MB)" type="number" min={0.01} step={0.1} defaultValue={options.compressionTargetMb} suffix="MB" onChange={(event) => onChange({ compressionTargetMb: Number(event.target.value) })} />
      )}
      <SettingNote>{{
        target: "Photos and scans shrink only as far as needed to get under this size, never below a readable quality. If the text, fonts and drawings alone are bigger, you get the smallest readable file and a note that says so.",
        lossless: "Only tidies the file structure. Nothing visible changes; savings are usually small.",
        balanced: "Photos and scans become JPEGs at quality 75, at most 2500 px on the long side. Text and vector graphics are untouched.",
        strong: "Photos and scans become JPEGs at quality 50, at most 1500 px. Smallest files; fine print in scans can blur.",
      }[options.compression]}</SettingNote>
    </div>
  )

  if (tool === "split-pdf") return (
    <div className="space-y-4">
      <SegmentedControl label="Split method" value={options.splitMode} options={[{ value: "every", label: "Every page" }, { value: "custom", label: "Ranges" }]} onChange={(value) => onChange({ splitMode: value as PageToolOptions["splitMode"] })} />
      {options.splitMode === "custom" && <TextSetting label="Page ranges" value={options.pageRange} placeholder={pageCount ? `1-${Math.min(3, pageCount)}, ${pageCount}` : "1-3, 5, 8-10"} onChange={(pageRange) => onChange({ pageRange })} hint="Each comma-separated range becomes its own PDF." />}
    </div>
  )

  if (tool === "alternate-mix") return (
    <ToggleSetting label="Reverse second PDF" description="Useful for double-sided scans made in two passes." checked={options.reverseSecond} onChange={(reverseSecond) => onChange({ reverseSecond })} />
  )

  if (tool === "pages-per-sheet") return (
    <div className="space-y-4">
      <SegmentedControl label="Pages on each sheet" value={String(options.pagesPerSheet)} options={PAGES_PER_SHEET.map((count) => ({ value: String(count), label: String(count) }))} onChange={(value) => onChange({ pagesPerSheet: Number(value) as PagesPerSheet })} />
      <SheetSizeSetting options={options} onChange={onChange} />
      <ToggleSetting label="Draw a border" description="A thin grey line around each page, to cut along or to tell pages apart." checked={options.sheetBorder} onChange={(sheetBorder) => onChange({ sheetBorder })} />
      {pageCount > 0 && <SettingNote>{pageCount} {pageCount === 1 ? "page" : "pages"} fit on {Math.ceil(pageCount / options.pagesPerSheet)} {Math.ceil(pageCount / options.pagesPerSheet) === 1 ? "sheet" : "sheets"}. Pages are placed left to right, top to bottom.</SettingNote>}
    </div>
  )
  if (tool === "booklet") {
    const sheets = Math.ceil(pageCount / 4)
    const blanks = sheets * 4 - pageCount
    return (
      <div className="space-y-4">
        <SheetSizeSetting options={options} onChange={onChange} />
        <SegmentedControl label="Binding" value={options.bookletBinding} options={[{ value: "left", label: "Left (most books)" }, { value: "right", label: "Right" }]} onChange={(value) => onChange({ bookletBinding: value as PageToolOptions["bookletBinding"] })} />
        {pageCount > 0 && <SettingNote>{sheets} {sheets === 1 ? "sheet" : "sheets"} of paper, printed on both sides.{blanks ? ` ${blanks} blank ${blanks === 1 ? "page is" : "pages are"} added at the end so the pages fold evenly.` : ""} Choose right binding for books read right to left, such as Urdu.</SettingNote>}
      </div>
    )
  }
  if (tool === "add-blank-pages") return (
    <div className="space-y-4">
      <SelectSetting label="Where" value={options.blankWhere} onChange={(value) => onChange({ blankWhere: value as PageToolOptions["blankWhere"] })} options={[{ value: "end", label: "At the end" }, { value: "start", label: "At the start" }, { value: "after", label: "After the pages I list" }, { value: "every", label: "After every few pages" }]} />
      {options.blankWhere === "after" && <TextSetting label="After pages" value={options.blankAfter} placeholder={pageCount ? `1, ${Math.max(1, Math.ceil(pageCount / 2))}` : "1, 4"} onChange={(blankAfter) => onChange({ blankAfter })} hint="A blank page goes after each page you list." />}
      <div className="grid grid-cols-2 gap-3">
        {options.blankWhere === "every" && <NumberSetting label="Every" value={options.blankEvery} suffix="pages" min={1} max={10000} onChange={(blankEvery) => onChange({ blankEvery })} />}
        <NumberSetting label="Blank pages each time" value={options.blankCount} suffix="" min={1} max={50} onChange={(blankCount) => onChange({ blankCount })} />
      </div>
    </div>
  )
  if (tool === "grayscale-pdf" || tool === "invert-colors") return (
    <SettingNote>The change is made the way the page is shown and printed, so the file stays about the same size and the original colours remain inside it. Comments and form fields keep their colours; flatten the PDF first to include them.</SettingNote>
  )
  if (tool === "split-pages-in-half") return (
    <div className="space-y-4">
      <SegmentedControl label="Cut" value={options.halvesCut} options={[{ value: "vertical", label: "Down the middle" }, { value: "horizontal", label: "Across the middle" }]} onChange={(value) => onChange({ halvesCut: value as PageToolOptions["halvesCut"] })} />
      <SettingNote>{options.halvesCut === "vertical" ? "Each page becomes its left half, then its right half." : "Each page becomes its top half, then its bottom half."} The cut follows the page as you see it, even if it was stored turned.</SettingNote>
    </div>
  )
  if (tool === "flip-mirror") return <SegmentedControl label="Flip direction" value={options.flipDirection} options={[{ value: "horizontal", label: "Horizontal" }, { value: "vertical", label: "Vertical" }]} onChange={(value) => onChange({ flipDirection: value as PageToolOptions["flipDirection"] })} />
  if (tool === "organize-pages") return <TextSetting label="New page order" value={options.pageOrder} placeholder={pageCount ? `1-${pageCount}` : "3, 1-2, 2"} onChange={(pageOrder) => onChange({ pageOrder })} hint="Use a page twice to duplicate it; omit it to remove it." />

  if (tool === "crop-resize") return (
    <div className="space-y-4">
      <SelectSetting label="Output size" value={options.pageSize} onChange={(pageSize) => onChange({ pageSize: pageSize as PageToolOptions["pageSize"] })} options={[{ value: "original", label: "Keep cropped size" }, { value: "a4", label: "Fit to A4" }, { value: "letter", label: "Fit to US Letter" }]} />
      <NumberSetting label="Trim each edge" value={options.cropMargin} suffix="mm" onChange={(cropMargin) => onChange({ cropMargin })} />
      <SettingNote>{options.pageSize === "original" ? "Edges are trimmed as you see the page. Text stays selectable, and links and form fields keep working." : "Each cropped page is fitted onto the paper, turned to match it. Text stays sharp; links and form fields are not kept."}</SettingNote>
    </div>
  )

  if (tool === "pdf-to-zip") return <SegmentedControl label="Package" value={options.zipMode} options={[{ value: "originals", label: "Original PDFs" }, { value: "pages", label: "Every page" }]} onChange={(value) => onChange({ zipMode: value as PageToolOptions["zipMode"] })} />
  if (tool === "extract-images") return (
    <div className="space-y-4">
      <SegmentedControl label="Leave out small images" value={String(options.minimumImageSize)} options={[{ value: "0", label: "Keep all" }, { value: "32", label: "Icons" }, { value: "100", label: "Under 100 px" }]} onChange={(value) => onChange({ minimumImageSize: Number(value) })} />
      <SettingNote>JPEG pictures are saved exactly as stored. Other pictures become lossless PNGs. Pictures in formats that can’t be saved exactly (such as CMYK) are counted, not converted.</SettingNote>
    </div>
  )
  if (tool === "add-watermark") return (
    <div className="space-y-4">
      <TextSetting label="Watermark text" value={options.watermarkText} placeholder="CONFIDENTIAL" onChange={(watermarkText) => onChange({ watermarkText })} hint="Use {page}, {total}, {date} or {file} to fill in details." />
      <SegmentedControl label="Layout" value={options.watermarkLayout} options={[{ value: "center", label: "Once, centred" }, { value: "tile", label: "Tiled" }]} onChange={(value) => onChange({ watermarkLayout: value as PageToolOptions["watermarkLayout"] })} />
      <SegmentedControl label="Angle" value={String(options.watermarkAngle)} options={[{ value: "0", label: "Level" }, { value: "45", label: "45°" }, { value: "90", label: "Upright" }]} onChange={(value) => onChange({ watermarkAngle: Number(value) })} />
      <SegmentedControl label="Strength" value={String(options.watermarkOpacity)} options={[{ value: "0.1", label: "Faint" }, { value: "0.2", label: "Light" }, { value: "0.4", label: "Strong" }]} onChange={(value) => onChange({ watermarkOpacity: Number(value) })} />
      <div className="grid grid-cols-2 gap-3">
        <NumberSetting label="Size" value={options.watermarkSize} suffix="pt" min={8} max={200} onChange={(watermarkSize) => onChange({ watermarkSize })} />
        <ColorSetting label="Colour" value={options.textColor} onChange={(textColor) => onChange({ textColor })} />
      </div>
      <PagesSetting options={options} onChange={onChange} />
    </div>
  )
  if (tool === "page-numbers") return (
    <div className="space-y-4">
      <SelectSetting label="Format" value={options.numberFormat} options={[{ value: "n", label: "1, 2, 3" }, { value: "n-of-total", label: "1 / 12" }, { value: "page-n", label: "Page 1" }, { value: "page-n-of-total", label: "Page 1 of 12" }]} onChange={(value) => onChange({ numberFormat: value as PageToolOptions["numberFormat"] })} />
      <SelectSetting label="Position" value={options.numberPosition} options={positionOptions} onChange={(value) => onChange({ numberPosition: value as EdgePosition })} />
      <div className="grid grid-cols-3 gap-3">
        <NumberSetting label="Start at" value={options.startNumber} suffix="" min={0} max={99999} onChange={(startNumber) => onChange({ startNumber })} />
        <NumberSetting label="Size" value={options.fontSize} suffix="pt" min={6} max={48} onChange={(fontSize) => onChange({ fontSize })} />
        <ColorSetting label="Colour" value={options.textColor} onChange={(textColor) => onChange({ textColor })} />
      </div>
      <PagesSetting options={options} onChange={onChange} hint="Numbering counts only these pages, so a cover can stay unnumbered." />
    </div>
  )
  if (tool === "header-footer") return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-2">
        {EDGE_POSITIONS.map((position) => (
          <label key={position} className="block min-w-0">
            <span className="text-[11px] font-medium tracking-[0.04em] text-muted-foreground">{positionLabels[position]}</span>
            <input value={options.headerFooter[position]} onChange={(event) => onChange({ headerFooter: { ...options.headerFooter, [position]: event.target.value } })} className={cn(fieldControlClassName, "mt-1 px-2 text-[11px]")} />
          </label>
        ))}
      </div>
      <SettingNote>Fill in any slot. {"{n}"} is the page number, {"{total}"} the page count, {"{date}"} today’s date and {"{file}"} the file name.</SettingNote>
      <div className="grid grid-cols-3 gap-3">
        <NumberSetting label="Start at" value={options.startNumber} suffix="" min={0} max={99999} onChange={(startNumber) => onChange({ startNumber })} />
        <NumberSetting label="Size" value={options.fontSize} suffix="pt" min={6} max={48} onChange={(fontSize) => onChange({ fontSize })} />
        <ColorSetting label="Colour" value={options.textColor} onChange={(textColor) => onChange({ textColor })} />
      </div>
      <PagesSetting options={options} onChange={onChange} />
    </div>
  )
  if (tool === "bates-numbering") return (
    <div className="space-y-4">
      <TextSetting label="Prefix" value={options.batesPrefix} placeholder="ACME-" onChange={(batesPrefix) => onChange({ batesPrefix })} hint="Written before every number, for example a case or client code." />
      <div className="grid grid-cols-2 gap-3">
        <NumberSetting label="Start at" value={options.startNumber} suffix="" min={0} max={999999999} onChange={(startNumber) => onChange({ startNumber })} />
        <SelectSetting label="Digits" value={String(options.batesDigits)} options={[3, 4, 5, 6, 7, 8].map((digits) => ({ value: String(digits), label: `${digits} digits` }))} onChange={(value) => onChange({ batesDigits: Number(value) })} />
      </div>
      <SelectSetting label="Position" value={options.batesPosition} options={positionOptions} onChange={(value) => onChange({ batesPosition: value as EdgePosition })} />
      <div className="grid grid-cols-2 gap-3">
        <NumberSetting label="Size" value={options.fontSize} suffix="pt" min={6} max={48} onChange={(fontSize) => onChange({ fontSize })} />
        <ColorSetting label="Colour" value={options.textColor} onChange={(textColor) => onChange({ textColor })} />
      </div>
      <SettingNote>The first page will read <span className="font-mono text-foreground">{batesPreview(options)}</span>.</SettingNote>
    </div>
  )
  if (tool === "delete-pages") return <TextSetting label="Pages to delete" value={options.removePages} placeholder={pageCount ? `2, 4-${Math.max(4, pageCount)}` : "2, 4-6"} onChange={(removePages) => onChange({ removePages })} hint={pageCount ? `This PDF has ${plural(pageCount, "page")}. At least one has to stay.` : "Separate pages and ranges with commas."} />
  if (tool === "extract-pages") return <TextSetting label="Pages to keep" value={options.extractPages} placeholder={pageCount ? `1-${Math.min(3, pageCount)}` : "1-3, 7"} onChange={(extractPages) => onChange({ extractPages })} hint="They’re saved in the order you list them." />
  if (tool === "remove-annotations") return <ToggleSetting label="Keep links" description="Clickable links stay working. Turn off to remove them too." checked={options.keepLinks} onChange={(keepLinks) => onChange({ keepLinks })} />
  if (tool === "flatten-pdf") return <SettingNote>Filled form fields, comments, highlights and stamps become part of the page. Links keep working. Password fields and hidden fields are removed, so their values are never printed on the page.</SettingNote>
  if (tool === "repair-pdf") return <SettingNote>qpdf rewrites the file first; if its index is broken, the pages are found by scanning the file and saved into a fresh PDF. Encrypted files need unlocking first.</SettingNote>
  if (tool === "reverse-pages") return <SettingNote>Every page is kept; only the order changes.</SettingNote>
  if (tool === "background-color") return (
    <div className="space-y-4">
      <ColorSetting label="Background colour" value={options.backgroundColor} onChange={(backgroundColor) => onChange({ backgroundColor })} />
      <PagesSetting options={options} onChange={onChange} />
      <SettingNote>The colour goes behind the page, so it shows through white areas. Scanned pages are pictures with their own white paper, so they won’t change.</SettingNote>
    </div>
  )
  if (tool === "duplex-collate") return (
    <div className="space-y-4">
      <ToggleSetting label="Backs are in reverse order" description="Turn on if you flipped the whole stack over to scan the backs, so the last back came first. Most scanners do this." checked={options.backsReversed} onChange={(backsReversed) => onChange({ backsReversed })} />
      {pageCount > 0 && (pageCount % 2 === 1
        ? <p className="rounded-xl border border-destructive/20 bg-destructive/10 px-3 py-3 text-[11px] leading-5 text-destructive">This PDF has {plural(pageCount, "page")}. Every front needs a back, so the count must be even.</p>
        : <SettingNote>Pages 1–{pageCount / 2} are the fronts and pages {pageCount / 2 + 1}–{pageCount} the backs. The result goes front 1, back 1, front 2, back 2…</SettingNote>)}
    </div>
  )
  if (tool === "combine-one-page") return (
    <div className="space-y-4">
      <SegmentedControl label="Direction" value={options.combineDirection} options={[{ value: "vertical", label: "Top to bottom" }, { value: "horizontal", label: "Side by side" }]} onChange={(value) => onChange({ combineDirection: value as PageToolOptions["combineDirection"] })} />
      <NumberSetting label="Gap between pages" value={options.combineGapMm} suffix="mm" min={0} max={100} onChange={(combineGapMm) => onChange({ combineGapMm })} />
      <ToggleSetting label="Line between pages" description="A thin grey line where one page ends and the next begins." checked={options.combineSeparator} onChange={(combineSeparator) => onChange({ combineSeparator })} />
      <SettingNote>PDF pages can be at most 5 metres long, so a very long result is shrunk evenly to fit.</SettingNote>
    </div>
  )
  if (tool === "fix-page-size") return (
    <div className="space-y-4">
      <SelectSetting label="Paper" value={options.fitSize} onChange={(value) => onChange({ fitSize: value as PaperSize })} options={(Object.keys(paperLabels) as PaperSize[]).map((value) => ({ value, label: paperLabels[value] }))} />
      <SegmentedControl label="Orientation" value={options.fitOrientation} options={[{ value: "auto", label: "Match page" }, { value: "portrait", label: "Portrait" }, { value: "landscape", label: "Landscape" }]} onChange={(value) => onChange({ fitOrientation: value as PageToolOptions["fitOrientation"] })} />
      <SegmentedControl label="Scaling" value={options.fitMode} options={[{ value: "fit", label: "Fit whole page" }, { value: "fill", label: "Fill the paper" }]} onChange={(value) => onChange({ fitMode: value as PageToolOptions["fitMode"] })} />
      <ColorSetting label="Margin colour" value={options.fitBackground} onChange={(fitBackground) => onChange({ fitBackground })} />
      <SettingNote>{options.fitMode === "fit" ? "Each page is shown whole and centred; any spare space gets the margin colour." : "Each page fills the paper; edges that don’t fit are cut off."}</SettingNote>
    </div>
  )
  if (tool === "rotate-custom") return (
    <div className="space-y-4">
      <NumberSetting label="Angle, clockwise" value={options.rotateAngle} suffix="°" min={-360} max={360} onChange={(rotateAngle) => onChange({ rotateAngle })} />
      <SegmentedControl label="Quick pick" value={String(options.rotateAngle)} options={[{ value: "-5", label: "−5°" }, { value: "5", label: "5°" }, { value: "45", label: "45°" }, { value: "90", label: "90°" }]} onChange={(value) => onChange({ rotateAngle: Number(value) })} />
      <PagesSetting options={options} onChange={onChange} />
      <SettingNote>Use a negative angle to turn anticlockwise. Text stays sharp and selectable.</SettingNote>
    </div>
  )
  if (tool === "overlay-pdf") return (
    <div className="space-y-4">
      <SegmentedControl label="Second PDF goes" value={options.overlayMode} options={[{ value: "overlay", label: "On top" }, { value: "underlay", label: "Underneath" }]} onChange={(value) => onChange({ overlayMode: value as PageToolOptions["overlayMode"] })} />
      <ToggleSetting label="Repeat the second PDF" description="Use its pages again from the start when it’s shorter, such as a one-page letterhead on every page." checked={options.overlayRepeat} onChange={(overlayRepeat) => onChange({ overlayRepeat })} />
      <SettingNote>The first PDF is the main document. Each layer page is centred on its page, at its own size.</SettingNote>
    </div>
  )
  if (tool === "posterize-pdf") return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3">
        <NumberSetting label="Rows" value={options.posterRows} suffix="" min={1} max={8} onChange={(posterRows) => onChange({ posterRows })} />
        <NumberSetting label="Columns" value={options.posterColumns} suffix="" min={1} max={8} onChange={(posterColumns) => onChange({ posterColumns })} />
      </div>
      <NumberSetting label="Overlap for taping" value={options.posterOverlapMm} suffix="mm" min={0} max={50} onChange={(posterOverlapMm) => onChange({ posterOverlapMm })} />
      {options.posterRows * options.posterColumns < 2
        ? <p className="rounded-xl border border-destructive/20 bg-destructive/10 px-3 py-3 text-[11px] leading-5 text-destructive">Choose at least 2 tiles.</p>
        : <SettingNote>Each page becomes {options.posterRows * options.posterColumns} sheets{pageCount ? `, ${pageCount * options.posterRows * options.posterColumns} in all` : ""}, ordered left to right, top row first. The poster is {options.posterColumns}× wider and {options.posterRows}× taller than the page.</SettingNote>}
    </div>
  )
  if (tool === "page-labels") return <PageLabelRules rules={options.labelRules} pageCount={pageCount} onChange={(labelRules) => onChange({ labelRules })} />
  return null
}

function labelPreview(rule: PageLabelRule, offset: number) {
  const n = rule.start + offset
  const letters = (value: number) => String.fromCharCode(97 + ((value - 1) % 26)).repeat(Math.floor((value - 1) / 26) + 1)
  const roman = (value: number) => {
    let left = value, out = ""
    for (const [size, mark] of [[1000, "m"], [900, "cm"], [500, "d"], [400, "cd"], [100, "c"], [90, "xc"], [50, "l"], [40, "xl"], [10, "x"], [9, "ix"], [5, "v"], [4, "iv"], [1, "i"]] as const) {
      while (left >= size) { out += mark; left -= size }
    }
    return out
  }
  const body = { decimal: String(n), "roman-lower": roman(n), "roman-upper": roman(n).toUpperCase(), "letters-lower": letters(n), "letters-upper": letters(n).toUpperCase(), none: "" }[rule.style]
  return `${rule.prefix}${body}`
}

function PageLabelRules({ rules, pageCount, onChange }: { rules: PageLabelRule[]; pageCount: number; onChange: (rules: PageLabelRule[]) => void }) {
  const update = (index: number, patch: Partial<PageLabelRule>) => onChange(rules.map((rule, at) => at === index ? { ...rule, ...patch } : rule))
  const sorted = [...rules].sort((a, b) => a.fromPage - b.fromPage)
  const beyond = pageCount > 0 && rules.some((rule) => rule.fromPage > pageCount)
  return (
    <div className="space-y-3">
      {rules.map((rule, index) => (
        <fieldset key={index} className="space-y-2 rounded-xl border border-border bg-background/30 p-3" aria-label={`Rule ${index + 1}`}>
          <div className="flex items-center justify-between">
            <legend className="text-[11px] font-medium tracking-[0.08em] text-muted-foreground uppercase">Rule {index + 1}</legend>
            {rules.length > 1 && <RowAction label={`Remove rule ${index + 1}`} tone="danger" onClick={() => onChange(rules.filter((_, at) => at !== index))}><Trash2 aria-hidden="true" /></RowAction>}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <NumberSetting label="From page" value={rule.fromPage} suffix="" min={1} max={100000} onChange={(fromPage) => update(index, { fromPage })} />
            <NumberSetting label="First number" value={rule.start} suffix="" min={1} max={1000000} onChange={(start) => update(index, { start })} />
          </div>
          <SelectSetting label="Style" value={rule.style} onChange={(style) => update(index, { style: style as PageLabelStyle })} options={PAGE_LABEL_STYLES.map((value) => ({ value, label: labelStyleNames[value] }))} />
          <TextSetting label="Prefix" value={rule.prefix} placeholder="e.g. A-" onChange={(prefix) => update(index, { prefix: prefix.slice(0, 100) })} hint={`Shows as ${[0, 1, 2].map((offset) => labelPreview(rule, offset) || "(blank)").join(", ")}…`} />
        </fieldset>
      ))}
      {rules.length < 100 && (
        <button type="button" onClick={() => onChange([...rules, { fromPage: Math.min(Math.max(1, pageCount), Math.max(...rules.map((rule) => rule.fromPage)) + 1), style: "decimal", prefix: "", start: 1 }])} className="flex min-h-9 w-full items-center justify-center gap-2 rounded-xl border border-dashed border-border px-3 py-2 text-[11px] font-medium text-muted-foreground outline-none hover:border-foreground/30 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
          <Plus className="size-3.5" aria-hidden="true" /> Add a rule
        </button>
      )}
      {beyond
        ? <p className="rounded-xl border border-destructive/20 bg-destructive/10 px-3 py-3 text-[11px] leading-5 text-destructive">This PDF has {plural(pageCount, "page")}; a rule starts after the last page.</p>
        : <SettingNote>Each rule runs until the next one starts{sorted[0]?.fromPage > 1 ? "; pages before the first rule get plain numbers" : ""}. Viewers such as Acrobat and Chrome show these labels in the page box.</SettingNote>}
    </div>
  )
}

function PagesSetting({ options, hint, onChange }: { options: PageToolOptions; hint?: string; onChange: (patch: Partial<PageToolOptions>) => void }) {
  return <TextSetting label="Pages" value={options.stampPages} placeholder="all" onChange={(stampPages) => onChange({ stampPages })} hint={hint ?? "“all”, or pages such as 2-5, 8."} />
}

function ColorSetting({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return <ColorField label={label} value={value} onChange={onChange} />
}


function SegmentedControl({ label, value, options, onChange, columns }: { label: string; value: string; options: { value: string; label: string }[]; onChange: (value: string) => void; columns?: number }) {
  return <SegmentedField label={label} value={value} options={options} onChange={onChange} columns={columns} />
}

function TextSetting({ label, value, placeholder, hint, onChange }: { label: string; value: string; placeholder: string; hint: string; onChange: (value: string) => void }) {
  return <TextField label={label} value={value} placeholder={placeholder} hint={hint} onChange={(event) => onChange(event.target.value)} />
}

function SelectSetting({ label, value, options, onChange }: { label: string; value: string; options: { value: string; label: string }[]; onChange: (value: string) => void }) {
  return <SelectField label={label} value={value} options={options} onChange={(event) => onChange(event.target.value)} />
}

function NumberSetting({ label, value, suffix, min = 0, max = 50, onChange }: { label: string; value: number; suffix: string; min?: number; max?: number; onChange: (value: number) => void }) {
  return <TextField label={label} type="number" min={min} max={max} step={1} value={value} suffix={suffix} onChange={(event) => onChange(Math.max(min, Math.min(max, Number(event.target.value))))} />
}

function ToggleSetting({ label, description, checked, onChange }: { label: string; description: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return <ToggleField label={label} description={description} checked={checked} onChange={onChange} />
}


function SheetSizeSetting({ options, onChange }: { options: PageToolOptions; onChange: (patch: Partial<PageToolOptions>) => void }) {
  return <SegmentedControl label="Paper" value={options.sheetSize} options={[{ value: "a4", label: "A4" }, { value: "letter", label: "US Letter" }]} onChange={(value) => onChange({ sheetSize: value as PageToolOptions["sheetSize"] })} />
}
