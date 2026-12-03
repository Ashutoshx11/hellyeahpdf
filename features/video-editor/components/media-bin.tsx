"use client"

import * as React from "react"
import { Film, ImageIcon, LoaderCircle, LockKeyhole, Music, Plus, Trash2, Upload } from "lucide-react"

import { formatBytes, formatTime } from "@/lib/media/model/formats"
import { cn } from "@/lib/utils"

import type { Asset, VideoProject } from "../model/document"
import { MEDIA_ACCEPT } from "../model/media"
import type { MediaStore } from "../lib/media-store"
import { MEDIA_DRAG } from "./timeline"
import { softButton } from "./ui"

const ICON = { video: Film, image: ImageIcon, audio: Music }

const rowButton = "flex size-11 shrink-0 items-center justify-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-foreground/[0.06] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring @4xl:size-7"

/** The project's files: import, thumbnails and lengths, drag onto the timeline or add at the playhead, remove. */
export function MediaBin({ doc, media, importing, onImport, onAdd, onRemove }: {
  doc: VideoProject
  media: MediaStore
  importing: boolean
  onImport: (files: File[]) => void
  onAdd: (asset: Asset) => void
  onRemove: (asset: Asset) => void
}) {
  const input = React.useRef<HTMLInputElement>(null)
  const assets = Object.values(doc.assets)
  const uses = (asset: Asset) => doc.tracks.reduce((count, track) => count + track.clips.filter((clip) => clip.kind !== "text" && clip.assetId === asset.id).length, 0)
  return (
    <section
      className="flex h-full min-h-0 min-w-0 flex-col"
      aria-label="Media"
      onDragOver={(event) => { if (event.dataTransfer.types.includes("Files")) event.preventDefault() }}
      onDrop={(event) => { if (event.dataTransfer.files.length) { event.preventDefault(); event.stopPropagation(); onImport([...event.dataTransfer.files]) } }}
    >
      <div className="flex min-h-12 shrink-0 items-center gap-2 py-1.5 pr-2 pl-4">
        <h2 className="text-[13px] font-semibold tracking-tight">Media</h2>
        {assets.length > 0 && <span className="text-[11px] text-muted-foreground tabular-nums">{assets.length}</span>}
        {importing && <span className="flex min-w-0 items-center gap-1 text-[11px] text-muted-foreground" role="status"><LoaderCircle className="size-3 shrink-0 animate-spin" aria-hidden="true" /> Reading</span>}
        <button type="button" onClick={() => input.current?.click()} className={cn(softButton, "ml-auto")} title="Import videos, images and sound">
          <Upload className="size-3.5" aria-hidden="true" /> Import
        </button>
        <input ref={input} type="file" multiple accept={MEDIA_ACCEPT} className="sr-only" tabIndex={-1} aria-label="Choose media files" onChange={(event) => { const files = [...(event.target.files ?? [])]; event.target.value = ""; if (files.length) onImport(files) }} />
      </div>
      {assets.length === 0 ? (
        <button type="button" onClick={() => input.current?.click()} className="mx-3 mb-3 flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border px-4 py-6 text-center text-[12px] leading-4 text-muted-foreground outline-none transition-colors hover:border-foreground/30 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
          <Upload className="size-4" aria-hidden="true" />
          <span>Drop videos, sound and images here, or choose them.</span>
          <span className="flex items-center gap-1 text-[11px]"><LockKeyhole className="size-3" aria-hidden="true" /> They stay on this device.</span>
        </button>
      ) : (
        <ul className="grid min-h-0 content-start gap-0.5 overflow-y-auto px-2 pb-2 @md:grid-cols-2 @4xl:grid-cols-1" aria-label="Media files">
          {assets.map((asset) => {
            const Icon = ICON[asset.kind]
            const thumbnail = media.thumbnail(asset.id)
            const count = uses(asset)
            return (
              <li
                key={asset.id}
                draggable
                onDragStart={(event) => { event.dataTransfer.setData(MEDIA_DRAG, asset.id); event.dataTransfer.effectAllowed = "copy" }}
                className="group flex min-w-0 cursor-grab items-center gap-2 rounded-lg py-1 pr-0.5 pl-1.5 transition-colors hover:bg-foreground/[0.04] active:cursor-grabbing"
                data-media-name={asset.name}
                data-media-kind={asset.kind}
                title={`${asset.name} · ${formatBytes(asset.size)}${asset.width ? ` · ${asset.width}×${asset.height}` : ""}${asset.kind === "video" && !asset.hasAudio ? " · no sound" : ""}. Drag onto the timeline.`}
              >
                <span className="relative flex aspect-video w-10 shrink-0 items-center justify-center overflow-hidden rounded-md bg-foreground/[0.06] text-muted-foreground">
                  {/* eslint-disable-next-line @next/next/no-img-element -- a local object URL, never optimisable */}
                  {thumbnail ? <img src={thumbnail} alt="" className="size-full object-cover" draggable={false} /> : <Icon className="size-3.5" aria-hidden="true" />}
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-[12px] leading-4 font-medium">{asset.name}</span>
                  <span className="flex items-center gap-1 text-[11px] leading-4 text-muted-foreground tabular-nums">
                    <Icon className="size-3 shrink-0" aria-hidden="true" />
                    {asset.kind === "image" ? "Image" : <span data-testid="media-duration">{formatTime(asset.duration, { tenths: true })}</span>}
                  </span>
                </span>
                <button type="button" onClick={() => onAdd(asset)} className={rowButton} aria-label={`Add ${asset.name} to the timeline`} title="Add at the playhead"><Plus className="size-3.5" aria-hidden="true" /></button>
                <button
                  type="button"
                  onClick={() => { if (!count || window.confirm(`Remove “${asset.name}” and the ${count} clip${count === 1 ? "" : "s"} that use it?`)) onRemove(asset) }}
                  className={cn(rowButton, "hover:bg-destructive/10 hover:text-destructive @4xl:hidden @4xl:group-focus-within:flex @4xl:group-hover:flex")}
                  aria-label={`Remove ${asset.name}`}
                  title="Remove from the project"
                ><Trash2 className="size-3.5" aria-hidden="true" /></button>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
