"use client"

/** The Background tab: wallpapers, gradients, colours and your own image, each a grid of preset tiles. */

import * as React from "react"
import { ChevronRight, ImagePlus } from "lucide-react"

import { PresetGrid, PresetTile } from "@/components/studio-editor/kit"
import { collectionLabel } from "@/components/graphics/wallpaper-picker"
import { drawWallpaper, OLDER_WALLPAPERS, WALLPAPER_COLLECTIONS, wallpaperUrl, type Wallpaper } from "@/lib/graphics/wallpapers"
import { cn } from "@/lib/utils"

import type { Background, ScreenProject, Style } from "../model/project"
import type { ScreenEditor } from "../hooks/use-screen-editor"
import { FillTile } from "./tiles"
import { ColorRow, Section, SliderRow } from "./ui"

export const GRADIENTS = [
  { name: "Indigo", from: "#6366f1", to: "#ec4899" },
  { name: "Ocean", from: "#0ea5e9", to: "#6366f1" },
  { name: "Lagoon", from: "#10b981", to: "#22d3ee" },
  { name: "Sunset", from: "#f97316", to: "#db2777" },
  { name: "Citrus", from: "#facc15", to: "#f97316" },
  { name: "Slate", from: "#111827", to: "#374151" },
] as const

export const SOLIDS = [
  { name: "White", color: "#ffffff" },
  { name: "Paper", color: "#f4f4f5" },
  { name: "Ink", color: "#111827" },
  { name: "Night", color: "#0b0d12" },
  { name: "Navy", color: "#1e3a8a" },
  { name: "Forest", color: "#064e3b" },
  { name: "Rust", color: "#7c2d12" },
  { name: "Plum", color: "#581c87" },
] as const

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

/** A drawn (older) wallpaper's thumbnail: the same drawing the frame uses, on a small canvas. */
function DrawnThumb({ paper }: { paper: Wallpaper }) {
  const ref = React.useRef<HTMLCanvasElement>(null)
  React.useEffect(() => {
    const canvas = ref.current
    const context = canvas?.getContext("2d")
    if (canvas && context) drawWallpaper(context, paper, canvas.width, canvas.height)
  }, [paper])
  return <canvas ref={ref} width={160} height={100} className="absolute inset-0 size-full" aria-hidden="true" />
}

function WallpaperTile({ paper, selected, onSelect }: { paper: Wallpaper; selected: boolean; onSelect: () => void }) {
  const thumb = wallpaperUrl(paper, "thumb")
  return (
    <PresetTile label={paper.name} selected={selected} onSelect={onSelect} aspect="wide">
      <span className="absolute inset-0" style={{ background: paper.base }} />
      {/* eslint-disable-next-line @next/next/no-img-element -- a tiny static thumbnail; next/image adds nothing here */}
      {thumb ? <img src={thumb} alt="" width={160} height={100} loading="lazy" decoding="async" draggable={false} className="absolute inset-0 size-full object-cover" /> : <DrawnThumb paper={paper} />}
    </PresetTile>
  )
}

