"use client"

import * as React from "react"
import {
  ArrowDown,
  ArrowUp,
  Camera,
  FileImage,
  Plus,
  RotateCcw,
  RotateCw,
  ScanLine,
  Trash2,
} from "lucide-react"

import { useToolMemory } from "@/lib/workspace/tool-memory"
import { adaptiveThreshold, detectPageQuad, estimateSkew, warpPerspective, type Pixels } from "../model/scan-geometry"
import { ActionButton } from "@/components/ui/action-button"
import { ToolPage, PrivacyNote, InspectorPanel, InspectorHeader } from "@/components/workspace/page-layout"
import { DropZone, InspectorNote, InspectorSection, SegmentedField, ToolAction, ToolAlert } from "@/components/workspace/tool-kit"

type ColorMode = "color" | "grayscale" | "black-white"

type ScanPage = {
  id: string
  file: File
  previewUrl: string
  rotation: number
}

const colorModes: { value: ColorMode; label: string }[] = [
  { value: "color", label: "Color" },
  { value: "grayscale", label: "Grayscale" },
  { value: "black-white", label: "B&W" },
]

type ActiveWorkflow = {
  name: string
  steps: string[]
}

function subscribeToActiveWorkflow() {
  return () => undefined
}

function getActiveWorkflowSnapshot() {
  return window.localStorage.getItem("hell-yeah-pdf-active-workflow") ?? ""
}

function getActiveWorkflowServerSnapshot() {
  return ""
}

function parseActiveWorkflow(value: string): ActiveWorkflow | null {
  try {
    const workflow = JSON.parse(value)
    return workflow && typeof workflow.name === "string" && Array.isArray(workflow.steps) ? workflow : null
  } catch {
    return null
  }
}

// Plenty for an A4 page at 300+ DPI; bigger photos are scaled down first so clean-up stays quick.
const MAX_SIDE = 4000

function pixelsCanvas(pixels: Pixels) {
  const canvas = document.createElement("canvas")
  canvas.width = pixels.width
  canvas.height = pixels.height
  canvas.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(pixels.data), pixels.width, pixels.height), 0, 0)
  return canvas
}

/**
 * Turns one photo into a clean page: the user's rotation, then (with `autoEdges`) the sheet is found and
 * flattened, or, when the photo is already just the page, tilted text is straightened. Colour comes last.
 */
async function prepareImage(page: ScanPage, mode: ColorMode, optimize: boolean, autoEdges: boolean) {
  const bitmap = await createImageBitmap(page.file)
  const quarterTurns = ((page.rotation % 360) + 360) % 360
  const sideways = quarterTurns === 90 || quarterTurns === 270
  const fit = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height))
  const drawnWidth = Math.round(bitmap.width * fit)
  const drawnHeight = Math.round(bitmap.height * fit)
  let canvas = document.createElement("canvas")
  canvas.width = sideways ? drawnHeight : drawnWidth
  canvas.height = sideways ? drawnWidth : drawnHeight

  const context = canvas.getContext("2d", { willReadFrequently: true })
  if (!context) throw new Error("Your browser could not prepare this page.")

  context.translate(canvas.width / 2, canvas.height / 2)
  context.rotate((quarterTurns * Math.PI) / 180)
  context.drawImage(bitmap, -drawnWidth / 2, -drawnHeight / 2, drawnWidth, drawnHeight)
  bitmap.close()

  if (autoEdges) {
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height)
    const quad = detectPageQuad(pixels)
    if (quad) canvas = pixelsCanvas(warpPerspective(pixels, quad, MAX_SIDE))
    else {
      const skew = estimateSkew(pixels)
      if (Math.abs(skew) >= 0.3) {
        // Rotate back by the measured tilt, onto white so the new corners look like paper.
        const straight = document.createElement("canvas")
        straight.width = canvas.width
        straight.height = canvas.height
        const target = straight.getContext("2d")!
        target.fillStyle = "#fff"
        target.fillRect(0, 0, straight.width, straight.height)
        target.translate(straight.width / 2, straight.height / 2)
        target.rotate((-skew * Math.PI) / 180)
        target.drawImage(canvas, -canvas.width / 2, -canvas.height / 2)
        canvas = straight
      }
    }
  }

  if (mode !== "color") {
    const target = canvas.getContext("2d", { willReadFrequently: true })!
    const pixels = target.getImageData(0, 0, canvas.width, canvas.height)
    if (mode === "black-white") {
      target.putImageData(new ImageData(new Uint8ClampedArray(adaptiveThreshold(pixels).data), canvas.width, canvas.height), 0, 0)
    } else {
      for (let index = 0; index < pixels.data.length; index += 4) {
        const gray = Math.round(pixels.data[index] * 0.299 + pixels.data[index + 1] * 0.587 + pixels.data[index + 2] * 0.114)
        pixels.data[index] = gray
        pixels.data[index + 1] = gray
        pixels.data[index + 2] = gray
      }
      target.putImageData(pixels, 0, 0)
    }
  }

  const format = optimize ? "image/jpeg" : "image/png"
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((result) => result ? resolve(result) : reject(new Error("Could not process this page.")), format, optimize ? 0.76 : undefined)
  })

  return { bytes: new Uint8Array(await blob.arrayBuffer()), format }
}

