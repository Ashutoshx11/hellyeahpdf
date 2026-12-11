"use client"

import * as React from "react"
import { Stamp, Upload } from "lucide-react"

import { ActionButton } from "@/components/ui/action-button"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { cn } from "@/lib/utils"
import { useToolMemory } from "@/lib/workspace/tool-memory"

import { useImageBatch, type ImageItem } from "../hooks/use-image-batch"
import { MARK_POSITIONS, WATERMARK_DEFAULTS, watermarkProblem, type MarkPosition, type WatermarkSpec } from "../model/effects"
import { formatBytes, gifNote, IMAGE_ACCEPT, isGif, isLossy } from "../model/formats"
import type { FormatChoice, ImageJob } from "../model/jobs"
import { ColorField, FormatField, Note, Segmented, Slider } from "./controls"
import { EffectPreview } from "./effect-preview"
import { BatchActions, ImageFilesPanel, ImageToolLayout, SettingsPanel } from "./image-tool-ui"

type Options = { mark: WatermarkSpec; format: FormatChoice; quality: number }

const DEFAULTS: Options = { mark: WATERMARK_DEFAULTS, format: "keep", quality: 92 }

/** Sizes each kind starts at: text is measured against the shorter side, a logo against the width. */
const SIZE_RANGE = { text: { min: 2, max: 20, start: 6 }, logo: { min: 5, max: 60, start: 20 } } as const

const POSITION_LABEL: Record<MarkPosition, string> = {
  "top-left": "Top left", top: "Top", "top-right": "Top right", left: "Left", center: "Centre", right: "Right",
  "bottom-left": "Bottom left", bottom: "Bottom", "bottom-right": "Bottom right", tile: "Repeat across",
}

function detail(item: ImageItem) {
  if (!item.output || !item.result) return null
  return <>Watermarked · <span className="font-medium text-foreground">{item.result.width} × {item.result.height}</span> · {formatBytes(item.output.size)}</>
}

const labelClass = "text-[12px] font-medium text-foreground/80"

