"use client"

import * as React from "react"
import { ArrowLeft, FolderOpen, ImageIcon, LoaderCircle, LockKeyhole } from "lucide-react"

import { ActionButton, ActionLabel } from "@/components/ui/action-button"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { cn } from "@/lib/utils"

import { MAX_SIDE, PRESETS, createDocument, type Background, type EditorDocument } from "../model/document"
import { PROJECT_EXTENSION } from "../model/project"
import { IMAGE_ACCEPT } from "../lib/assets"
import { NumberInput, Segmented } from "./controls"

/** Pick a size (or an image, or a saved project) to start a design. */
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

  return (
    <div className="mx-auto min-h-full w-full max-w-[1180px] px-4 py-8 sm:px-7 md:py-14">
      <header className="flex flex-col gap-5 border-b border-border pb-8 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[11px] font-medium tracking-[0.1em] text-primary uppercase">{route.section}</p>
          <h1 className="mt-3 text-[clamp(32px,3.6vw,48px)] leading-[1.05] font-semibold tracking-[-0.055em] text-pretty text-foreground">{route.title}</h1>
          <p className="mt-3 max-w-xl text-sm leading-6 text-muted-foreground">Compose images, text and shapes in layers, then export a PNG, JPG or WebP. Your design is kept in this browser as you work.</p>
        </div>
        <span className="flex w-fit shrink-0 items-center gap-2 rounded-full border border-border bg-card/60 px-3 py-1.5 text-[11px] text-muted-foreground">
          <LockKeyhole className="size-3.5 text-primary" aria-hidden="true" /> Images never leave this device
        </span>
      </header>

      {canResume && (
        <button type="button" onClick={onResume} className="mt-6 flex items-center gap-2 rounded-xl border border-border bg-card/70 px-3 py-2 text-xs font-medium outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring">
          <ArrowLeft className="size-3.5" aria-hidden="true" /> Back to your design
        </button>
      )}
      {notice && <p className={cn("mt-4 rounded-xl border px-3 py-2 text-[11px]", notice.error ? "border-destructive/20 bg-destructive/10 text-destructive" : "border-border text-muted-foreground")} role={notice.error ? "alert" : "status"}>{notice.text}</p>}

      <div className="mt-8 grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <section aria-labelledby="new-design-heading" className="placeholder-panel min-w-0 rounded-3xl p-5">
          <h2 id="new-design-heading" className="text-sm font-medium">New design</h2>
          <p className="mt-1 text-xs text-muted-foreground">{canResume ? "Starting a new design replaces the one kept in this browser. Save it as a project first if you want to keep it." : "Pick a size. You can change it later."}</p>
          <ul className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-3" aria-label="Sizes">
            {PRESETS.map((preset) => {
              const ratio = preset.width / preset.height
              return (
                <li key={preset.id}>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onCreate(createDocument(preset.width, preset.height, { name: preset.label, background: fill }))}
                    className="group flex h-full w-full flex-col items-start gap-3 rounded-2xl border border-border bg-card p-3 text-left shadow-sm outline-none hover:border-primary/50 focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40"
                  >
                    <span className="flex h-14 w-full items-center justify-center">
                      <span className="rounded-[3px] border border-foreground/30 bg-muted group-hover:border-primary" style={{ width: ratio >= 1 ? 52 : 52 * ratio, height: ratio >= 1 ? 52 / ratio : 52 }} />
                    </span>
                    <span>
                      <span className="block text-xs font-medium">{preset.label}</span>
                      <span className="block font-mono text-[10px] text-muted-foreground">{preset.detail}</span>
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
          <form
            className="mt-5 flex flex-wrap items-end gap-2 border-t border-border pt-5"
            aria-label="Custom size"
            onSubmit={(event) => { event.preventDefault(); onCreate(createDocument(width, height, { name: "Untitled design", background: fill })) }}
          >
            <NumberInput className="w-28" label="Width" value={width} min={1} max={MAX_SIDE} suffix="px" onChange={setWidth} />
            <NumberInput className="w-28" label="Height" value={height} min={1} max={MAX_SIDE} suffix="px" onChange={setHeight} />
            <ActionButton type="submit" size="md" disabled={busy}>Create {width} × {height}</ActionButton>
          </form>
          <div className="mt-5 max-w-xs">
            <Segmented<"white" | "transparent">
              label="Background"
              value={background}
              onChange={setBackground}
              options={[{ value: "white", label: "White", title: "White background" }, { value: "transparent", label: "Transparent", title: "Transparent background" }]}
            />
          </div>
        </section>

        <aside className="flex min-w-0 flex-col gap-3">
          <input ref={imageInput} type="file" accept={IMAGE_ACCEPT} className="sr-only" tabIndex={-1} aria-label="Choose an image to start from" onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) onImage(file) }} />
          <button
            type="button"
            disabled={busy}
            onClick={() => imageInput.current?.click()}
            onDragEnter={(event) => { event.preventDefault(); setDragging(true) }}
            onDragOver={(event) => event.preventDefault()}
            onDragLeave={() => setDragging(false)}
            onDrop={(event) => { event.preventDefault(); setDragging(false); const file = event.dataTransfer.files[0]; if (file) onImage(file) }}
            className={cn("group flex min-h-[220px] w-full flex-col items-center justify-center rounded-3xl border border-dashed px-6 text-center outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring", dragging ? "border-primary bg-primary/[0.07]" : "border-border bg-card/30 hover:border-primary/50")}
          >
            <span className="flex size-14 items-center justify-center rounded-2xl border border-border bg-card text-muted-foreground shadow-sm group-hover:text-primary">
              {busy ? <LoaderCircle className="size-5 animate-spin" aria-hidden="true" /> : <ImageIcon className="size-5" aria-hidden="true" />}
            </span>
            <span className="mt-4 text-sm font-medium">Start from an image</span>
            <span className="mt-1 text-xs text-muted-foreground">The design takes the image’s size.</span>
            <ActionLabel className="mt-4">Open an image</ActionLabel>
          </button>
          <button type="button" onClick={onOpenProject} disabled={busy} className="flex items-center gap-3 rounded-2xl border border-border bg-card/70 p-4 text-left outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40">
            <FolderOpen className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span><span className="block text-xs font-medium">Open a project</span><span className="block text-[11px] text-muted-foreground">A {PROJECT_EXTENSION} file saved from this editor</span></span>
          </button>
        </aside>
      </div>
    </div>
  )
}
