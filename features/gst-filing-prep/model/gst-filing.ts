import type { CompressionLevel, FilingArtifact, PdfOperationOptions, PdfSource } from "../../../lib/document-runtime/contracts.ts"

export type GstPrepMode = "single" | "batch" | "annexure"
export type GstPortalPreset = "scn" | "apl"

export type GstPrepInput = PdfSource & { pageCount: number }

export type AnnexureMapping = {
  id: string
  label: string
  pages: string
}

export type GstPrepOptions = {
  portal: GstPortalPreset
  pageRange: string
  splitOversized: boolean
  addPageNumbers: boolean
  labelPosition: "top-left" | "top-right"
  compression: CompressionLevel | "fit"
}

export type GstPrepOutput = {
  id: string
  blob: Blob
  fileName: string
  pageCount: number
  size: number
  withinLimit: boolean
  detail: string
}

// Application presets, not a verified portal specification; the worker only receives the byte cap.
export const GST_PORTAL_PRESETS: Record<GstPortalPreset, { label: string; fileLimit: number; maxBytes: number; helper: string }> = {
  scn: { label: "SCN reply", fileLimit: 4, maxBytes: 5 * 1024 * 1024, helper: "Up to 4 files · 5 MB each" },
  apl: { label: "Appeal", fileLimit: 5, maxBytes: 5 * 1024 * 1024, helper: "Up to 5 files · 5 MB each" },
}

export function filingOperation(mode: GstPrepMode, options: GstPrepOptions, mappings: AnnexureMapping[]): PdfOperationOptions {
  return {
    operation: "pdf.prepare-filing",
    mode,
    pageRange: options.pageRange,
    maxBytes: GST_PORTAL_PRESETS[options.portal].maxBytes,
    splitOversized: options.splitOversized,
    addPageNumbers: options.addPageNumbers,
    labelPosition: options.labelPosition,
    labels: mode === "annexure" ? mappings.map(({ label, pages }) => ({ label, pages })) : [],
    compression: options.compression,
  }
}

export function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / (1024 * 1024)).toFixed(bytes >= 10 * 1024 * 1024 ? 0 : 1)} MB`
}

function limitDetail(artifact: FilingArtifact, compression: GstPrepOptions["compression"]) {
  if (artifact.withinLimit) return "Ready for portal upload"
  if (compression === "fit") {
    return artifact.pageCount === 1
      ? `Page ${artifact.firstPage} is ${formatBytes(artifact.blob.size)} even at the lowest readable quality. Rescan it at a lower resolution, or in black and white.`
      : "Over the limit. Turn on “Split oversized result”."
  }
  return artifact.pageCount === 1 ? "Single page exceeds the selected portal limit" : "Exceeds the selected portal limit"
}

export function filingOutputs(mode: GstPrepMode, artifacts: FilingArtifact[], labelledPages: number, compression: GstPrepOptions["compression"]): GstPrepOutput[] {
  return artifacts.map((artifact) => {
    const detail = limitDetail(artifact, compression)
    return {
      id: crypto.randomUUID(),
      blob: artifact.blob,
      fileName: artifact.fileName,
      pageCount: artifact.pageCount,
      size: artifact.blob.size,
      withinLimit: artifact.withinLimit,
      detail: mode === "annexure" ? `${labelledPages} labelled page${labelledPages === 1 ? "" : "s"} · ${detail[0].toLowerCase()}${detail.slice(1)}` : detail,
    }
  })
}
