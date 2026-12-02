"use client"

import * as React from "react"
import { Maximize2 } from "lucide-react"

import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { useToolMemory } from "@/lib/workspace/tool-memory"

import { useAiModel } from "../hooks/use-ai-model"
import { useImageBatch, type ImageItem } from "../hooks/use-image-batch"
import { readImageInfo } from "../lib/image-info"
import type { AiJob } from "../model/ai-jobs"
import { UPSCALE_MAX_SIDE, upscaledSize, upscaleLimit, type UpscaleFactor } from "../model/ai-tiling"
import { formatBytes, isLossy } from "../model/formats"
import { AiModelCard } from "./ai-model-card"
import { CompareView } from "./compare-view"
import { Note, Segmented, Slider } from "./controls"
import { BatchActions, ImageFilesPanel, ImageToolLayout, SettingsPanel } from "./image-tool-ui"

type Options = { factor: UpscaleFactor; format: "png" | "jpeg" | "webp"; quality: number }

const DEFAULTS: Options = { factor: 4, format: "png", quality: 92 }

function detail(item: ImageItem) {
  if (!item.output || !item.result) return null
  return <>{item.result.sourceWidth} × {item.result.sourceHeight} → <span className="font-medium text-foreground">{item.result.width} × {item.result.height}</span> · {formatBytes(item.output.size)}</>
}

export function UpscaleImagePage({ route }: { route: WorkspaceRoute }) {
  const model = useAiModel("upscale")
  const batch = useImageBatch<AiJob>("upscale", { prepare: readImageInfo, runner: model.getEngine })
  const [options, setOptionsState] = useToolMemory<Options>("image-upscale:options", DEFAULTS)
  const [selectedId, setSelectedId] = React.useState<string | undefined>()
  const setOptions = (change: Partial<Options>) => {
    setOptionsState((current) => ({ ...current, ...change }))
    batch.reset()
  }
  const done = batch.finished
  const selected = done.find((item) => item.id === selectedId) ?? done[0]

  const pending = (item: ImageItem) => {
    if (!item.size) return null
    const limit = upscaleLimit(item.size, options.factor)
    if (limit) return <span className="mt-0.5 block text-destructive">{limit}</span>
    const out = upscaledSize(item.size, options.factor)
    return <> · {item.size.width} × {item.size.height} → <span className="text-foreground">{out.width} × {out.height}</span></>
  }

  return (
    <ImageToolLayout
      route={route}
      aside={
        <SettingsPanel icon={<Maximize2 className="size-5" aria-hidden="true" />} title="Upscale">
          <AiModelCard model={model} />
          <Segmented label="Enlarge" value={String(options.factor) as "2" | "4"} options={[{ value: "2", label: "2×" }, { value: "4", label: "4×" }]} onChange={(value) => setOptions({ factor: Number(value) as UpscaleFactor })} />
          <Segmented
            label="Save as"
            value={options.format}
            options={[
              { value: "png", label: "PNG" },
              { value: "jpeg", label: "JPG" },
              { value: "webp", label: "WebP", disabled: !batch.encodable.has("webp"), title: batch.encodable.has("webp") ? undefined : "This browser can’t save WebP images" },
            ]}
            onChange={(format) => setOptions({ format })}
          />
          {isLossy(options.format) && <Slider label="Quality" value={options.quality} min={50} max={100} suffix="%" onChange={(quality) => setOptions({ quality })} />}
          <Note>The model redraws detail as it enlarges, and cleans up blur, noise and JPEG blocks. Results can be up to {UPSCALE_MAX_SIDE} px a side; large images are worked on in tiles.</Note>
          <BatchActions
            batch={batch}
            verb="Upscale"
            workingVerb="Upscaling"
            zipName="upscaled-images.zip"
            disabled={model.state.status !== "ready"}
            onRun={() => void batch.run(() => ({ kind: "upscale", factor: options.factor, format: options.format, quality: options.quality / 100 }))}
          />
        </SettingsPanel>
      }
    >
      <ImageFilesPanel
        batch={batch}
        heading="Images to upscale"
        detail={detail}
        pending={pending}
        workingLabel="Upscaling"
        selectedId={selected?.id}
        onSelect={done.length > 1 ? setSelectedId : undefined}
        selectLabel={(item) => `Preview ${item.file.name}`}
        above={selected?.output && selected.result && <CompareView key={selected.id} before={selected.file} after={selected.output} width={selected.result.width} height={selected.result.height} label="Before / after" />}
      />
    </ImageToolLayout>
  )
}
