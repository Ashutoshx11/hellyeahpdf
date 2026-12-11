"use client"

import * as React from "react"
import { FlipHorizontal2, FlipVertical2, RotateCcw, RotateCw } from "lucide-react"

import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { cn } from "@/lib/utils"
import { useToolMemory } from "@/lib/workspace/tool-memory"

import { useImageBatch, type ImageItem } from "../hooks/use-image-batch"
import { describeTurn, isNoTurn, NO_TURN, turnBy, type TurnSpec } from "../model/effects"
import { formatBytes, gifNote, isGif, isLossy } from "../model/formats"
import type { FormatChoice, ImageJob } from "../model/jobs"
import { FormatField, Note, Slider } from "./controls"
import { EffectPreview } from "./effect-preview"
import { BatchActions, ImageFilesPanel, ImageToolLayout, SettingsPanel } from "./image-tool-ui"

type Options = { turn: TurnSpec; format: FormatChoice; quality: number }

const DEFAULTS: Options = { turn: NO_TURN, format: "keep", quality: 92 }

function detail(item: ImageItem) {
  if (!item.output || !item.result) return null
  return <>Saved at <span className="font-medium text-foreground">{item.result.width} × {item.result.height}</span> · {formatBytes(item.output.size)}</>
}

const buttonClass = (on: boolean) => cn(
  "flex min-h-11 flex-col items-center justify-center gap-1 rounded-xl border px-2 py-2 text-[11px] font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring @4xl:min-h-14",
  on ? "border-foreground/30 bg-foreground/[0.08] text-foreground" : "border-border text-muted-foreground hover:bg-foreground/[0.04] hover:text-foreground",
)

export function RotateImagePage({ route }: { route: WorkspaceRoute }) {
  const batch = useImageBatch("rotate")
  const [options, setOptionsState] = useToolMemory<Options>("image-rotate:options", DEFAULTS)
  const [selectedId, setSelectedId] = React.useState<string | undefined>()
  const setOptions = (change: Partial<Options>) => {
    setOptionsState((current) => ({ ...current, ...change }))
    batch.reset()
  }
  const turn = options.turn
  const setTurn = (change: Partial<TurnSpec>) => setOptions({ turn: { ...turn, ...change } })
  const selected = batch.items.find((item) => item.id === selectedId) ?? batch.items[0]
  const job = React.useMemo<ImageJob>(() => ({ kind: "rotate", turn, format: options.format, quality: options.quality / 100 }), [turn, options.format, options.quality])

  return (
    <ImageToolLayout
      route={route}
      aside={
        <SettingsPanel icon={<RotateCw className="size-5" aria-hidden="true" />} title="Rotate & flip">
          <fieldset>
            <legend className="text-[12px] font-medium text-foreground/80">Turn and flip</legend>
            <div className="mt-2 grid grid-cols-4 gap-1.5">
              <button type="button" aria-label="Rotate left" className={buttonClass(false)} onClick={() => setTurn({ turn: turnBy(turn.turn, -90) })}><RotateCcw className="size-4" aria-hidden="true" />Left</button>
              <button type="button" aria-label="Rotate right" className={buttonClass(false)} onClick={() => setTurn({ turn: turnBy(turn.turn, 90) })}><RotateCw className="size-4" aria-hidden="true" />Right</button>
              <button type="button" aria-label="Flip left to right" aria-pressed={turn.flipH} className={buttonClass(turn.flipH)} onClick={() => setTurn({ flipH: !turn.flipH })}><FlipHorizontal2 className="size-4" aria-hidden="true" />Flip ↔</button>
              <button type="button" aria-label="Flip top to bottom" aria-pressed={turn.flipV} className={buttonClass(turn.flipV)} onClick={() => setTurn({ flipV: !turn.flipV })}><FlipVertical2 className="size-4" aria-hidden="true" />Flip ↕</button>
            </div>
          </fieldset>
          <Note><span data-testid="turn-summary">{describeTurn(turn)}</span>{!isNoTurn(turn) && <> <button type="button" className="font-medium text-foreground underline underline-offset-2" onClick={() => setOptions({ turn: NO_TURN })}>Reset</button></>}</Note>
          <FormatField label="Save as" value={options.format} keep="Same" encodable={batch.encodable} onChange={(format) => setOptions({ format })} />
          {batch.items.some((item) => isGif(item.file)) && <Note><span data-testid="gif-note">{gifNote(options.format)}</span></Note>}
          {(options.format === "keep" || isLossy(options.format)) && <Slider label="Quality" value={options.quality} min={10} max={100} suffix="%" onChange={(quality) => setOptions({ quality })} hint={options.format === "keep" ? "For JPG, WebP and AVIF images." : undefined} />}
          <BatchActions batch={batch} verb="Rotate" workingVerb="Rotating" zipName="rotated-images.zip" onRun={() => void batch.run(() => job)} />
        </SettingsPanel>
      }
    >
      <ImageFilesPanel
        batch={batch}
        heading="Images to rotate"
        detail={detail}
        workingLabel="Rotating"
        selectedId={selected?.id}
        onSelect={batch.items.length > 1 ? setSelectedId : undefined}
        selectLabel={(item) => `Preview ${item.file.name}`}
        above={selected && <EffectPreview file={selected.file} job={job} label="Rotated preview" />}
      />
    </ImageToolLayout>
  )
}