export function ScanDocumentPage() {
  const [pages, setPages] = useToolMemory<ScanPage[]>("scan-document:pages", [], { revive: (list) => list.map((page) => ({ ...page, previewUrl: URL.createObjectURL(page.file) })) })
  const [selectedColorMode, setSelectedColorMode] = useToolMemory<ColorMode | null>("scan-document:color-mode", null)
  const [edges, setEdges] = useToolMemory<"auto" | "off">("scan-document:edges", "auto")
  const [isExporting, setIsExporting] = React.useState(false)
  const [message, setMessage] = React.useState<string | null>(null)
  const uploadInputRef = React.useRef<HTMLInputElement>(null)
  const cameraInputRef = React.useRef<HTMLInputElement>(null)
  const activeWorkflowSnapshot = React.useSyncExternalStore(
    subscribeToActiveWorkflow,
    getActiveWorkflowSnapshot,
    getActiveWorkflowServerSnapshot
  )
  const activeWorkflow = React.useMemo(() => parseActiveWorkflow(activeWorkflowSnapshot), [activeWorkflowSnapshot])
  const colorMode = selectedColorMode ?? (activeWorkflow?.steps.includes("grayscale") ? "grayscale" : "color")
  const optimize = activeWorkflow?.steps.includes("compress") ?? false

  // Thumbnails stay valid while the pages are remembered; each one is revoked when its page is removed.
  function addFiles(fileList: FileList | null) {
    if (!fileList?.length) return

    const nextPages = Array.from(fileList)
      .filter((file) => file.type.startsWith("image/"))
      .map((file) => {
        const previewUrl = URL.createObjectURL(file)
        return { id: crypto.randomUUID(), file, previewUrl, rotation: 0 }
      })

    setPages((current) => [...current, ...nextPages])
    setMessage(nextPages.length ? `${nextPages.length} page${nextPages.length === 1 ? "" : "s"} added.` : "Choose image files to continue.")
  }

  function movePage(index: number, direction: -1 | 1) {
    setPages((current) => {
      const target = index + direction
      if (target < 0 || target >= current.length) return current
      const reordered = [...current]
      ;[reordered[index], reordered[target]] = [reordered[target], reordered[index]]
      return reordered
    })
  }

  function rotatePage(id: string) {
    setPages((current) => current.map((page) => page.id === id ? { ...page, rotation: (page.rotation + 90) % 360 } : page))
  }

  function removePage(id: string) {
    setPages((current) => {
      const removed = current.find((page) => page.id === id)
      if (removed) URL.revokeObjectURL(removed.previewUrl)
      return current.filter((page) => page.id !== id)
    })
  }

  async function exportPdf() {
    if (!pages.length || isExporting) return
    setIsExporting(true)
    setMessage("Preparing your PDF…")

    try {
      const { PDFDocument } = await import("pdf-lib")
      const pdfDocument = await PDFDocument.create()

      for (const [index, page] of pages.entries()) {
        setMessage(`Cleaning up page ${index + 1} of ${pages.length}…`)
        // Let the message paint before the pixel work on this page starts.
        await new Promise((resolve) => setTimeout(resolve, 0))
        const prepared = await prepareImage(page, colorMode, optimize, edges === "auto")
        const image = prepared.format === "image/jpeg"
          ? await pdfDocument.embedJpg(prepared.bytes)
          : await pdfDocument.embedPng(prepared.bytes)
        const isLandscape = image.width > image.height
        const pageSize: [number, number] = isLandscape ? [841.89, 595.28] : [595.28, 841.89]
        const pdfPage = pdfDocument.addPage(pageSize)
        const margin = 24
        const scale = Math.min(
          (pageSize[0] - margin * 2) / image.width,
          (pageSize[1] - margin * 2) / image.height
        )
        const width = image.width * scale
        const height = image.height * scale
        pdfPage.drawImage(image, {
          x: (pageSize[0] - width) / 2,
          y: (pageSize[1] - height) / 2,
          width,
          height,
        })
      }

      const saved = await pdfDocument.save()
      const blob = new Blob([new Uint8Array(saved)], { type: "application/pdf" })
      const downloadUrl = URL.createObjectURL(blob)
      const link = document.createElement("a")
      link.href = downloadUrl
      link.download = `hell-yeah-scan-${new Date().toISOString().slice(0, 10)}.pdf`
      link.click()
      URL.revokeObjectURL(downloadUrl)
      setMessage("PDF downloaded. Your files never left this device.")
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not create the PDF. Please try again.")
    } finally {
      setIsExporting(false)
    }
  }

  return (
    <ToolPage eyebrow="Scan & Workflow" title="Scan Document" description="Capture or add page photos, arrange them, and export one polished PDF." className="flex flex-1 flex-col" header={
      <div className="flex flex-wrap items-center gap-2">
        {activeWorkflow && <span className="rounded-full border border-primary/20 bg-primary/[0.07] px-2.5 py-1 text-[11px] text-primary">{activeWorkflow.name}</span>}
        <PrivacyNote />
      </div>
    }>

      <div className="mt-8 grid flex-1 items-start gap-5 @4xl:grid-cols-[minmax(0,1fr)_300px]">
        <section className="placeholder-panel overflow-hidden rounded-3xl" aria-labelledby="scan-pages-heading">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-4 sm:px-5">
            <div>
              <h2 id="scan-pages-heading" className="text-[13px]/[18px] font-medium">Pages</h2>
              <p className="mt-1 text-[12px]/[16px] text-muted-foreground">{pages.length ? `${pages.length} page${pages.length === 1 ? "" : "s"} ready` : "JPG, PNG, or WebP"}</p>
            </div>
            <div className="flex gap-2">
              <ActionButton tone="secondary" size="md" onClick={() => cameraInputRef.current?.click()}>
                <Camera className="size-4" aria-hidden="true" /> Capture
              </ActionButton>
              <ActionButton size="md" onClick={() => uploadInputRef.current?.click()}>
                <Plus className="size-4" aria-hidden="true" /> Add pages
              </ActionButton>
            </div>
          </div>

          <input ref={uploadInputRef} className="sr-only" type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={(event) => { addFiles(event.target.files); event.target.value = "" }} />
          <input ref={cameraInputRef} className="sr-only" type="file" accept="image/*" capture="environment" onChange={(event) => { addFiles(event.target.files); event.target.value = "" }} />

          {pages.length === 0 ? (
            <div className="p-4 sm:p-5">
              <DropZone icon={<ScanLine aria-hidden="true" />} title="Add your first page" hint="Drop page photos here, choose them from this device, or use Capture on your phone." action="Choose images" limits="JPG, PNG or WebP" onChoose={() => uploadInputRef.current?.click()} onFiles={(list) => addFiles(list)} />
            </div>
          ) : (
            <div className="grid gap-4 p-4 @xl:grid-cols-2 sm:p-5 @5xl:grid-cols-3">
              {pages.map((page, index) => (
                <article key={page.id} className="group overflow-hidden rounded-2xl border border-border bg-card">
                  <div className="relative aspect-[4/3] overflow-hidden bg-muted/30">
                    {/* A blob URL is required here because pages are chosen locally at runtime. */}
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={page.previewUrl} alt={`Page ${index + 1}: ${page.file.name}`} className="h-full w-full object-contain transition-transform" style={{ transform: `rotate(${page.rotation}deg) scale(${page.rotation % 180 ? 0.72 : 1})` }} />
                    <span className="absolute top-2 left-2 rounded-full bg-black/70 px-2 py-1 text-[11px] font-medium text-white backdrop-blur">{index + 1}</span>
                  </div>
                  <div className="p-3">
                    <div className="flex items-center gap-2">
                      <FileImage className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                      <p className="min-w-0 flex-1 truncate text-[12px]/[16px] font-medium">{page.file.name}</p>
                    </div>
                    <div className="mt-3 flex items-center gap-1">
                      <PageAction label="Move up" disabled={index === 0} onClick={() => movePage(index, -1)} icon={ArrowUp} />
                      <PageAction label="Move down" disabled={index === pages.length - 1} onClick={() => movePage(index, 1)} icon={ArrowDown} />
                      <PageAction label="Rotate" onClick={() => rotatePage(page.id)} icon={RotateCw} />
                      <span className="flex-1" />
                      <PageAction label="Remove" onClick={() => removePage(page.id)} icon={Trash2} destructive />
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>

        <InspectorPanel>
          <InspectorHeader icon={<ScanLine aria-hidden="true" />} eyebrow="Output" title="Finish your scan" description="Choose how the pages should look in the final PDF." />

          <InspectorSection>
            <SegmentedField label="Page edges" value={edges} options={[{ value: "auto", label: "Auto crop & straighten", title: "Find the sheet, flatten the perspective and straighten tilted text" }, { value: "off", label: "Keep photo" }]} onChange={setEdges} />
            <SegmentedField label="Page colour" value={colorMode} options={colorModes.map((mode) => ({ value: mode.value, label: mode.label }))} onChange={(value) => setSelectedColorMode(value)} />
            <div className="space-y-2 text-[12px]/[16px] text-muted-foreground">
              <p className="flex items-center justify-between"><span>Output</span><span className="font-medium text-foreground">A4 PDF</span></p>
              <p className="flex items-center justify-between"><span>Pages</span><span className="font-medium text-foreground tabular-nums">{pages.length}</span></p>
            </div>
          </InspectorSection>

          <ToolAction onClick={exportPdf} disabled={!pages.length || isExporting} busy={isExporting} busyLabel="Creating PDF…">Download PDF</ToolAction>
          {message && <ToolAlert tone="info">{message}</ToolAlert>}
          {pages.length > 0 && !isExporting && (
            <ActionButton tone="secondary" size="md" onClick={() => { pages.forEach((page) => URL.revokeObjectURL(page.previewUrl)); setPages([]); setMessage(null) }} className="mt-2 w-full">
              <RotateCcw className="size-4" aria-hidden="true" /> Start over
            </ActionButton>
          )}
          <InspectorNote>Pages are cleaned up and joined in this tab. Photos are never uploaded.</InspectorNote>
        </InspectorPanel>
      </div>
    </ToolPage>
  )
}

function PageAction({ label, icon: Icon, onClick, disabled = false, destructive = false }: {
  label: string
  icon: typeof ArrowUp
  onClick: () => void
  disabled?: boolean
  destructive?: boolean
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className={`flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-25 ${destructive ? "hover:bg-destructive/10 hover:text-destructive" : ""}`}
    >
      <Icon className="size-3.5" aria-hidden="true" />
    </button>
  )
}
