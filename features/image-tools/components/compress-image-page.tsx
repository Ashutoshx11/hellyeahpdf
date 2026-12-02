"use client"

import * as React from "react"
import { Minimize2 } from "lucide-react"

import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { useToolMemory } from "@/lib/workspace/tool-memory"

import { useImageBatch, type ImageItem } from "../hooks/use-image-batch"
import { formatBytes, sizeChange } from "../model/formats"
import { Note, Segmented, Slider } from "./controls"
import { BatchActions, ImageFilesPanel, ImageToolLayout, SettingsPanel } from "./image-tool-ui"

type Options = { quality: number; format: "keep" | "webp" }

const DEFAULTS: Options = { quality: 80, format: "keep" }

function detail(item: ImageItem) {
  if (!item.output || !item.result) return null
  if (item.result.keptOriginal) return <>Already well compressed, so the original is kept ({formatBytes(item.file.size)}).</>
  return (
    <>
      {formatBytes(item.file.size)} → <span className="font-medium text-foreground">{formatBytes(item.output.size)}</span> ({sizeChange(item.file.size, item.output.size)})
    </>
  )
}

export function CompressImagePage({ route }: { route: WorkspaceRoute }) {
  const batch = useImageBatch("compress")
  const [options, setOptionsState] = useToolMemory<Options>("image-compress:options", DEFAULTS)
  const setOptions = (change: Partial<Options>) => {
    setOptionsState((current) => ({ ...current, ...change }))
    batch.reset()
  }
  const done = batch.finished
  const before = done.reduce((sum, item) => sum + item.file.size, 0)
  const after = done.reduce((sum, item) => sum + item.output!.size, 0)
  const webp = batch.encodable.has("webp")

  return (
    <ImageToolLayout
      route={route}
      aside={
        <SettingsPanel icon={<Minimize2 className="size-5" aria-hidden="true" />} title="Compression">
          <Slider label="Quality" value={options.quality} min={10} max={100} suffix="%" onChange={(quality) => setOptions({ quality })} hint="80% looks the same to most people and is far smaller. Lower is smaller still." />
          <Segmented
            label="Save as"
            value={options.format}
            options={[{ value: "keep", label: "Same format" }, { value: "webp", label: "WebP", disabled: !webp, title: webp ? undefined : "This browser can’t save WebP images" }]}
            onChange={(format) => setOptions({ format })}
          />
          <Note>{options.format === "webp"
            ? "WebP is usually much smaller than JPG or PNG and works in every current browser."
            : "PNG is lossless, so quality doesn’t change it; save as WebP for much smaller PNGs. GIF and BMP are saved as PNG."}</Note>
          <BatchActions
            batch={batch}
            verb="Compress"
            workingVerb="Compressing"
            zipName="compressed-images.zip"
            onRun={() => void batch.run(() => ({ kind: "compress", quality: options.quality / 100, format: options.format }))}
            summary={done.length > 0 && (
              <p className="rounded-xl border border-border bg-background/30 px-3 py-2.5 text-[11px] leading-5 text-muted-foreground" data-testid="compress-total">
                Total {formatBytes(before)} → <span className="font-medium text-foreground">{formatBytes(after)}</span> ({sizeChange(before, after)}) for {done.length} image{done.length === 1 ? "" : "s"}
              </p>
            )}
          />
        </SettingsPanel>
      }
    >
      <ImageFilesPanel batch={batch} heading="Images to compress" detail={detail} workingLabel="Compressing" />
    </ImageToolLayout>
  )
}
