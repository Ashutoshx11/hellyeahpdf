"use client"

import * as React from "react"
import {
  ArrowDown,
  ArrowUp,
  Camera,
  Check,
  Download,
  FileImage,
  LoaderCircle,
  LockKeyhole,
  Plus,
  RotateCw,
  ScanLine,
  Trash2,
  Upload,
} from "lucide-react"

import { useToolMemory } from "@/lib/workspace/tool-memory"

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

async function prepareImage(page: ScanPage, mode: ColorMode, optimize: boolean) {
  const bitmap = await createImageBitmap(page.file)
  const quarterTurns = ((page.rotation % 360) + 360) % 360
  const sideways = quarterTurns === 90 || quarterTurns === 270
  const canvas = document.createElement("canvas")
  canvas.width = sideways ? bitmap.height : bitmap.width
  canvas.height = sideways ? bitmap.width : bitmap.height

  const context = canvas.getContext("2d", { willReadFrequently: mode !== "color" })
  if (!context) throw new Error("Your browser could not prepare this page.")

  context.translate(canvas.width / 2, canvas.height / 2)
  context.rotate((quarterTurns * Math.PI) / 180)
  context.drawImage(bitmap, -bitmap.width / 2, -bitmap.height / 2)
  bitmap.close()

  if (mode !== "color") {
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height)
    for (let index = 0; index < pixels.data.length; index += 4) {
      const gray = Math.round(
        pixels.data[index] * 0.299 +
        pixels.data[index + 1] * 0.587 +
        pixels.data[index + 2] * 0.114
      )
      const output = mode === "black-white" ? (gray > 154 ? 255 : 0) : gray
      pixels.data[index] = output
      pixels.data[index + 1] = output
      pixels.data[index + 2] = output
    }
    context.putImageData(pixels, 0, 0)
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

      for (const page of pages) {
        const prepared = await prepareImage(page, colorMode, optimize)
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
    <div className="mx-auto flex min-h-full w-full max-w-[1180px] flex-col px-5 py-10 sm:px-7 md:py-16">
      <header className="flex flex-col gap-5 border-b border-border pb-8 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[11px] font-medium tracking-[0.1em] text-primary uppercase">Scan &amp; Workflow</p>
          <h1 className="mt-3 text-4xl font-semibold tracking-[-0.055em] text-foreground sm:text-5xl">Scan Document</h1>
          <p className="mt-3 max-w-xl text-sm leading-6 text-muted-foreground">Capture or add page photos, arrange them, and export one polished PDF.</p>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2 text-xs text-muted-foreground">
          {activeWorkflow && <span className="rounded-full border border-primary/20 bg-primary/[0.07] px-2.5 py-1 text-primary">{activeWorkflow.name}</span>}
          <span className="flex items-center gap-2"><LockKeyhole className="size-4 text-primary" aria-hidden="true" /> Local processing only</span>
        </div>
      </header>

      <div className="mt-8 grid flex-1 gap-5 lg:grid-cols-[minmax(0,1fr)_280px]">
        <section className="placeholder-panel overflow-hidden rounded-3xl" aria-labelledby="scan-pages-heading">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-4 sm:px-5">
            <div>
              <h2 id="scan-pages-heading" className="text-sm font-medium">Pages</h2>
              <p className="mt-1 text-xs text-muted-foreground">{pages.length ? `${pages.length} page${pages.length === 1 ? "" : "s"} ready` : "JPG, PNG, or WebP"}</p>
            </div>
            <div className="flex gap-2">
              <button type="button" onClick={() => cameraInputRef.current?.click()} className="flex h-9 items-center gap-2 rounded-xl border border-border bg-card px-3 text-xs font-medium text-foreground hover:bg-accent">
                <Camera className="size-4" aria-hidden="true" /> Capture
              </button>
              <button type="button" onClick={() => uploadInputRef.current?.click()} className="flex h-9 items-center gap-2 rounded-xl bg-primary px-3 text-xs font-medium text-primary-foreground hover:opacity-90">
                <Plus className="size-4" aria-hidden="true" /> Add pages
              </button>
            </div>
          </div>

          <input ref={uploadInputRef} className="sr-only" type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={(event) => { addFiles(event.target.files); event.target.value = "" }} />
          <input ref={cameraInputRef} className="sr-only" type="file" accept="image/*" capture="environment" onChange={(event) => { addFiles(event.target.files); event.target.value = "" }} />

          {pages.length === 0 ? (
            <div className="p-4 sm:p-5">
              <button
                type="button"
                onClick={() => uploadInputRef.current?.click()}
                className="group flex min-h-[430px] w-full flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-background/20 px-6 text-center hover:border-primary/50 hover:bg-primary/[0.025]"
              >
                <span className="flex size-14 items-center justify-center rounded-2xl border border-border bg-card text-muted-foreground shadow-sm group-hover:text-primary">
                  <ScanLine className="size-6" aria-hidden="true" />
                </span>
                <span className="mt-5 text-base font-medium text-foreground">Add your first page</span>
                <span className="mt-2 max-w-xs text-sm leading-6 text-muted-foreground">Choose images from this device, or use Capture on your phone.</span>
                <span className="mt-5 flex items-center gap-2 text-xs font-medium text-primary"><Upload className="size-3.5" /> Browse images</span>
              </button>
            </div>
          ) : (
            <div className="grid gap-4 p-4 sm:grid-cols-2 sm:p-5 xl:grid-cols-3">
              {pages.map((page, index) => (
                <article key={page.id} className="group overflow-hidden rounded-2xl border border-border bg-card">
                  <div className="relative aspect-[4/3] overflow-hidden bg-muted/30">
                    {/* A blob URL is required here because pages are chosen locally at runtime. */}
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={page.previewUrl} alt={`Page ${index + 1}: ${page.file.name}`} className="h-full w-full object-contain transition-transform" style={{ transform: `rotate(${page.rotation}deg) scale(${page.rotation % 180 ? 0.72 : 1})` }} />
                    <span className="absolute top-2 left-2 rounded-full bg-black/70 px-2 py-1 text-[10px] font-medium text-white backdrop-blur">{index + 1}</span>
                  </div>
                  <div className="p-3">
                    <div className="flex items-center gap-2">
                      <FileImage className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                      <p className="min-w-0 flex-1 truncate text-xs font-medium">{page.file.name}</p>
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

        <aside className="h-fit rounded-3xl border border-border bg-card/70 p-5 shadow-sm">
          <div className="flex size-10 items-center justify-center rounded-2xl bg-primary/10 text-primary">
            <ScanLine className="size-5" aria-hidden="true" />
          </div>
          <h2 className="mt-5 text-base font-semibold tracking-tight">Finish your scan</h2>
          <p className="mt-2 text-xs leading-5 text-muted-foreground">Choose how the pages should look in the final PDF.</p>

          <fieldset className="mt-6">
            <legend className="text-[11px] font-medium tracking-[0.08em] text-muted-foreground uppercase">Page color</legend>
            <div className="mt-2 grid gap-1.5">
              {colorModes.map((mode) => (
                <button
                  key={mode.value}
                  type="button"
                  onClick={() => setSelectedColorMode(mode.value)}
                  aria-pressed={colorMode === mode.value}
                  className={`flex h-10 items-center justify-between rounded-xl border px-3 text-xs font-medium ${colorMode === mode.value ? "border-primary/40 bg-primary/10 text-foreground" : "border-border bg-background/30 text-muted-foreground hover:text-foreground"}`}
                >
                  {mode.label}
                  {colorMode === mode.value && <Check className="size-3.5 text-primary" aria-hidden="true" />}
                </button>
              ))}
            </div>
          </fieldset>

          <div className="my-6 border-t border-border" />
          <div className="space-y-3 text-xs text-muted-foreground">
            <p className="flex items-center justify-between"><span>Output</span><span className="font-medium text-foreground">A4 PDF</span></p>
            <p className="flex items-center justify-between"><span>Pages</span><span className="font-medium text-foreground">{pages.length}</span></p>
          </div>

          <button
            type="button"
            onClick={exportPdf}
            disabled={!pages.length || isExporting}
            className="mt-6 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-35"
          >
            {isExporting ? <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> : <Download className="size-4" aria-hidden="true" />}
            {isExporting ? "Creating PDF…" : "Download PDF"}
          </button>
          {message && <p className="mt-3 text-center text-[11px] leading-4 text-muted-foreground" role="status">{message}</p>}
        </aside>
      </div>
    </div>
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
