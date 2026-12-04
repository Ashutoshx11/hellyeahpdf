"use client"

import * as React from "react"
import { Mic, Upload } from "lucide-react"

import { formatTime } from "@/lib/media/model/formats"

import { clipEnd, type PodcastDocument } from "../model/document"
import type { PodcastEditor } from "../hooks/use-podcast-editor"
import { trackTone } from "./timeline"

/**
 * The canvas of the Podcast Editor: what's playing now (time, chapter, the transcript's phrase) over a map of the
 * whole episode, one thin row per track, that seeks where it's clicked. With nothing on the timeline it's the start:
 * a button to add the first recording.
 */
export function EpisodeStage({ editor, doc, onAddAudio }: { editor: PodcastEditor; doc: PodcastDocument; onAddAudio: () => void }) {
  const { playhead, duration } = editor
  const map = React.useRef<HTMLDivElement>(null)

  if (!doc.clips.length) {
    return (
      <div className="flex max-w-sm flex-col items-center gap-3 p-6 text-center" data-testid="episode-stage">
        <span className="flex size-10 items-center justify-center rounded-xl border border-border bg-foreground/[0.04] text-muted-foreground"><Mic className="size-4" aria-hidden="true" /></span>
        <p className="text-[13px] font-medium">Start with a recording</p>
        <p className="text-[12px] leading-5 text-muted-foreground">Drop audio or video files here or on a track, or choose them. They’re read on this device and never uploaded.</p>
        <button type="button" onClick={onAddAudio} className="mt-1 inline-flex h-11 items-center gap-1.5 rounded-lg bg-foreground px-3.5 text-[12px] font-medium text-background shadow-sm outline-none transition-colors hover:bg-foreground/90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background @4xl:h-8">
          <Upload className="size-3.5" aria-hidden="true" /> Add audio
        </button>
      </div>
    )
  }

  const chapter = [...doc.chapters].sort((a, b) => a.time - b.time).filter((item) => item.time <= playhead + 1e-3).at(-1)
  const cue = doc.transcript?.cues.find((item) => playhead >= item.start && playhead < item.end)
  const length = Math.max(duration, 0.001)
  const percent = (seconds: number) => `${Math.min(100, Math.max(0, (seconds / length) * 100))}%`
  const seekAt = (clientX: number) => {
    const box = map.current?.getBoundingClientRect()
    if (box && box.width) editor.seek(Math.min(1, Math.max(0, (clientX - box.left) / box.width)) * duration)
  }

  return (
    <div className="flex w-full max-w-2xl flex-col items-center gap-5 px-4 py-6 text-center @4xl:px-8" data-testid="episode-stage">
      <div className="flex min-w-0 flex-col items-center gap-1.5">
        <p className="max-w-full truncate text-[11px] font-semibold tracking-[0.08em] text-muted-foreground uppercase">{chapter?.title ?? doc.name}</p>
        <p className="text-[32px] leading-10 font-semibold tracking-tight tabular-nums @4xl:text-[40px] @4xl:leading-[48px]" aria-hidden="true">
          {formatTime(playhead, { tenths: true })}<span className="text-[15px] font-normal text-muted-foreground @4xl:text-[17px]"> / {formatTime(duration, { tenths: true })}</span>
        </p>
        <p className="line-clamp-2 min-h-10 max-w-lg text-[13px] leading-5 text-foreground/80" aria-live="off">
          {cue ? `“${cue.text.trim()}”` : <span className="text-muted-foreground">{doc.transcript ? " " : "Transcribe the episode to see its words here as it plays."}</span>}
        </p>
      </div>
      {/* The whole episode, one row per track: click or drag to move the playhead (the timeline's ruler does the same by keyboard). */}
      <div ref={map} className="relative w-full cursor-pointer touch-none rounded-xl border border-border bg-background/70 p-2" aria-hidden="true" data-testid="episode-map"
        onPointerDown={(event) => { event.currentTarget.setPointerCapture(event.pointerId); seekAt(event.clientX) }}
        onPointerMove={(event) => { if (event.currentTarget.hasPointerCapture(event.pointerId)) seekAt(event.clientX) }}>
        <div className="relative space-y-1">
          {doc.tracks.map((track) => (
            <div key={track.id} className="relative h-2 rounded-full bg-foreground/[0.05]" style={{ "--track": `var(--timeline-${trackTone(doc, track.id)})` } as React.CSSProperties}>
              {doc.clips.filter((clip) => clip.trackId === track.id).map((clip) => (
                <span key={clip.id} className="absolute inset-y-0 rounded-full bg-[var(--track)]" style={{ left: percent(clip.start), width: `calc(${percent(clipEnd(clip) - clip.start)} - 1px)`, opacity: track.muted ? 0.35 : 1 }} />
              ))}
            </div>
          ))}
          {doc.chapters.map((item) => <span key={item.id} className="absolute -inset-y-1 w-px bg-foreground/25" style={{ left: percent(item.time) }} />)}
          <span className="absolute -inset-y-1.5 w-0.5 -translate-x-1/2 rounded-full bg-[var(--timeline-playhead)]" style={{ left: percent(playhead) }} />
        </div>
      </div>
    </div>
  )
}
