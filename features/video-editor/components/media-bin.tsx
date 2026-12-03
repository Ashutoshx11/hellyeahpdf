"use client"

import * as React from "react"
import { Film, ImageIcon, LoaderCircle, Music, Plus, Trash2, Upload } from "lucide-react"

import { formatBytes, formatTime } from "@/lib/media/model/formats"

import type { Asset, VideoProject } from "../model/document"
import { MEDIA_ACCEPT } from "../model/media"
import type { MediaStore } from "../lib/media-store"
import { MEDIA_DRAG } from "./timeline"

const ICON = { video: Film, image: ImageIcon, audio: Music }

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
      className="flex min-h-0 min-w-0 flex-col"
      aria-label="Media"
      onDragOver={(event) => { if (event.dataTransfer.types.includes("Files")) event.preventDefault() }}
      onDrop={(event) => { if (event.dataTransfer.files.length) { event.preventDefault(); event.stopPropagation(); onImport([...event.dataTransfer.files]) } }}
    >
      <div className="flex items-center gap-2 border-b border-border px-3 py-2">
        <h2 className="text-[11px] font-semibold tracking-tight">Media</h2>
        {importing && <span className="flex items-center gap-1 text-[10px] text-muted-foreground" role="status"><LoaderCircle className="size-3 animate-spin" aria-hidden="true" /> Reading</span>}
        <button type="button" onClick={() => input.current?.click()} className="ml-auto flex h-11 items-center gap-1 @4xl:h-7 rounded-lg border border-border bg-background/50 px-2 text-[11px] font-medium outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring">
          <Upload className="size-3.5" aria-hidden="true" /> Import
        </button>
        <input ref={input} type="file" multiple accept={MEDIA_ACCEPT} className="sr-only" tabIndex={-1} aria-label="Choose media files" onChange={(event) => { const files = [...(event.target.files ?? [])]; event.target.value = ""; if (files.length) onImport(files) }} />
      </div>
      {assets.length === 0 ? (
        <button type="button" onClick={() => input.current?.click()} className="m-3 flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border px-3 py-6 text-center text-[11px] leading-4 text-muted-foreground outline-none hover:border-primary/50 focus-visible:ring-2 focus-visible:ring-ring">
          <Upload className="size-5" aria-hidden="true" />
          Drop videos, sound and images here, or choose them. They stay on this device.
        </button>
      ) : (
        <ul className="grid min-h-0 grid-cols-2 gap-2 overflow-y-auto p-2 @5xl:grid-cols-1" aria-label="Media files">
          {assets.map((asset) => {
            const Icon = ICON[asset.kind]
            const thumbnail = media.thumbnail(asset.id)
            const count = uses(asset)
            return (
              <li
                key={asset.id}
                draggable
                onDragStart={(event) => { event.dataTransfer.setData(MEDIA_DRAG, asset.id); event.dataTransfer.effectAllowed = "copy" }}
                className="group relative flex min-w-0 cursor-grab flex-col overflow-hidden rounded-lg border border-border bg-card"
                data-media-name={asset.name}
                data-media-kind={asset.kind}
              >
                <div className="relative flex aspect-video items-center justify-center bg-muted/50 text-muted-foreground">
                  {/* eslint-disable-next-line @next/next/no-img-element -- a local object URL, never optimisable */}
                  {thumbnail ? <img src={thumbnail} alt="" className="size-full object-cover" draggable={false} /> : <Icon className="size-5" aria-hidden="true" />}
                  {asset.kind !== "image" && <span className="absolute right-1 bottom-1 rounded bg-black/70 px-1 font-mono text-[9px] text-white tabular-nums" data-testid="media-duration">{formatTime(asset.duration, { tenths: true })}</span>}
                </div>
                <div className="flex min-w-0 items-center gap-1 px-1.5 py-1">
                  <Icon className="size-3 shrink-0 text-muted-foreground" aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate text-[10px] font-medium" title={`${asset.name} · ${formatBytes(asset.size)}${asset.width ? ` · ${asset.width}×${asset.height}` : ""}${asset.kind === "video" && !asset.hasAudio ? " · no sound" : ""}`}>{asset.name}</span>
                  <button type="button" onClick={() => onAdd(asset)} className="flex size-11 shrink-0 items-center @4xl:size-6 justify-center rounded-md text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring" aria-label={`Add ${asset.name} to the timeline`} title="Add at the playhead"><Plus className="size-3.5" aria-hidden="true" /></button>
                  <button
                    type="button"
                    onClick={() => { if (!count || window.confirm(`Remove “${asset.name}” and the ${count} clip${count === 1 ? "" : "s"} that use it?`)) onRemove(asset) }}
                    className="flex size-11 shrink-0 items-center @4xl:size-6 justify-center rounded-md text-muted-foreground outline-none hover:bg-destructive/10 hover:text-destructive focus-visible:ring-2 focus-visible:ring-ring"
                    aria-label={`Remove ${asset.name}`}
                    title="Remove from the project"
                  ><Trash2 className="size-3.5" aria-hidden="true" /></button>
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
