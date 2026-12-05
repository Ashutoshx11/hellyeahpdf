"use client"

import * as React from "react"
import { Scaling } from "lucide-react"

import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { useToolMemory } from "@/lib/workspace/tool-memory"

import { useImageBatch, type ImageItem } from "../hooks/use-image-batch"
import { formatBytes, gifNote, isGif, isLossy } from "../model/formats"
import type { ResizeOptions } from "../model/geometry"
import type { FormatChoice } from "../model/jobs"
import { FormatField, Note, NumberField, Segmented, Slider, Toggle } from "./controls"
import { BatchActions, ImageFilesPanel, ImageToolLayout, SettingsPanel } from "./image-tool-ui"

type Options = {
  mode: ResizeOptions["mode"]
  percent: number
  width?: number
  height?: number
  fit: "inside" | "fill" | "stretch"
  longest: number
  allowUpscale: boolean
  format: FormatChoice
  quality: number
}

const DEFAULTS: Options = { mode: "percent", percent: 50, width: 1920, height: 1080, fit: "inside", longest: 1920, allowUpscale: false, format: "keep", quality: 90 }

const LONGEST_PRESETS = [1080, 1920, 2560, 3840]

function resizeOptions(options: Options): ResizeOptions {
  if (options.mode === "percent") return { mode: "percent", percent: options.percent, allowUpscale: options.allowUpscale }
  if (options.mode === "longest") return { mode: "longest", size: options.longest, allowUpscale: options.allowUpscale }
  return { mode: "exact", width: options.width, height: options.height, fit: options.fit, allowUpscale: options.allowUpscale }
}

function detail(item: ImageItem) {
  if (!item.output || !item.result) return null
  const { sourceWidth, sourceHeight, width, height } = item.result
  const same = sourceWidth === width && sourceHeight === height
  return (
    <>
      {sourceWidth} × {sourceHeight} → <span className="font-medium text-foreground">{width} × {height}</span> · {formatBytes(item.output.size)}
      {same ? " · already that size or smaller, so not enlarged" : ""}
    </>
  )
}

export function ResizeImagePage({ route }: { route: WorkspaceRoute }) {
  const batch = useImageBatch("resize")
  const [options, setOptionsState] = useToolMemory<Options>("image-resize:options", DEFAULTS)
  const setOptions = (change: Partial<Options>) => {
    setOptionsState((current) => ({ ...current, ...change }))
    batch.reset()
  }
  const lossyOutput = options.format === "keep" || isLossy(options.format)
  const maxPercent = options.allowUpscale ? 400 : 100
  const missingSize = options.mode === "exact" && !options.width && !options.height

  return (
    <ImageToolLayout
      route={route}
      aside={
        <SettingsPanel icon={<Scaling className="size-5" aria-hidden="true" />} title="New size">
          <Segmented
            label="Resize by"
            value={options.mode}
            options={[{ value: "percent", label: "Percentage" }, { value: "exact", label: "Width × height" }, { value: "longest", label: "Longest side" }]}
            columns="fit"
            onChange={(mode) => setOptions({ mode })}
          />
          {options.mode === "percent" && (
            <Slider label="Scale" value={Math.min(options.percent, maxPercent)} min={1} max={maxPercent} suffix="%" onChange={(percent) => setOptions({ percent })} />
          )}
          {options.mode === "exact" && (
            <>
              <div className="grid grid-cols-2 gap-2">
                <NumberField label="Width" value={options.width} placeholder="Auto" suffix="px" onChange={(width) => setOptions({ width })} />
                <NumberField label="Height" value={options.height} placeholder="Auto" suffix="px" onChange={(height) => setOptions({ height })} />
              </div>
              <Segmented
                label="Fit"
                value={options.fit}
                options={[{ value: "inside", label: "Fit inside" }, { value: "fill", label: "Fill & crop" }, { value: "stretch", label: "Exact" }]}
                onChange={(fit) => setOptions({ fit })}
              />
              <Note>
                {missingSize ? "Enter a width, a height, or both." : !options.width || !options.height ? "The other side follows the image’s shape." : options.fit === "inside" ? "Keeps the shape; the image fits within the box." : options.fit === "fill" ? "Keeps the shape and fills the box, cutting the overflow from the middle." : "Exactly this size; the image is stretched if its shape differs."}
              </Note>
            </>
          )}
          {options.mode === "longest" && (
            <>
              <NumberField label="Longest side" value={options.longest} suffix="px" onChange={(longest) => setOptions({ longest: longest ?? DEFAULTS.longest })} />
              <div className="flex flex-wrap gap-1.5" aria-label="Common sizes">
                {LONGEST_PRESETS.map((size) => (
                  <button key={size} type="button" aria-pressed={options.longest === size} onClick={() => setOptions({ longest: size })} className={`min-h-11 rounded-lg border px-2 text-[11px] font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring @4xl:min-h-8 ${options.longest === size ? "border-foreground/30 bg-foreground/[0.08] text-foreground" : "border-border text-muted-foreground hover:bg-foreground/[0.04] hover:text-foreground"}`}>{size} px</button>
                ))}
              </div>
            </>
          )}
          <Toggle label="Allow enlarging" description="Off: images already smaller than the new size keep their size." checked={options.allowUpscale} onChange={(allowUpscale) => setOptions({ allowUpscale })} />
          <FormatField label="Save as" value={options.format} keep="Same" encodable={batch.encodable} onChange={(format) => setOptions({ format })} />
          {batch.items.some((item) => isGif(item.file)) && <Note><span data-testid="gif-note">{gifNote(options.format)}</span></Note>}
          {lossyOutput && <Slider label="Quality" value={options.quality} min={10} max={100} suffix="%" onChange={(quality) => setOptions({ quality })} hint={options.format === "keep" ? "For JPG, WebP and AVIF images." : undefined} />}
          <BatchActions
            batch={batch}
            verb="Resize"
            workingVerb="Resizing"
            zipName="resized-images.zip"
            disabled={missingSize}
            onRun={() => void batch.run(() => ({ kind: "resize", resize: resizeOptions({ ...options, percent: Math.min(options.percent, maxPercent) }), format: options.format, quality: options.quality / 100 }))}
          />
        </SettingsPanel>
      }
    >
      <ImageFilesPanel batch={batch} heading="Images to resize" detail={detail} workingLabel="Resizing" />
    </ImageToolLayout>
  )
}