export function BackgroundPanel({ editor, doc, onNotice, live, set }: {
  editor: ScreenEditor
  doc: ScreenProject
  onNotice: (text: string, error?: boolean) => void
  live: (patch: Partial<Style>) => void
  set: (patch: Partial<Style>) => void
}) {
  const background = doc.style.background
  const imageInput = React.useRef<HTMLInputElement>(null)
  const olderChosen = background.kind === "wallpaper" && OLDER_WALLPAPERS.some((paper) => paper.id === background.id)
  const [olderOpen, setOlderOpen] = React.useState(false)
  const older = olderOpen || olderChosen
  const setBackground = (next: Background) => set({ background: next })
  const angle = background.kind === "gradient" ? background.angle : 135

  async function chooseImage(file: File) {
    try {
      const asset = await editor.addImage(file)
      editor.commit((value) => ({ ...value, images: { ...value.images, [asset.id]: asset }, style: { ...value.style, background: { kind: "image", assetId: asset.id } } }))
    } catch (error) {
      onNotice(error instanceof Error ? error.message : "The image couldn’t be used.", true)
    }
  }

  return (
    <>
      <input ref={imageInput} type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/avif" className="sr-only" tabIndex={-1} aria-label="Choose a background image"
        onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void chooseImage(file) }} />

      <Section id="wallpaper" title="Wallpaper">
        {WALLPAPER_COLLECTIONS.map((group, index) => (
          <React.Fragment key={group.id}>
            <p className={cn("text-[11px] font-medium text-muted-foreground", index > 0 && "pt-2")} aria-hidden="true">{group.name}</p>
            <PresetGrid label={collectionLabel(group.id, group.name)}>
              {group.papers.map((paper) => (
                <WallpaperTile key={paper.id} paper={paper} selected={background.kind === "wallpaper" && background.id === paper.id} onSelect={() => setBackground({ kind: "wallpaper", id: paper.id })} />
              ))}
            </PresetGrid>
          </React.Fragment>
        ))}
        <button type="button" aria-expanded={older} onClick={() => setOlderOpen(!older)}
          className="-mx-1 flex h-11 items-center gap-1 rounded-md px-1 text-[11px] font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring @4xl:h-7">
          <ChevronRight className={cn("size-3.5 transition-transform", older && "rotate-90")} aria-hidden="true" /> Older
        </button>
        {older && (
          <PresetGrid label="Older wallpapers" columns={4}>
            {OLDER_WALLPAPERS.map((paper) => (
              <WallpaperTile key={paper.id} paper={paper} selected={background.kind === "wallpaper" && background.id === paper.id} onSelect={() => setBackground({ kind: "wallpaper", id: paper.id })} />
            ))}
          </PresetGrid>
        )}
      </Section>

      <Section id="gradient" title="Gradient">
        <PresetGrid label="Gradient">
          {GRADIENTS.map((gradient) => (
            <PresetTile key={gradient.name} label={gradient.name} aspect="wide"
              selected={background.kind === "gradient" && same(background.from, gradient.from) && same(background.to, gradient.to)}
              onSelect={() => setBackground({ kind: "gradient", from: gradient.from, to: gradient.to, angle })}>
              <FillTile background={`linear-gradient(135deg, ${gradient.from}, ${gradient.to})`} />
            </PresetTile>
          ))}
        </PresetGrid>
        {background.kind === "gradient" && (
          <>
            <ColorRow label="From" value={background.from} onChange={(from) => setBackground({ ...background, from })} swatches={["#6366f1", "#0ea5e9", "#10b981", "#f59e0b", "#ef4444", "#111827"]} />
            <ColorRow label="To" value={background.to} onChange={(to) => setBackground({ ...background, to })} swatches={["#ec4899", "#8b5cf6", "#22d3ee", "#facc15", "#f97316", "#374151"]} />
            <SliderRow label="Angle" value={background.angle} min={0} max={360} step={5} format={(value) => `${value}°`} onChange={(next) => live({ background: { ...background, angle: next } })} onCommit={(next) => set({ background: { ...background, angle: next } })} />
          </>
        )}
      </Section>

      <Section id="colour" title="Colour">
        <PresetGrid label="Colour" columns={4}>
          {SOLIDS.map((solid) => (
            <PresetTile key={solid.name} label={solid.name} selected={background.kind === "solid" && same(background.color, solid.color)} onSelect={() => setBackground({ kind: "solid", color: solid.color })}>
              <FillTile background={solid.color} />
            </PresetTile>
          ))}
        </PresetGrid>
        {background.kind === "solid" && <ColorRow label="Custom colour" value={background.color} onChange={(color) => setBackground({ kind: "solid", color })} swatches={[]} />}
      </Section>

      <Section id="image" title="Image">
        <PresetGrid label="Image">
          <PresetTile label={background.kind === "image" ? "Replace" : "Your image"} title="Choose an image from this device" selected={background.kind === "image"} onSelect={() => imageInput.current?.click()}>
            <ImagePlus className="size-5 text-muted-foreground" aria-hidden="true" />
          </PresetTile>
        </PresetGrid>
        {background.kind === "image" && <p className="truncate text-[11px] text-muted-foreground">{doc.images[background.assetId]?.name}</p>}
      </Section>
    </>
  )
}
