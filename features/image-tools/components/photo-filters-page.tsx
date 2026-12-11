"use client"

import * as React from "react"
import { SlidersHorizontal } from "lucide-react"

import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { cn } from "@/lib/utils"
import { useToolMemory } from "@/lib/workspace/tool-memory"

import { useImageBatch, type ImageItem } from "../hooks/use-image-batch"
import { FILTER_PRESETS, isNoAdjust, matchingPreset, type AdjustSpec, type FilterLook, type FilterPreset } from "../model/effects"
import { formatBytes, gifNote, isGif, isLossy } from "../model/formats"
import type { FormatChoice, ImageJob } from "../model/jobs"
import { FormatField, Note, Segmented, Slider } from "./controls"
import { EffectPreview } from "./effect-preview"
import { BatchActions, ImageFilesPanel, ImageToolLayout, SettingsPanel } from "./image-tool-ui"

type Options = { adjust: AdjustSpec; format: FormatChoice; quality: number }

const DEFAULTS: Options = { adjust: FILTER_PRESETS.vivid.spec, format: "keep", quality: 92 }

const SLIDERS: { key: Exclude<keyof AdjustSpec, "look">; label: string; hint?: string }[] = [
  { key: "brightness", label: "Brightness" },
  { key: "contrast", label: "Contrast" },
  { key: "saturation", label: "Saturation", hint: "For colour photos; black & white and sepia ignore it." },
  { key: "warmth", label: "Warmth", hint: "Left is cooler and bluer, right warmer and more orange." },
]

function detail(item: ImageItem) {
  if (!item.output || !item.result) return null
  return <>Filtered · <span className="font-medium text-foreground">{item.result.width} × {item.result.height}</span> · {formatBytes(item.output.size)}</>
}

export function PhotoFiltersPage({ route }: { route: WorkspaceRoute }) {
  const batch = useImageBatch("adjust")
  const [options, setOptionsState] = useToolMemory<Options>("image-adjust:options", DEFAULTS)
  const [selectedId, setSelectedId] = React.useState<string | undefined>()
  const setOptions = (change: Partial<Options>) => {
    setOptionsState((current) => ({ ...current, ...change }))
    batch.reset()
  }
  const adjust = options.adjust
  const setAdjust = (change: Partial<AdjustSpec>) => setOptions({ adjust: { ...adjust, ...change } })
  const preset = matchingPreset(adjust)
  const selected = batch.items.find((item) => item.id === selectedId) ?? batch.items[0]
  const job = React.useMemo<ImageJob>(() => ({ kind: "adjust", adjust, format: options.format, quality: options.quality / 100 }), [adjust, options.format, options.quality])

  return (
    <ImageToolLayout
      route={route}
      aside={
        <SettingsPanel icon={<SlidersHorizontal className="size-5" aria-hidden="true" />} title="Filters">
          <fieldset>
            <legend className="text-[12px] font-medium text-foreground/80">Look</legend>
            <div className="mt-2 grid grid-cols-4 gap-1.5">
              {(Object.keys(FILTER_PRESETS) as FilterPreset[]).map((id) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={preset === id}
                  onClick={() => setOptions({ adjust: FILTER_PRESETS[id].spec })}
                  className={cn("min-h-11 rounded-lg border px-1 text-[11px] leading-tight font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring @4xl:min-h-9", preset === id ? "border-foreground/30 bg-foreground/[0.08] text-foreground" : "border-border text-muted-foreground hover:bg-foreground/[0.04] hover:text-foreground")}
                >
                  {FILTER_PRESETS[id].label}
                </button>
              ))}
            </div>
          </fieldset>
          <Segmented<FilterLook>
            label="Colour"
            value={adjust.look}
            options={[{ value: "none", label: "Colour" }, { value: "bw", label: "B&W" }, { value: "sepia", label: "Sepia" }]}
            onChange={(look) => setAdjust({ look })}
          />
          {SLIDERS.map(({ key, label, hint }) => (
            <Slider key={key} label={label} value={adjust[key]} min={-100} max={100} onChange={(value) => setAdjust({ [key]: value })} hint={hint} />
          ))}
          {isNoAdjust(adjust) && batch.items.length > 0 && <Note>Choose a look or move a slider; with nothing changed, the images would come out the same.</Note>}
          <FormatField label="Save as" value={options.format} keep="Same" encodable={batch.encodable} onChange={(format) => setOptions({ format })} />
          {batch.items.some((item) => isGif(item.file)) && <Note><span data-testid="gif-note">{gifNote(options.format)}</span></Note>}
          {(options.format === "keep" || isLossy(options.format)) && <Slider label="Quality" value={options.quality} min={10} max={100} suffix="%" onChange={(quality) => setOptions({ quality })} hint={options.format === "keep" ? "For JPG, WebP and AVIF images." : undefined} />}
          <BatchActions batch={batch} verb="Apply to" workingVerb="Filtering" zipName="filtered-images.zip" disabled={isNoAdjust(adjust)} onRun={() => void batch.run(() => job)} />
        </SettingsPanel>
      }
    >
      <ImageFilesPanel
        batch={batch}
        heading="Images to filter"
        detail={detail}
        workingLabel="Filtering"
        selectedId={selected?.id}
        onSelect={batch.items.length > 1 ? setSelectedId : undefined}
        selectLabel={(item) => `Preview ${item.file.name}`}
        above={selected && <EffectPreview file={selected.file} job={job} label="Filtered preview" />}
      />
    </ImageToolLayout>
  )
}
