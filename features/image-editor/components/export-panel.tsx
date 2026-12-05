"use client"

import * as React from "react"
import { Download, LoaderCircle, X } from "lucide-react"

import { barButton } from "@/components/studio-editor/kit"
import { cn } from "@/lib/utils"
import { downloadPdfArtifact } from "@/lib/document-runtime/exports/download"

import type { EditorDocument } from "../model/document"
import { exportName, exportSize, needsFlatten, type ExportFormat, type ExportOptions, type ExportScale } from "../model/export"
import { encodableFormats, exportImage } from "../lib/export"
import { IconButton, Segmented, Slider } from "./controls"

const FORMATS: { value: ExportFormat; label: string }[] = [
  { value: "png", label: "PNG" },
  { value: "jpeg", label: "JPG" },
  { value: "webp", label: "WebP" },
]

/** The export popover: format, scale and quality, then a full-resolution render of the design. */
export function ExportPanel({ doc, blobs, onClose }: { doc: EditorDocument; blobs: () => Map<string, Blob>; onClose: () => void }) {
  const [options, setOptions] = React.useState<ExportOptions>({ format: "png", scale: 1, quality: 90 })
  const [encodable, setEncodable] = React.useState<Set<ExportFormat>>(new Set(["png", "jpeg"]))
  const [status, setStatus] = React.useState<{ busy: boolean; message?: string; error?: boolean }>({ busy: false })
  const titleId = React.useId()
  const panelRef = React.useRef<HTMLDivElement>(null)

  React.useEffect(() => { void encodableFormats().then(setEncodable) }, [])
  React.useEffect(() => { panelRef.current?.querySelector<HTMLElement>("button[aria-pressed='true']")?.focus() }, [])

  const size = exportSize(doc, options.scale)
  const name = exportName(doc, options)

  async function run() {
    setStatus({ busy: true })
    try {
      const blob = await exportImage(doc, blobs(), options)
      downloadPdfArtifact(blob, name)
      setStatus({ busy: false, message: `Exported ${name}.` })
    } catch (caught) {
      setStatus({ busy: false, error: true, message: caught instanceof Error ? caught.message : "The image couldn’t be exported." })
    }
  }

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-labelledby={titleId}
      onKeyDown={(event) => { if (event.key === "Escape") { event.stopPropagation(); onClose() } }}
      className="absolute top-full right-0 z-30 mt-2 w-[min(300px,calc(100vw-2rem))] space-y-4 rounded-2xl border border-border bg-popover p-4 text-popover-foreground shadow-xl"
    >
      <div className="flex items-center justify-between">
        <h2 id={titleId} className="text-[13px] font-semibold">Export image</h2>
        <IconButton label="Close export" className="@4xl:size-7" onClick={onClose}><X className="size-3.5" aria-hidden="true" /></IconButton>
      </div>
      <Segmented<ExportFormat>
        label="Format"
        value={options.format}
        onChange={(format) => { if (encodable.has(format)) setOptions({ ...options, format }) }}
        options={FORMATS.map((format) => ({ value: format.value, label: encodable.has(format.value) ? format.label : <s>{format.label}</s>, title: encodable.has(format.value) ? `Export as ${format.label}` : `This browser can’t save ${format.label}` }))}
      />
      <Segmented<ExportScale>
        label="Size"
        value={options.scale}
        onChange={(scale) => setOptions({ ...options, scale })}
        options={[{ value: 1, label: "1×", title: "Actual size" }, { value: 2, label: "2×", title: "Double size" }]}
      />
      <p className="font-mono text-[11px] text-muted-foreground" data-testid="export-size">{size.width} × {size.height} px</p>
      {options.format !== "png" && <Slider label="Quality" value={options.quality} min={10} max={100} suffix="%" onChange={(quality) => setOptions({ ...options, quality })} />}
      {needsFlatten(doc, options.format) && <p className="text-[11px] leading-4 text-muted-foreground">JPG has no transparency, so transparent areas become white.</p>}
      {!size.fits && (
        <p className="text-[11px] leading-4 text-destructive" data-testid="export-too-big">
          {options.scale === 2 && exportSize(doc, 1).fits ? "That’s larger than browsers can draw. Choose 1×." : "That’s larger than browsers can draw. Make the canvas smaller: click an empty spot, then change its width or height under Document."}
        </p>
      )}
      <button type="button" className={cn(barButton("primary"), "w-full")} onClick={() => void run()} disabled={status.busy || !size.fits}>
        {status.busy ? <LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" /> : <Download className="size-3.5" aria-hidden="true" />}
        {status.busy ? "Exporting…" : `Download ${FORMATS.find((format) => format.value === options.format)?.label ?? name.split(".").pop()!.toUpperCase()}`}
      </button>
      {status.message && <p role={status.error ? "alert" : "status"} className={status.error ? "text-[11px] text-destructive" : "text-[11px] text-muted-foreground"}>{status.message}</p>}
    </div>
  )
}
