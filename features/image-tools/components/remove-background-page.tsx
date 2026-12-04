"use client"

import * as React from "react"
import { Eraser } from "lucide-react"

import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { useToolMemory } from "@/lib/workspace/tool-memory"

import { useAiModel } from "../hooks/use-ai-model"
import { useImageBatch, type ImageItem } from "../hooks/use-image-batch"
import { readImageInfo } from "../lib/image-info"
import { cutoutFormatAllowed, type AiJob } from "../model/ai-jobs"
import { sizeLimit } from "../model/ai-tiling"
import { formatBytes } from "../model/formats"
import { AiModelCard } from "./ai-model-card"
import { CompareView } from "./compare-view"
import { ColorField, Note, Segmented, Slider } from "./controls"
import { BatchActions, ImageFilesPanel, ImageToolLayout, SettingsPanel } from "./image-tool-ui"

type Options = { background: "transparent" | "white" | "color"; color: string; feather: number; format: "png" | "webp" | "jpeg" }

const DEFAULTS: Options = { background: "transparent", color: "#2563eb", feather: 0, format: "png" }

function detail(item: ImageItem) {
  if (!item.output || !item.result) return null
  return <>Cut out at <span className="font-medium text-foreground">{item.result.width} × {item.result.height}</span> · {formatBytes(item.output.size)}</>
}

function pending(item: ImageItem) {
  const limit = item.size && sizeLimit(item.size)
  if (limit) return <span className="mt-0.5 block text-destructive">{limit}</span>
  return item.size ? <> · {item.size.width} × {item.size.height}</> : null
}

export function RemoveBackgroundPage({ route }: { route: WorkspaceRoute }) {
  const model = useAiModel("remove-background")
  const batch = useImageBatch<AiJob>("remove-background", { prepare: readImageInfo, runner: model.getEngine })
  const [options, setOptionsState] = useToolMemory<Options>("image-remove-background:options", DEFAULTS)
  const [selectedId, setSelectedId] = React.useState<string | undefined>()
  const setOptions = (change: Partial<Options>) => {
    setOptionsState((current) => {
      const next = { ...current, ...change }
      // JPG can't be transparent: choosing transparency moves the format to PNG.
      if (next.background === "transparent" && next.format === "jpeg") next.format = "png"
      return next
    })
    batch.reset()
  }
  const background = options.background === "transparent" ? null : options.background === "white" ? "#ffffff" : options.color
  const done = batch.finished
  const selected = done.find((item) => item.id === selectedId) ?? done[0]

  return (
    <ImageToolLayout
      route={route}
      aside={
        <SettingsPanel icon={<Eraser className="size-5" aria-hidden="true" />} title="Remove background">
          <AiModelCard model={model} />
          <Segmented
            label="Background"
            value={options.background}
            options={[{ value: "transparent", label: "Transparent" }, { value: "white", label: "White" }, { value: "color", label: "Colour" }]}
            onChange={(value) => setOptions({ background: value })}
          />
          {options.background === "color" && <ColorField label="Background colour" value={options.color} onChange={(color) => setOptions({ color })} />}
          <Slider label="Soft edge" value={options.feather} min={0} max={10} onChange={(feather) => setOptions({ feather })} hint="Blurs the cut-out’s outline. 0 keeps it as the model drew it; 2–4 suits hair and fur." />
          <Segmented
            label="Save as"
            value={options.format}
            options={[
              { value: "png", label: "PNG" },
              { value: "webp", label: "WebP", disabled: !batch.encodable.has("webp"), title: batch.encodable.has("webp") ? undefined : "This browser can’t save WebP images" },
              { value: "jpeg", label: "JPG", disabled: !cutoutFormatAllowed("jpeg", background), title: background ? undefined : "JPG can’t be transparent; choose a background colour" },
            ]}
            onChange={(format) => setOptions({ format })}
          />
          <Note>Works best on a clear subject: people, products, animals. Each photo is cut out at its full size.</Note>
          <BatchActions
            batch={batch}
            verb="Remove background from"
            workingVerb="Cutting out"
            zipName="no-background.zip"
            disabled={model.state.status !== "ready"}
            onRun={() => void batch.run(() => ({ kind: "remove-background", background, feather: options.feather, format: options.format, quality: 0.92 }))}
          />
        </SettingsPanel>
      }
    >
      <ImageFilesPanel
        batch={batch}
        heading="Images to cut out"
        detail={detail}
        pending={pending}
        workingLabel="Cutting out"
        selectedId={selected?.id}
        onSelect={done.length > 1 ? setSelectedId : undefined}
        selectLabel={(item) => `Preview ${item.file.name}`}
        above={selected?.output && selected.result && <CompareView key={selected.id} before={selected.file} after={selected.output} width={selected.result.width} height={selected.result.height} label="Before / after" />}
      />
    </ImageToolLayout>
  )
}
