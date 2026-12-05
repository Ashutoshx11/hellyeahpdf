"use client"

import * as React from "react"
import { ArrowDown, ArrowUp, ImagePlus, Images, Plus, Trash2 } from "lucide-react"

import { acceptSources, documentError, IMAGE_LIMITS, validateImageSources, type PdfJobRequest, type PdfProgress } from "@/lib/document-runtime/contracts"
import { downloadPdfArtifact } from "@/lib/document-runtime/exports/download"
import { PdfWorkerClient } from "@/lib/document-runtime/jobs/worker-client"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { useToolMemory } from "@/lib/workspace/tool-memory"
import { ActionButton } from "@/components/ui/action-button"
import { DropZone, InspectorNote, InspectorSection, RowAction, SegmentedField, ToolAction, ToolAlert, ToolColumns, ToolPanel, ToolProgress, ToolResult } from "@/components/workspace/tool-kit"
import { ToolPage, InspectorPanel, InspectorHeader } from "@/components/workspace/page-layout"

type SelectedImage = { id: string; file: File; previewUrl: string }
type PageSize = Extract<PdfJobRequest, { operation: "pdf.from-images" }>["pageSize"]
type Margin = Extract<PdfJobRequest, { operation: "pdf.from-images" }>["margin"]
type Output = { blob: Blob; fileName: string; pageCount: number }

const accept = "image/jpeg,image/png,image/webp,image/gif,image/bmp,image/avif,.jpg,.jpeg,.png,.webp,.gif,.bmp,.avif,.heic,.heif"

