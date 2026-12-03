"use client"

import * as React from "react"
import { ChevronLeft, ChevronRight, Pause, Play, SkipBack, SkipForward } from "lucide-react"

import { projectDuration, type VideoProject } from "../model/document"
import { stepFrames, timecode } from "../model/timeline-scale"
import { PreviewPlayer } from "../lib/preview-player"
import type { MediaStore } from "../lib/media-store"
import { usePlayhead, usePlaying } from "./timeline"

/** The longest side the preview draws at; the export draws at full size. */
const PREVIEW_SIDE = 960

/** The canvas the timeline plays on, and the transport under it. Hands its player to the page once made. */
export function Preview({ doc, media, onPlayer }: { doc: VideoProject; media: MediaStore; onPlayer: (player: PreviewPlayer | null) => void }) {
  const canvas = React.useRef<HTMLCanvasElement>(null)
  const [player, setPlayer] = React.useState<PreviewPlayer | null>(null)
  const latest = React.useRef(doc)
  React.useEffect(() => { latest.current = doc })

  React.useEffect(() => {
    const element = canvas.current
    if (!element) return
    const made = new PreviewPlayer(element, latest.current, media)
    setPlayer(made)
    onPlayer(made)
    made.refresh()
    return () => {
      made.dispose()
      onPlayer(null)
    }
  }, [media, onPlayer])

  // The canvas draws at the project's shape, at most PREVIEW_SIDE on its longer side.
  const scale = Math.min(1, PREVIEW_SIDE / Math.max(doc.width, doc.height))
  const width = Math.max(2, Math.round(doc.width * scale))
  const height = Math.max(2, Math.round(doc.height * scale))
  React.useLayoutEffect(() => {
    const element = canvas.current
    if (!element || !player) return
    if (element.width !== width || element.height !== height) {
      element.width = width
      element.height = height
      player.refresh()
    }
  }, [width, height, player])

  React.useEffect(() => { player?.setDoc(doc) }, [player, doc])

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex min-h-0 flex-1 items-center justify-center bg-[repeating-conic-gradient(var(--color-muted)_0%_25%,transparent_0%_50%)] bg-[length:16px_16px] p-2 @3xl:p-4">
        <canvas
          ref={canvas}
          width={width}
          height={height}
          data-testid="preview-canvas"
          aria-label={`Preview of ${doc.name}, ${doc.width} by ${doc.height}`}
          role="img"
          className="block max-h-full max-w-full rounded-md shadow-sm"
          style={{ aspectRatio: `${doc.width} / ${doc.height}`, maxHeight: "min(100%, 62svh)" }}
        />
      </div>
      <Transport player={player} doc={doc} />
    </div>
  )
}

function Transport({ player, doc }: { player: PreviewPlayer | null; doc: VideoProject }) {
  const time = usePlayhead(player)
  const playing = usePlaying(player)
  const duration = projectDuration(doc)
  const button = "flex size-10 items-center @4xl:size-8 justify-center rounded-lg text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-30"
  return (
    <div className="flex items-center gap-1 border-t border-border px-2 py-1" role="group" aria-label="Playback">
      <button type="button" className={button} aria-label="Go to start" title="Start (Home)" onClick={() => player?.seek(0)}><SkipBack className="size-3.5" aria-hidden="true" /></button>
      <button type="button" className={button} aria-label="Previous frame" title="Previous frame (←)" onClick={() => { player?.pause(); player?.seek(stepFrames(player?.time ?? 0, doc.fps, -1)) }}><ChevronLeft className="size-4" aria-hidden="true" /></button>
      <button type="button" className={button} aria-label={playing ? "Pause" : "Play"} title={playing ? "Pause (Space or K)" : "Play (Space or L)"} disabled={duration <= 0} onClick={() => player?.toggle()} data-testid="play-toggle">
        {playing ? <Pause className="size-4" aria-hidden="true" /> : <Play className="size-4" aria-hidden="true" />}
      </button>
      <button type="button" className={button} aria-label="Next frame" title="Next frame (→)" onClick={() => { player?.pause(); player?.seek(stepFrames(player?.time ?? 0, doc.fps, 1)) }}><ChevronRight className="size-4" aria-hidden="true" /></button>
      <button type="button" className={button} aria-label="Go to end" title="End (End)" onClick={() => player?.seek(duration)}><SkipForward className="size-3.5" aria-hidden="true" /></button>
      <span className="ml-2 font-mono text-[11px] tabular-nums" data-testid="timecode">{timecode(time, doc.fps)}</span>
      <span className="font-mono text-[11px] text-muted-foreground tabular-nums">/ {timecode(duration, doc.fps)}</span>
    </div>
  )
}
