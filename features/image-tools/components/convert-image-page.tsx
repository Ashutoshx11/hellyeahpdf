"use client"

import * as React from "react"
import { Repeat2 } from "lucide-react"

import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { useToolMemory } from "@/lib/workspace/tool-memory"

import { useImageBatch, type ImageItem } from "../hooks/use-image-batch"
import { FORMAT_LABEL, formatBytes, isLossy, type OutputFormat } from "../model/formats"
import { ColorField, FormatField, Note, Slider } from "./controls"
import { BatchActions, ImageFilesPanel, ImageToolLayout, SettingsPanel } from "./image-tool-ui"

type Options = { format: OutputFormat; quality: number; background: string }

const DEFAULTS: Options = { format: "jpeg", quality: 90, background: "#ffffff" }

function detail(item: ImageItem) {
  if (!item.output || !item.result) return null
  return <>{FORMAT_LABEL[item.result.input]} → <span className="font-medium text-foreground">{FORMAT_LABEL[item.result.format]}</span> · {formatBytes(item.output.size)} · {item.result.width} × {item.result.height}</>
}

export function ConvertImagePage({ route }: { route: WorkspaceRoute }) {
  const batch = useImageBatch("convert")
  const [options, setOptionsState] = useToolMemory<Options>("image-convert:options", DEFAULTS)
  const setOptions = (change: Partial<Options>) => {
    setOptionsState((current) => ({ ...current, ...change }))
    batch.reset()
  }
  // A format chosen earlier in a browser that could save it, now in one that can't.
  const unsupported = batch.encodersKnown && !batch.encodable.has(options.format)

  return (
    <ImageToolLayout
      route={route}
      aside={
        <SettingsPanel icon={<Repeat2 className="size-5" aria-hidden="true" />} title="Convert to">
          <FormatField label="Format" value={options.format} encodable={batch.encodable} onChange={(format) => setOptions({ format })} />
          {isLossy(options.format) && <Slider label="Quality" value={options.quality} min={10} max={100} suffix="%" onChange={(quality) => setOptions({ quality })} />}
          {options.format === "jpeg" && <ColorField label="Background for transparent areas" value={options.background} onChange={(background) => setOptions({ background })} />}
          <Note>
            {options.format === "png" ? "PNG is lossless and keeps transparency. Photos get much bigger as PNG." : options.format === "jpeg" ? "JPG has no transparency, so see-through areas get the background colour." : `${FORMAT_LABEL[options.format]} keeps transparency and is much smaller than JPG or PNG.`}
            {!batch.encodable.has("avif") && batch.encodersKnown ? " This browser can’t save AVIF." : ""}
          </Note>
          <BatchActions
            batch={batch}
            verb="Convert"
            workingVerb="Converting"
            zipName={`converted-to-${FORMAT_LABEL[options.format].toLowerCase()}.zip`}
            disabled={unsupported}
            onRun={() => void batch.run(() => ({ kind: "convert", format: options.format, quality: options.quality / 100, background: options.background }))}
          />
        </SettingsPanel>
      }
    >
      <ImageFilesPanel batch={batch} heading="Images to convert" detail={detail} workingLabel="Converting" />
    </ImageToolLayout>
  )
}