function formatBytes(bytes: number) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / (1024 * 1024)).toFixed(bytes > 10 * 1024 * 1024 ? 0 : 1)} MB`
}

function workerProgress(event: PdfProgress) {
  if (event.stage === "saving") return 90
  if (event.stage === "validating") return 96
  return event.total ? 6 + Math.round(((event.completed ?? 0) / event.total) * 80) : 6
}

export function ImagesToPdfPage({ route }: { route: WorkspaceRoute }) {
  const [images, setImages] = useToolMemory<SelectedImage[]>("images-to-pdf:images", [], { revive: (list) => list.map((image) => ({ ...image, previewUrl: URL.createObjectURL(image.file) })) })
  const [pageSize, setPageSize] = useToolMemory<PageSize>("images-to-pdf:page-size", "a4")
  const [margin, setMargin] = useToolMemory<Margin>("images-to-pdf:margin", "small")
  const [isProcessing, setIsProcessing] = React.useState(false)
  const [progress, setProgress] = React.useState(0)
  const [error, setError] = React.useState<string | null>(null)
  const [output, setOutput] = useToolMemory<Output | null>("images-to-pdf:output", null)
  const inputRef = React.useRef<HTMLInputElement>(null)
  const clientRef = React.useRef<PdfWorkerClient | null>(null)
  // Thumbnails stay valid while the images are remembered; each one is revoked when its image is removed.
  React.useEffect(() => () => clientRef.current?.dispose(), [])

  const totalSize = images.reduce((sum, image) => sum + image.file.size, 0)

  function changed() {
    setOutput(null)
    setError(null)
  }

  function addFiles(fileList: FileList | File[]) {
    const incoming = Array.from(fileList).map((file) => ({ id: crypto.randomUUID(), file }))
    if (!incoming.length || isProcessing) return
    changed()
    // Same checks the worker runs, so a bad pick is named before anything is read; the other images are added.
    const { accepted, rejected } = acceptSources(images, incoming, validateImageSources)
    setError(rejected)
    const added = accepted.map((item) => {
      const previewUrl = URL.createObjectURL(item.file)
      return { ...item, previewUrl }
    })
    setImages((current) => [...current, ...added])
  }

  function removeImage(id: string) {
    const removed = images.find((image) => image.id === id)
    if (removed) {
      URL.revokeObjectURL(removed.previewUrl)
    }
    setImages((current) => current.filter((image) => image.id !== id))
    changed()
  }

  function moveImage(index: number, direction: -1 | 1) {
    setImages((current) => {
      const target = index + direction
      if (target < 0 || target >= current.length) return current
      const reordered = [...current]
      ;[reordered[index], reordered[target]] = [reordered[target], reordered[index]]
      return reordered
    })
    changed()
  }

  async function convert() {
    if (!images.length || isProcessing) return
    setIsProcessing(true)
    setProgress(2)
    changed()
    try {
      if (!clientRef.current) clientRef.current = new PdfWorkerClient()
      const request: PdfJobRequest = {
        version: 1, jobId: crypto.randomUUID(), sessionId: crypto.randomUUID(), revision: 0,
        operation: "pdf.from-images", pageSize, margin, sources: images.map(({ id, file }) => ({ id, file })),
      }
      const result = await clientRef.current.run(request, (event) => setProgress(workerProgress(event)))
      if (result.operation !== "pdf.from-images") throw new Error("The PDF worker returned an unexpected result. Please retry.")
      const next = { blob: result.artifact.blob, fileName: result.artifact.fileName, pageCount: result.artifact.pageCount }
      setProgress(100)
      setOutput(next)
      downloadPdfArtifact(next.blob, next.fileName)
    } catch (caught) {
      setError(caught instanceof Error && !("code" in caught) ? caught.message : documentError(caught).message)
      setProgress(0)
    } finally {
      setIsProcessing(false)
    }
  }

  const choose = () => inputRef.current?.click()
  function startOver() {
    images.forEach((image) => URL.revokeObjectURL(image.previewUrl))
    setImages([])
    changed()
  }

  return (
    <ToolPage eyebrow={route.section} title={route.title} description={route.description}>
      <input ref={inputRef} className="sr-only" type="file" accept={accept} multiple tabIndex={-1} aria-label="Choose images" onChange={(event) => { if (event.target.files) addFiles(event.target.files); event.target.value = "" }} />
      <ToolColumns inspector={
        <InspectorPanel>
          <InspectorHeader icon={<Images aria-hidden="true" />} eyebrow="One image per page" title="Output settings" description="JPG and PNG are placed as-is, with no re-compression. Other formats are converted losslessly." />
          <InspectorSection>
            <SegmentedField label="Page size" value={pageSize} onChange={(value) => { setPageSize(value as PageSize); changed() }} options={[{ value: "a4", label: "A4" }, { value: "letter", label: "Letter" }, { value: "image", label: "Fit image" }]} />
            <SegmentedField label="Margin" value={margin} onChange={(value) => { setMargin(value as Margin); changed() }} options={[{ value: "none", label: "None" }, { value: "small", label: "Small" }, { value: "large", label: "Large" }]} />
          </InspectorSection>
          {isProcessing && <ToolProgress label="Processing locally" percent={progress} />}
          <ToolAction onClick={() => void convert()} disabled={!images.length || isProcessing} busy={isProcessing} busyLabel="Working…">Create PDF</ToolAction>
          {error && <ToolAlert>{error}</ToolAlert>}
          {output && !error && (
            <ToolResult title={`${output.pageCount} page${output.pageCount === 1 ? "" : "s"} · ${formatBytes(output.blob.size)}`} fileName={output.fileName} onDownload={() => downloadPdfArtifact(output.blob, output.fileName)} onStartOver={startOver} />
          )}
          <InspectorNote>Processing happens in this tab. Images are never uploaded or retained.</InspectorNote>
        </InspectorPanel>
      }>
        <ToolPanel
          id="selected-images-heading"
          title="Your images"
          busy={isProcessing}
          description={images.length ? `${images.length} image${images.length === 1 ? "" : "s"} · ${formatBytes(totalSize)} · one page each, top to bottom` : "JPG, PNG, WebP, GIF, BMP or AVIF"}
          actions={images.length > 0 && <ActionButton tone="secondary" size="md" onClick={choose} disabled={isProcessing}><Plus className="size-4" aria-hidden="true" /> Add images</ActionButton>}
          onDragOver={(event) => { if (images.length && event.dataTransfer.types.includes("Files")) event.preventDefault() }}
          onDrop={(event) => { if (images.length && event.dataTransfer.files.length) { event.preventDefault(); addFiles(event.dataTransfer.files) } }}
        >
          {images.length === 0 ? (
            <DropZone icon={<ImagePlus aria-hidden="true" />} title="Drop images here" hint={`or choose up to ${IMAGE_LIMITS.maximumFiles} from this device`} action="Choose images" limits="Maximum 50 MB per image · phone photos keep their orientation" onChoose={choose} onFiles={(list) => addFiles(list)} />
          ) : (
            <ol className="grid grid-cols-2 gap-3 @lg:grid-cols-3 @3xl:grid-cols-4" aria-label="Page order">
              {images.map((image, index) => (
                <li key={image.id} className="flex h-fit flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
                  <span className="relative block aspect-[3/4] overflow-hidden bg-muted/40">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={image.previewUrl} alt={`Page ${index + 1}: ${image.file.name}`} className="develop-in absolute inset-0 h-full w-full object-contain p-2" />
                    <span className="absolute top-2 left-2 rounded-md bg-background/85 px-1.5 py-0.5 text-[11px] font-medium text-foreground tabular-nums">{index + 1}</span>
                  </span>
                  <span className="flex items-center gap-0.5 border-t border-border px-2 py-1">
                    <span className="min-w-0 flex-1 truncate text-[11px]" title={image.file.name}>{image.file.name}</span>
                    <RowAction label={`Move ${image.file.name} earlier`} disabled={isProcessing || index === 0} onClick={() => moveImage(index, -1)}><ArrowUp aria-hidden="true" /></RowAction>
                    <RowAction label={`Move ${image.file.name} later`} disabled={isProcessing || index === images.length - 1} onClick={() => moveImage(index, 1)}><ArrowDown aria-hidden="true" /></RowAction>
                    <RowAction label={`Remove ${image.file.name}`} tone="danger" disabled={isProcessing} onClick={() => removeImage(image.id)}><Trash2 aria-hidden="true" /></RowAction>
                  </span>
                </li>
              ))}
            </ol>
          )}
        </ToolPanel>
      </ToolColumns>
    </ToolPage>
  )
}