export function WatermarkImagePage({ route }: { route: WorkspaceRoute }) {
  const batch = useImageBatch("watermark")
  const [options, setOptionsState] = useToolMemory<Options>("image-watermark:options", DEFAULTS)
  const [selectedId, setSelectedId] = React.useState<string | undefined>()
  const logoInput = React.useRef<HTMLInputElement>(null)
  const setOptions = (change: Partial<Options>) => {
    setOptionsState((current) => ({ ...current, ...change }))
    batch.reset()
  }
  const mark = options.mark
  const setMark = (change: Partial<WatermarkSpec>) => setOptions({ mark: { ...mark, ...change } })
  const range = SIZE_RANGE[mark.kind]
  const tiled = mark.position === "tile"
  const problem = watermarkProblem(mark)
  const selected = batch.items.find((item) => item.id === selectedId) ?? batch.items[0]
  const job = React.useMemo<ImageJob>(() => ({ kind: "watermark", mark, format: options.format, quality: options.quality / 100 }), [mark, options.format, options.quality])

  return (
    <ImageToolLayout
      route={route}
      aside={
        <SettingsPanel icon={<Stamp className="size-5" aria-hidden="true" />} title="Watermark">
          <Segmented
            label="Watermark"
            value={mark.kind}
            options={[{ value: "text", label: "Text" }, { value: "logo", label: "Logo" }]}
            onChange={(kind) => setMark({ kind, size: SIZE_RANGE[kind].start })}
          />
          {mark.kind === "text" ? (
            <>
              <label className="block">
                <span className={labelClass}>Text</span>
                <input
                  type="text"
                  value={mark.text}
                  maxLength={120}
                  onChange={(event) => setMark({ text: event.target.value })}
                  placeholder="© Your name"
                  className="mt-2 h-11 w-full rounded-lg border border-border bg-background/30 px-3 text-[13px] outline-none focus:border-ring focus:ring-1 focus:ring-ring @4xl:h-8"
                />
              </label>
              <ColorField label="Colour" value={mark.color} onChange={(color) => setMark({ color })} />
            </>
          ) : (
            <div>
              <span className={labelClass}>Logo</span>
              <input ref={logoInput} className="sr-only" type="file" accept={IMAGE_ACCEPT} aria-label="Choose logo" tabIndex={-1} onChange={(event) => { const file = event.target.files?.[0]; if (file) setMark({ logo: file }); event.target.value = "" }} />
              <ActionButton tone="secondary" size="md" className="mt-2 w-full" onClick={() => logoInput.current?.click()}>
                <Upload className="size-4" aria-hidden="true" /> {mark.logo ? "Change logo" : "Choose logo"}
              </ActionButton>
              <p className="mt-1.5 truncate text-[11px] text-muted-foreground" data-testid="logo-name">{mark.logo ? (mark.logo as File).name ?? "Logo" : "A PNG with a transparent background looks best."}</p>
            </div>
          )}
          <Slider label="Size" value={Math.min(range.max, Math.max(range.min, mark.size))} min={range.min} max={range.max} suffix="%" onChange={(size) => setMark({ size })} hint={mark.kind === "text" ? "Letter height, as a share of the image’s shorter side." : "Logo width, as a share of the image’s width."} />
          <Slider label="Opacity" value={mark.opacity} min={10} max={100} suffix="%" onChange={(opacity) => setMark({ opacity })} />
          <fieldset>
            <legend className={labelClass}>Position</legend>
            <div className="mt-2 grid grid-cols-3 gap-1.5" role="group" aria-label="Spot">
              {MARK_POSITIONS.map((position) => (
                <button
                  key={position}
                  type="button"
                  aria-label={POSITION_LABEL[position]}
                  title={POSITION_LABEL[position]}
                  aria-pressed={mark.position === position}
                  onClick={() => setMark({ position, angle: tiled ? 0 : mark.angle })}
                  className={cn("flex h-9 items-center justify-center rounded-lg border outline-none focus-visible:ring-2 focus-visible:ring-ring", mark.position === position ? "border-foreground/30 bg-foreground/[0.08]" : "border-border hover:bg-foreground/[0.04]")}
                >
                  <span className={cn("size-2 rounded-full", mark.position === position ? "bg-foreground" : "bg-muted-foreground/40")} />
                </button>
              ))}
            </div>
            <button
              type="button"
              aria-pressed={tiled}
              onClick={() => setMark({ position: tiled ? "bottom-right" : "tile", angle: tiled ? 0 : 30 })}
              className={cn("mt-1.5 min-h-11 w-full rounded-lg border px-2 text-[12px] font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring @4xl:min-h-8", tiled ? "border-foreground/30 bg-foreground/[0.08] text-foreground" : "border-border text-muted-foreground hover:bg-foreground/[0.04] hover:text-foreground")}
            >
              Repeat across the image
            </button>
          </fieldset>
          <Slider label="Angle" value={mark.angle} min={-90} max={90} suffix="°" onChange={(angle) => setMark({ angle })} />
          <FormatField label="Save as" value={options.format} keep="Same" encodable={batch.encodable} onChange={(format) => setOptions({ format })} />
          {batch.items.some((item) => isGif(item.file)) && <Note><span data-testid="gif-note">{gifNote(options.format)}</span></Note>}
          {(options.format === "keep" || isLossy(options.format)) && <Slider label="Quality" value={options.quality} min={10} max={100} suffix="%" onChange={(quality) => setOptions({ quality })} hint={options.format === "keep" ? "For JPG, WebP and AVIF images." : undefined} />}
          {problem && batch.items.length > 0 && <Note>{problem}</Note>}
          <BatchActions batch={batch} verb="Watermark" workingVerb="Watermarking" zipName="watermarked-images.zip" disabled={Boolean(problem)} onRun={() => void batch.run(() => job)} />
        </SettingsPanel>
      }
    >
      <ImageFilesPanel
        batch={batch}
        heading="Images to watermark"
        detail={detail}
        workingLabel="Watermarking"
        selectedId={selected?.id}
        onSelect={batch.items.length > 1 ? setSelectedId : undefined}
        selectLabel={(item) => `Preview ${item.file.name}`}
        above={selected && <EffectPreview file={selected.file} job={job} label="Watermark preview" />}
      />
    </ImageToolLayout>
  )
}
