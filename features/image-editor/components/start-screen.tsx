"use client"

import * as React from "react"
import { ArrowLeft, FolderOpen, ImageIcon, LoaderCircle, PaintbrushVertical, Plus } from "lucide-react"

import { barButton, CanvasArea, EditorFrame, EditorTopBar, Panel, PanelSection, PanelTabs } from "@/components/studio-editor/kit"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { cn } from "@/lib/utils"

import { MAX_PIXELS, MAX_SIDE, PRESETS, createDocument, fitsCanvas, type Background, type EditorDocument } from "../model/document"
import { PROJECT_EXTENSION } from "../model/project"
import { IMAGE_ACCEPT } from "../lib/assets"
import { NumberInput } from "./controls"

/**
 * Pick a size (or an image, or a saved project) to start a design, in the same editor frame the design is then
 * edited in: the sizes and the background on the left, and a big drop target for an image on the canvas.
 */
export function StartScreen({ route, busy, notice, canResume, onResume, onCreate, onImage, onOpenProject }: {
  route: WorkspaceRoute
  busy: boolean
  notice: { text: string; error?: boolean } | null
  canResume: boolean
  onResume: () => void
  onCreate: (doc: EditorDocument) => void
  onImage: (file: File) => void
  onOpenProject: () => void
}) {
  const [width, setWidth] = React.useState(1200)
  const [height, setHeight] = React.useState(800)
  const [background, setBackground] = React.useState<"white" | "transparent">("white")
  const [dragging, setDragging] = React.useState(false)
  const imageInput = React.useRef<HTMLInputElement>(null)
  const fill: Background = background === "white" ? { kind: "color", color: "#ffffff" } : { kind: "transparent" }
  const chooseImage = () => imageInput.current?.click()
  // Each side can be up to 16,384 px, but not both at once: past the pixel limit nothing could export it.
  const fits = fitsCanvas(width, height)
  const errorId = React.useId()

  const topBar = (
    <EditorTopBar icon={PaintbrushVertical} title={route.title} subtitle="Images never leave this device"
      start={canResume ? (
        <button type="button" className={barButton("ghost")} onClick={onResume}>
          <ArrowLeft className="size-3.5" aria-hidden="true" /> Back to your design
        </button>
      ) : undefined}
      end={(
        <>
          <button type="button" className={barButton("outline")} onClick={onOpenProject} disabled={busy} title={`Open a ${PROJECT_EXTENSION} project`} aria-label="Open project">
            <FolderOpen className="size-3.5" aria-hidden="true" /><span className="hidden @md:inline">Open project</span>
          </button>
          <button type="button" className={barButton("primary")} onClick={chooseImage} disabled={busy}>
            {busy ? <LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" /> : <ImageIcon className="size-3.5" aria-hidden="true" />} Open an image
          </button>
        </>
      )}
    />
  )

  const left = (
    <Panel label="New design">
      <PanelSection id="ie-start-sizes" title="New design">
        <p className="text-[12px] leading-4 text-muted-foreground">{canResume ? "A new design replaces the one kept in this browser. Save it as a project first to keep it." : "Pick a size. You can change it later."}</p>
        <ul className="grid grid-cols-3 gap-2 @xl:grid-cols-5 @4xl:grid-cols-3" aria-label="Sizes">
          {PRESETS.map((preset) => {
            const ratio = preset.width / preset.height
            return (
              <li key={preset.id} className="min-w-0">
                <button type="button" disabled={busy} title={`${preset.label}, ${preset.detail}`}
                  onClick={() => onCreate(createDocument(preset.width, preset.height, { name: preset.label, background: fill }))}
                  className="group flex w-full min-w-0 flex-col items-center gap-1.5 rounded-xl p-1 outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40">
                  <span className="flex aspect-square w-full items-center justify-center rounded-xl border border-border bg-foreground/[0.04] transition-[border-color,transform] group-hover:border-foreground/25 group-active:scale-[0.97]" aria-hidden="true">
                    <span className={cn("rounded-[3px] border border-foreground/40", background === "white" ? "bg-white" : "bg-[conic-gradient(var(--muted)_25%,transparent_0_50%,var(--muted)_0_75%,transparent_0)] bg-[length:6px_6px]")}
                      style={{ width: ratio >= 1 ? 34 : 34 * ratio, height: ratio >= 1 ? 34 / ratio : 34 }} />
                  </span>
                  <span className="w-full truncate text-center text-[11px] leading-4 text-foreground/85 group-hover:text-foreground">{preset.label}</span>
                  <span className="-mt-1.5 w-full truncate text-center font-mono text-[10px] leading-4 text-muted-foreground">{preset.detail}</span>
                </button>
              </li>
            )
          })}
        </ul>
      </PanelSection>
      <PanelSection id="ie-start-background" title="Background">
        <PanelTabs label="Background" idBase="ie-start-bg" value={background} onChange={setBackground}
          tabs={[{ value: "white", label: "White" }, { value: "transparent", label: "Transparent" }]} />
      </PanelSection>
      <PanelSection id="ie-start-custom" title="Custom size">
        <form className="space-y-3" aria-label="Custom size"
          onSubmit={(event) => { event.preventDefault(); if (fits) onCreate(createDocument(width, height, { name: "Untitled design", background: fill })) }}>
          <div className="grid grid-cols-2 gap-2">
            <NumberInput label="Width" value={width} min={1} max={MAX_SIDE} suffix="px" onChange={setWidth} />
            <NumberInput label="Height" value={height} min={1} max={MAX_SIDE} suffix="px" onChange={setHeight} />
          </div>
          {!fits && (
            <p id={errorId} role="alert" className="text-[11px] leading-4 text-destructive" data-testid="custom-size-error">
              {width.toLocaleString("en")} × {height.toLocaleString("en")} is more pixels than browsers can draw. Keep it under {MAX_PIXELS / 1_000_000} million pixels, about 10,950 × 10,950.
            </p>
          )}
          <button type="submit" disabled={busy || !fits} aria-describedby={fits ? undefined : errorId} className={cn(barButton("outline"), "w-full")}>
            <Plus className="size-3.5" aria-hidden="true" /> Create {width} × {height}
          </button>
        </form>
      </PanelSection>
    </Panel>
  )

  return (
    <EditorFrame topBar={topBar} left={left} layoutId="image-editor-start" leftLabel="New design" testId="image-editor-start">
      <input ref={imageInput} type="file" accept={IMAGE_ACCEPT} className="sr-only" tabIndex={-1} aria-label="Choose an image to start from" onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) onImage(file) }} />
      <CanvasArea label="Start" className="h-[58svh] shrink-0 basis-auto @4xl:h-auto @4xl:shrink @4xl:basis-0"
        pill={notice ? (
          <p role={notice.error ? "alert" : "status"} className={cn("max-w-xl rounded-xl border px-3.5 py-2 text-[12px] shadow-sm", notice.error ? "border-destructive/30 bg-destructive/10 text-destructive" : "border-border bg-card/80 text-foreground/85")}>{notice.text}</p>
        ) : undefined}>
        <button type="button" disabled={busy} onClick={chooseImage}
          onDragEnter={(event) => { event.preventDefault(); setDragging(true) }}
          onDragOver={(event) => event.preventDefault()}
          onDragLeave={() => setDragging(false)}
          onDrop={(event) => { event.preventDefault(); setDragging(false); const file = event.dataTransfer.files[0]; if (file) onImage(file) }}
          className={cn("group absolute inset-3 flex flex-col items-center justify-center rounded-xl border border-dashed px-6 text-center outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring @4xl:inset-5",
            dragging ? "border-foreground/50 bg-foreground/[0.05]" : "border-border hover:border-foreground/25 hover:bg-foreground/[0.02]")}>
          <span className="flex size-14 items-center justify-center rounded-2xl border border-border bg-card text-muted-foreground shadow-sm group-hover:text-foreground">
            {busy ? <LoaderCircle className="size-5 animate-spin" aria-hidden="true" /> : <ImageIcon className="size-5" aria-hidden="true" />}
          </span>
          <span className="mt-4 text-[13px] font-medium text-foreground">Start from an image</span>
          <span className="mt-1 max-w-xs text-[12px] leading-5 text-muted-foreground">Drop one here or click to choose. The design takes the image’s size. Or pick a size on the left.</span>
        </button>
      </CanvasArea>
    </EditorFrame>
  )
}
