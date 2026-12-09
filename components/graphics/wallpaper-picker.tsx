"use client"

/** Real wallpaper thumbnails in their collections (Fluid, Silk, Glow, Aura, Layers), with the older drawn ones under "Older". */

import * as React from "react"
import { ChevronRight } from "lucide-react"

import { cn } from "@/lib/utils"
import { drawWallpaper, OLDER_WALLPAPERS, WALLPAPER_COLLECTIONS, wallpaperUrl, type Wallpaper } from "@/lib/graphics/wallpapers"

/** Each collection's radio group; Layers keeps the plain "Wallpaper" name it had before there were collections. */
export const collectionLabel = (id: string, name: string) => (id === "layers" ? "Wallpaper" : `${name} wallpapers`)

/** A drawn wallpaper's thumbnail: the same drawing the frame uses, on a small canvas. */
function DrawnThumb({ paper }: { paper: Wallpaper }) {
  const ref = React.useRef<HTMLCanvasElement>(null)
  React.useEffect(() => {
    const canvas = ref.current
    const context = canvas?.getContext("2d")
    if (canvas && context) drawWallpaper(context, paper, canvas.width, canvas.height)
  }, [paper])
  return <canvas ref={ref} width={160} height={100} className="size-full" aria-hidden="true" />
}

function Swatch({ paper, selected, onSelect }: { paper: Wallpaper; selected: boolean; onSelect: (id: string) => void }) {
  const thumb = wallpaperUrl(paper, "thumb")
  return (
    <button type="button" role="radio" aria-checked={selected} aria-label={paper.name} title={paper.name} data-wallpaper={paper.id} onClick={() => onSelect(paper.id)}
      className={cn("relative aspect-[16/10] overflow-hidden rounded-md outline-none ring-offset-2 ring-offset-card transition-transform hover:scale-[1.04] focus-visible:ring-2 focus-visible:ring-ring",
        selected ? "ring-2 ring-foreground/80" : "shadow-[0_0_0_1px_rgb(0_0_0/0.1)] dark:shadow-[0_0_0_1px_rgb(255_255_255/0.1)]")}
      style={{ background: paper.base }}>
      {/* eslint-disable-next-line @next/next/no-img-element -- a tiny static thumbnail; next/image adds nothing here */}
      {thumb ? <img src={thumb} alt="" width={160} height={100} loading="lazy" decoding="async" draggable={false} className="size-full object-cover" /> : <DrawnThumb paper={paper} />}
    </button>
  )
}

export function WallpaperPicker({ value, onChange, className }: { value: string | null; onChange: (id: string) => void; className?: string }) {
  const older = OLDER_WALLPAPERS.some((paper) => paper.id === value)
  const [expanded, setExpanded] = React.useState(false)
  // A project that uses an older wallpaper shows the older ones, so its choice is visible.
  const open = expanded || older
  return (
    <div className={cn("space-y-2", className)}>
      {WALLPAPER_COLLECTIONS.map((group) => (
        <div key={group.id} className="space-y-1.5">
          <p className="text-[11px] font-medium text-muted-foreground" aria-hidden="true">{group.name}</p>
          <div className="grid grid-cols-4 gap-1.5" role="radiogroup" aria-label={collectionLabel(group.id, group.name)}>
            {group.papers.map((paper) => <Swatch key={paper.id} paper={paper} selected={value === paper.id} onSelect={onChange} />)}
          </div>
        </div>
      ))}
      <button type="button" aria-expanded={open} onClick={() => setExpanded(!open)}
        className="flex items-center gap-1 rounded text-[11px] text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
        <ChevronRight className={cn("size-3 transition-transform", open && "rotate-90")} aria-hidden="true" /> Older
      </button>
      {open && (
        <div className="grid grid-cols-6 gap-1.5" role="radiogroup" aria-label="Older wallpapers">
          {OLDER_WALLPAPERS.map((paper) => <Swatch key={paper.id} paper={paper} selected={value === paper.id} onSelect={onChange} />)}
        </div>
      )}
    </div>
  )
}
