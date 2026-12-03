"use client"

import * as React from "react"
import { Fingerprint } from "lucide-react"

import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"

import { useImageBatch, type ImageItem } from "../hooks/use-image-batch"
import { FORMAT_LABEL, formatBytes } from "../model/formats"
import { describeMetadata, inspectMetadata, type MetadataReport } from "../model/metadata"
import { Note } from "./controls"
import { BatchActions, ImageFilesPanel, ImageToolLayout, SettingsPanel } from "./image-tool-ui"

/** Reads what a file carries as soon as it's added, so people see it before anything changes. */
async function prepare(file: File): Promise<Partial<ImageItem>> {
  try {
    return { metadata: inspectMetadata(new Uint8Array(await file.arrayBuffer())) }
  } catch {
    // Damaged containers are still cleaned (by redrawing); there's just nothing to list beforehand.
    return {}
  }
}

function found(report: MetadataReport | undefined) {
  if (!report) return null
  if (!report.supported) return <> · {FORMAT_LABEL[report.format]}: details can’t be listed, so it will be redrawn without any</>
  if (!report.found.length) return <> · No hidden details found</>
  return <> · <span className="text-foreground">Found: {describeMetadata(report.found, 4)}</span>{report.orientation !== 1 ? " (with a rotation flag)" : ""}</>
}

function detail(item: ImageItem) {
  const result = item.result
  if (!item.output || !result) return null
  const size = formatBytes(item.output.size)
  if (result.reencoded === "rotation") return <><span className="font-medium text-foreground">Removed: {describeMetadata(result.before ?? [], 4)}</span> · Re-saved at high quality so it stays the right way up without its rotation tag · {size}</>
  if (result.reencoded === "format") return <><span className="font-medium text-foreground">Redrawn as {FORMAT_LABEL[result.format]}</span>, which keeps only the picture · {size}</>
  if (!result.before?.length) return <>No hidden details to remove · file unchanged · {size}</>
  const left = result.after?.length ? `still has ${describeMetadata(result.after)}` : "nothing left"
  return <><span className="font-medium text-foreground">Removed: {describeMetadata(result.before, 4)}</span> · {left} · Picture data unchanged · {size}</>
}

export function RemoveImageMetadataPage({ route }: { route: WorkspaceRoute }) {
  const batch = useImageBatch("strip", { prepare })
  const withDetails = batch.items.filter((item) => item.metadata?.found.length).length
  const withGps = batch.items.filter((item) => item.metadata?.found.includes("gps")).length

  return (
    <ImageToolLayout
      route={route}
      aside={
        <SettingsPanel icon={<Fingerprint className="size-5" aria-hidden="true" />} title="What’s removed">
          <ul className="space-y-2 text-[12px] leading-5 text-muted-foreground">
            <li><span className="text-foreground">Location</span>: GPS coordinates saved by phones and cameras.</li>
            <li><span className="text-foreground">Camera and software</span>: make, model, serial numbers, lens, editing apps.</li>
            <li><span className="text-foreground">Dates, authors and notes</span>: EXIF, XMP, IPTC, comments and PNG text.</li>
          </ul>
          <Note>JPG, PNG and WebP are cleaned without re-saving the picture, so quality is untouched and the colour profile is kept. A photo with a rotation tag is re-saved upright at high quality. Other formats are redrawn as PNG or JPG.</Note>
          {batch.items.length > 0 && (
            <p className="text-[11px] leading-5 text-muted-foreground" aria-live="polite">
              {withDetails ? `${withDetails} of ${batch.items.length} image${batch.items.length === 1 ? " has" : "s have"} hidden details` : "No hidden details found so far"}{withGps ? `, ${withGps} with a GPS location` : ""}.
            </p>
          )}
          <BatchActions batch={batch} verb="Clean" workingVerb="Cleaning" zipName="clean-images.zip" onRun={() => void batch.run(() => ({ kind: "strip" }))} />
        </SettingsPanel>
      }
    >
      <ImageFilesPanel batch={batch} heading="Photos to clean" detail={detail} pending={(item) => found(item.metadata)} workingLabel="Cleaning" />
    </ImageToolLayout>
  )
}
