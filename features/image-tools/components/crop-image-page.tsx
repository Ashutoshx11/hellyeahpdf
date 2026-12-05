"use client"

import * as React from "react"
import { Crop } from "lucide-react"

import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { useToolMemory } from "@/lib/workspace/tool-memory"

import { useImageBatch, type ImageItem } from "../hooks/use-image-batch"
import { formatBytes, gifNote, isGif, isLossy } from "../model/formats"
import type { FormatChoice } from "../model/jobs"
import { FormatField, Note, Segmented, Slider } from "./controls"
import { CropEditor } from "./crop-editor"
import { BatchActions, ImageFilesPanel, ImageToolLayout, SettingsPanel } from "./image-tool-ui"

const ASPECTS = { free: null, "1:1": 1, "4:5": 4 / 5, "16:9": 16 / 9, "9:16": 9 / 16, "3:2": 3 / 2 } as const
type Aspect = keyof typeof ASPECTS

type Options = { aspect: Aspect; format: FormatChoice; quality: number }

const DEFAULTS: Options = { aspect: "1:1", format: "keep", quality: 92 }

function detail(item: ImageItem) {
  if (!item.output || !item.result) return null
  return <>Cropped to <span className="font-medium text-foreground">{item.result.width} × {item.result.height}</span> from {item.result.sourceWidth} × {item.result.sourceHeight} · {formatBytes(item.output.size)}</>
}

export function CropImagePage({ route }: { route: WorkspaceRoute }) {
  const batch = useImageBatch("crop")
  const [options, setOptionsState] = useToolMemory<Options>("image-crop:options", DEFAULTS)
  const [selectedId, setSelectedId] = React.useState<string | undefined>()
  const setOptions = (change: Partial<Options>) => {
    setOptionsState((current) => ({ ...current, ...change }))
    batch.reset()
  }
  const { items, setItems } = batch
  const selected = items.find((item) => item.id === selectedId) ?? items[0]
  const aspect = ASPECTS[options.aspect] ?? null
  const custom = items.filter((item) => item.crop).length

  // A new shape replaces every hand-placed box: each image gets the centred crop of that shape again.
  const chooseAspect = (next: Aspect) => {
    setOptions({ aspect: next })
    setItems((current) => current.map((item) => ({ ...item, crop: undefined })))
  }
  const setBox = (box: ImageItem["crop"]) => {
    if (!selected || batch.running) return
    batch.patch(selected.id, { crop: box, status: "ready", progress: 0, output: undefined, result: undefined, error: undefined })
  }

  return (
    <ImageToolLayout
      route={route}
      aside={
        <SettingsPanel icon={<Crop className="size-5" aria-hidden="true" />} title="Crop">
          <Segmented
            label="Shape"
            value={options.aspect}
            columns={3}
            options={(Object.keys(ASPECTS) as Aspect[]).map((value) => ({ value, label: value === "free" ? "Free" : value }))}
            onChange={chooseAspect}
          />
          <Note>
            {options.aspect === "free"
              ? "Drag the box or its corners on the preview to choose the area. Images you don’t adjust are kept whole."
              : `Each image is cut to ${options.aspect} from its centre. Select an image to move or resize its box.`}
            {custom ? ` ${custom} image${custom === 1 ? " has" : "s have"} a box placed by hand.` : ""}
          </Note>
          <FormatField label="Save as" value={options.format} keep="Same" encodable={batch.encodable} onChange={(format) => setOptions({ format })} />
          {batch.items.some((item) => isGif(item.file)) && <Note><span data-testid="gif-note">{gifNote(options.format)}</span></Note>}
          {(options.format === "keep" || isLossy(options.format)) && <Slider label="Quality" value={options.quality} min={10} max={100} suffix="%" onChange={(quality) => setOptions({ quality })} hint={options.format === "keep" ? "For JPG, WebP and AVIF images." : undefined} />}
          <BatchActions
            batch={batch}
            verb="Crop"
            workingVerb="Cropping"
            zipName="cropped-images.zip"
            onRun={() => void batch.run((item) => ({ kind: "crop", crop: { aspect, box: item.crop }, format: options.format, quality: options.quality / 100 }))}
          />
        </SettingsPanel>
      }
    >
      <ImageFilesPanel
        batch={batch}
        heading="Images to crop"
        detail={detail}
        workingLabel="Cropping"
        selectedId={selected?.id}
        onSelect={items.length > 1 ? setSelectedId : undefined}
        above={selected && <CropEditor key={selected.id} file={selected.file} aspect={aspect} box={selected.crop} onChange={setBox} />}
      />
    </ImageToolLayout>
  )
}
